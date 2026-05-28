from __future__ import annotations

import hashlib
import json
import re
from collections import Counter, defaultdict
from datetime import datetime
from pathlib import Path
from typing import Any

import openpyxl
from openpyxl import Workbook, load_workbook
from openpyxl.cell import WriteOnlyCell
from openpyxl.styles import Font, PatternFill
from openpyxl.utils import get_column_letter


ROOT = Path(__file__).resolve().parents[1]
OUTPUT_DIR = ROOT / "outputs" / "consolidated_football_data"
PLAYER_OUTPUT = OUTPUT_DIR / "01_Gesamt_Player_Data.xlsx"
SPECIAL_OUTPUT = OUTPUT_DIR / "02_Gesamt_Spezial_Arbeitsblaetter.xlsx"
REPORT_OUTPUT = OUTPUT_DIR / "consolidation_report.json"

EXCEL_SUFFIXES = {".xlsx", ".xlsm", ".xltx", ".xltm"}
META_COLUMNS = [
    "source_file",
    "source_folder",
    "source_sheet",
    "source_row",
    "source_header_row",
    "schema_id",
    "source_row_hash",
]

PLAYER_REQUIRED_HEADERS = {"Player", "Team", "Position"}
PLAYER_SIGNAL_HEADERS = {
    "Age",
    "Market value",
    "Contract expires",
    "Matches played",
    "Minutes played",
    "Goals",
    "xG",
    "Assists",
    "xA",
    "Duels per 90",
    "Birth country",
    "Passport country",
    "Foot",
}


def norm(value: Any) -> str:
    if value is None:
        return ""
    return re.sub(r"\s+", " ", str(value).strip())


def slug(value: str, used: set[str]) -> str:
    clean = value.strip().lower()
    clean = clean.replace("%", " pct ")
    clean = clean.replace("€", " eur ")
    clean = re.sub(r"[^0-9a-zA-Z]+", "_", clean)
    clean = re.sub(r"_+", "_", clean).strip("_")
    if not clean:
        clean = "blank_column"
    if re.match(r"^\d", clean):
        clean = f"col_{clean}"
    base = clean[:80]
    candidate = base
    i = 2
    while candidate in used:
        suffix = f"_{i}"
        candidate = f"{base[:80 - len(suffix)]}{suffix}"
        i += 1
    used.add(candidate)
    return candidate


def short_sheet_name(name: str, used: set[str]) -> str:
    base = re.sub(r"[\[\]\:\*\?\/\\]", "_", name)[:31] or "Sheet"
    candidate = base
    i = 2
    while candidate in used:
        suffix = f"_{i}"
        candidate = f"{base[:31 - len(suffix)]}{suffix}"
        i += 1
    used.add(candidate)
    return candidate


def stable_schema_id(headers: list[str]) -> str:
    payload = "|".join(headers).lower()
    return hashlib.sha1(payload.encode("utf-8")).hexdigest()[:10]


def find_header(ws) -> tuple[int, list[str]]:
    best_row = 1
    best_values: list[str] = []
    best_score = -1
    max_row = min(12, ws.max_row or 1)
    max_col = min(200, ws.max_column or 1)
    for row_idx, row in enumerate(
        ws.iter_rows(min_row=1, max_row=max_row, max_col=max_col, values_only=True),
        start=1,
    ):
        values = [norm(v) for v in row]
        non_blank = [v for v in values if v]
        score = len(non_blank)
        if PLAYER_REQUIRED_HEADERS.issubset(non_blank):
            score += 100
        if score > best_score:
            best_score = score
            best_row = row_idx
            best_values = values
    while best_values and not best_values[-1]:
        best_values.pop()
    return best_row, best_values


def classify_sheet(headers: list[str], rows: int, cols: int) -> str:
    header_set = set(headers)
    signals = len(header_set & PLAYER_SIGNAL_HEADERS)
    if PLAYER_REQUIRED_HEADERS.issubset(header_set) and cols >= 50 and signals >= 6:
        return "player_data"
    return "special"


def infer_dtype(values: list[Any]) -> str:
    sample = [v for v in values if v not in (None, "")]
    if not sample:
        return "blank"
    counts = Counter()
    for value in sample[:500]:
        if isinstance(value, bool):
            counts["boolean"] += 1
        elif isinstance(value, (int, float)) and not isinstance(value, bool):
            counts["number"] += 1
        elif isinstance(value, datetime):
            counts["date"] += 1
        else:
            s = norm(value)
            if re.fullmatch(r"\d{4}-\d{2}-\d{2}", s):
                counts["date"] += 1
            elif re.fullmatch(r"[-+]?\d+(?:[.,]\d+)?", s):
                counts["number"] += 1
            elif re.fullmatch(r"[-+]?\d+(?:[.,]\d+)?\s*%", s):
                counts["percent_text"] += 1
            else:
                counts["text"] += 1
    return counts.most_common(1)[0][0]


def coerce_value(value: Any, header: str = "") -> Any:
    if value is None:
        return None
    if isinstance(value, (int, float, bool, datetime)):
        return value
    text = norm(value)
    if not text:
        return None
    if re.fullmatch(r"\d{4}-\d{2}-\d{2}", text):
        try:
            return datetime.strptime(text, "%Y-%m-%d")
        except ValueError:
            return text
    numeric = text.replace(",", ".")
    if re.fullmatch(r"[-+]?\d+(?:\.\d+)?", numeric):
        try:
            number = float(numeric)
            if number.is_integer():
                return int(number)
            return number
        except ValueError:
            return text
    if re.fullmatch(r"[-+]?\d+(?:[.,]\d+)?\s*%", text):
        try:
            return float(text.replace("%", "").replace(",", ".").strip()) / 100
        except ValueError:
            return text
    return text


def row_hash(values: list[Any]) -> str:
    payload = json.dumps([str(v) if v is not None else None for v in values], ensure_ascii=False)
    return hashlib.sha1(payload.encode("utf-8")).hexdigest()


def workbook_paths() -> list[Path]:
    return sorted(
        p
        for p in ROOT.rglob("*")
        if p.suffix.lower() in EXCEL_SUFFIXES
        and not p.name.startswith("~$")
        and OUTPUT_DIR not in p.parents
    )


def scan_sources(paths: list[Path]) -> tuple[list[dict[str, Any]], dict[str, list[str]], dict[str, list[Any]]]:
    catalog: list[dict[str, Any]] = []
    schema_headers: dict[str, list[str]] = {}
    player_samples: dict[str, list[Any]] = defaultdict(list)

    for path in paths:
        wb = load_workbook(path, read_only=True, data_only=True)
        for ws in wb.worksheets:
            header_row, headers = find_header(ws)
            schema_id = stable_schema_id(headers)
            classification = classify_sheet(headers, ws.max_row, ws.max_column)
            schema_headers.setdefault(schema_id, headers)
            nonblank_data_rows = 0
            if ws.max_row > header_row:
                for row in ws.iter_rows(min_row=header_row + 1, values_only=True):
                    if any(v not in (None, "") for v in row):
                        nonblank_data_rows += 1
                    if classification == "player_data":
                        for header, value in zip(headers, row):
                            if header and len(player_samples[header]) < 500 and value not in (None, ""):
                                player_samples[header].append(value)
            catalog.append(
                {
                    "source_file": str(path.relative_to(ROOT)),
                    "source_folder": str(path.parent.relative_to(ROOT)) if path.parent != ROOT else "",
                    "source_sheet": ws.title,
                    "rows": ws.max_row,
                    "columns": ws.max_column,
                    "header_row": header_row,
                    "data_rows": max(0, ws.max_row - header_row),
                    "nonblank_data_rows": nonblank_data_rows,
                    "schema_id": schema_id,
                    "classification": classification,
                }
            )
        wb.close()
    return catalog, schema_headers, player_samples


def build_player_columns(catalog: list[dict[str, Any]], schema_headers: dict[str, list[str]]) -> tuple[list[str], dict[tuple[str, str], str]]:
    used = set(META_COLUMNS)
    columns = list(META_COLUMNS)
    mapping: dict[tuple[str, str], str] = {}
    global_header_map: dict[str, str] = {}
    for item in catalog:
        if item["classification"] != "player_data":
            continue
        schema_id = item["schema_id"]
        for original in schema_headers[schema_id]:
            if not original:
                continue
            key = (schema_id, original)
            if key in mapping:
                continue
            if original in global_header_map:
                normalized = global_header_map[original]
            else:
                normalized = slug(original, used)
                global_header_map[original] = normalized
                columns.append(normalized)
            mapping[key] = normalized
    return columns, mapping


def build_special_columns(catalog: list[dict[str, Any]], schema_headers: dict[str, list[str]]) -> tuple[list[str], dict[tuple[str, str], str]]:
    used = set(META_COLUMNS + ["source_table_row_hash"])
    columns = META_COLUMNS + ["source_table_row_hash"]
    mapping: dict[tuple[str, str], str] = {}
    global_header_map: dict[str, str] = {}
    for item in catalog:
        if item["classification"] != "special":
            continue
        schema_id = item["schema_id"]
        for original in schema_headers[schema_id]:
            if not original:
                continue
            key = (schema_id, original)
            if key in mapping:
                continue
            if original in global_header_map:
                normalized = global_header_map[original]
            else:
                normalized = slug(original, used)
                global_header_map[original] = normalized
                columns.append(normalized)
            mapping[key] = normalized
    return columns, mapping


def header_cells(ws, values: list[str]):
    fill = PatternFill("solid", fgColor="1F4E78")
    font = Font(bold=True, color="FFFFFF")
    cells = []
    for value in values:
        cell = WriteOnlyCell(ws, value=value)
        cell.fill = fill
        cell.font = font
        cells.append(cell)
    return cells


def set_basic_layout(ws, widths: dict[int, int] | None = None):
    ws.freeze_panes = "A2"
    if widths:
        for idx, width in widths.items():
            ws.column_dimensions[get_column_letter(idx)].width = width


def append_catalog(ws, catalog: list[dict[str, Any]]):
    columns = [
        "source_file",
        "source_folder",
        "source_sheet",
        "rows",
        "columns",
        "header_row",
        "data_rows",
        "nonblank_data_rows",
        "schema_id",
        "classification",
    ]
    ws.append(header_cells(ws, columns))
    for item in catalog:
        ws.append([item.get(c) for c in columns])
    ws.auto_filter.ref = f"A1:{get_column_letter(len(columns))}{len(catalog) + 1}"
    set_basic_layout(ws, {1: 48, 2: 28, 3: 30})


def append_schema_map(ws, schema_headers: dict[str, list[str]], samples: dict[str, list[Any]] | None = None):
    columns = ["schema_id", "column_index", "original_header", "normalized_header", "inferred_dtype"]
    ws.append(header_cells(ws, columns))
    row_count = 1
    for schema_id, headers in sorted(schema_headers.items()):
        used: set[str] = set()
        for idx, header in enumerate(headers, start=1):
            if not header:
                continue
            normalized = slug(header, used)
            dtype = infer_dtype(samples.get(header, []) if samples else [])
            ws.append([schema_id, idx, header, normalized, dtype])
            row_count += 1
    ws.auto_filter.ref = f"A1:E{row_count}"
    set_basic_layout(ws, {1: 14, 2: 12, 3: 36, 4: 36, 5: 16})


def write_player_workbook(paths: list[Path], catalog: list[dict[str, Any]], schema_headers: dict[str, list[str]], samples: dict[str, list[Any]]):
    player_items = {
        (item["source_file"], item["source_sheet"]): item
        for item in catalog
        if item["classification"] == "player_data"
    }
    columns, mapping = build_player_columns(catalog, schema_headers)
    wb_out = Workbook(write_only=True)
    ws_data = wb_out.create_sheet("player_data")
    ws_data.append(header_cells(ws_data, columns))
    set_basic_layout(ws_data, {1: 48, 2: 28, 3: 30})

    written_rows = 0
    for path in paths:
        rel = str(path.relative_to(ROOT))
        wb = load_workbook(path, read_only=True, data_only=True)
        for ws in wb.worksheets:
            item = player_items.get((rel, ws.title))
            if not item:
                continue
            headers = schema_headers[item["schema_id"]]
            normalized_by_pos = [mapping.get((item["schema_id"], h)) for h in headers]
            col_index = {name: idx for idx, name in enumerate(columns)}
            for source_row, row in enumerate(
                ws.iter_rows(min_row=item["header_row"] + 1, max_col=len(headers), values_only=True),
                start=item["header_row"] + 1,
            ):
                if not any(v not in (None, "") for v in row):
                    continue
                output = [None] * len(columns)
                raw_values = list(row)
                output[0] = rel
                output[1] = item["source_folder"]
                output[2] = ws.title
                output[3] = source_row
                output[4] = item["header_row"]
                output[5] = item["schema_id"]
                output[6] = row_hash(raw_values)
                for original_header, normalized_name, value in zip(headers, normalized_by_pos, raw_values):
                    if normalized_name:
                        output[col_index[normalized_name]] = coerce_value(value, original_header)
                ws_data.append(output)
                written_rows += 1
        wb.close()
    ws_data.auto_filter.ref = f"A1:{get_column_letter(len(columns))}{written_rows + 1}"

    ws_schema = wb_out.create_sheet("schema_map")
    append_schema_map(
        ws_schema,
        {
            sid: headers
            for sid, headers in schema_headers.items()
            if any(item["schema_id"] == sid and item["classification"] == "player_data" for item in catalog)
        },
        samples,
    )
    ws_catalog = wb_out.create_sheet("source_catalog")
    append_catalog(ws_catalog, catalog)
    wb_out.save(PLAYER_OUTPUT)
    return written_rows, len(columns)


def build_special_table_rows(paths: list[Path], catalog: list[dict[str, Any]], schema_headers: dict[str, list[str]]):
    special_items = {
        (item["source_file"], item["source_sheet"]): item
        for item in catalog
        if item["classification"] == "special"
    }
    columns, mapping = build_special_columns(catalog, schema_headers)

    wb_out = Workbook(write_only=True)
    ws_rows = wb_out.create_sheet("table_rows")
    ws_archive = wb_out.create_sheet("cell_archive")
    ws_rows.append(header_cells(ws_rows, columns))
    archive_columns = [
        "source_file",
        "source_folder",
        "source_sheet",
        "source_row",
        "source_col",
        "cell",
        "schema_id",
        "header_row",
        "header",
        "value",
        "formula",
        "data_type",
    ]
    ws_archive.append(header_cells(ws_archive, archive_columns))
    set_basic_layout(ws_rows, {1: 48, 2: 28, 3: 30})
    set_basic_layout(ws_archive, {1: 48, 2: 28, 3: 30, 9: 36, 10: 36, 11: 36})

    table_row_count = 0
    archive_row_count = 0
    col_index = {name: idx for idx, name in enumerate(columns)}

    for path in paths:
        rel = str(path.relative_to(ROOT))
        wb_values = load_workbook(path, read_only=True, data_only=True)
        wb_formulas = load_workbook(path, read_only=True, data_only=False)
        for ws_values, ws_formulas in zip(wb_values.worksheets, wb_formulas.worksheets):
            item = special_items.get((rel, ws_values.title))
            if not item:
                continue
            headers = schema_headers[item["schema_id"]]
            normalized_by_pos = [mapping.get((item["schema_id"], h)) for h in headers]

            value_rows = ws_values.iter_rows(values_only=True)
            formula_rows = ws_formulas.iter_rows(values_only=True)
            for row_idx, (value_row, formula_row) in enumerate(zip(value_rows, formula_rows), start=1):
                if not any(v not in (None, "") for v in value_row) and not any(v not in (None, "") for v in formula_row):
                    continue

                if row_idx > item["header_row"]:
                    output = [None] * len(columns)
                    raw_values = list(value_row[: len(headers)])
                    output[0] = rel
                    output[1] = item["source_folder"]
                    output[2] = ws_values.title
                    output[3] = row_idx
                    output[4] = item["header_row"]
                    output[5] = item["schema_id"]
                    output[6] = row_hash(raw_values)
                    output[7] = output[6]
                    has_table_value = False
                    for original_header, normalized_name, value in zip(headers, normalized_by_pos, raw_values):
                        if normalized_name:
                            coerced = coerce_value(value, original_header)
                            output[col_index[normalized_name]] = coerced
                            if coerced not in (None, ""):
                                has_table_value = True
                    if has_table_value:
                        ws_rows.append(output)
                        table_row_count += 1

                max_len = max(len(value_row), len(formula_row), len(headers))
                for col_idx in range(1, max_len + 1):
                    value = value_row[col_idx - 1] if col_idx <= len(value_row) else None
                    formula_value = formula_row[col_idx - 1] if col_idx <= len(formula_row) else None
                    if value in (None, "") and formula_value in (None, ""):
                        continue
                    formula = formula_value if isinstance(formula_value, str) and formula_value.startswith("=") else None
                    header = headers[col_idx - 1] if col_idx <= len(headers) else None
                    ws_archive.append(
                        [
                            rel,
                            item["source_folder"],
                            ws_values.title,
                            row_idx,
                            col_idx,
                            f"{get_column_letter(col_idx)}{row_idx}",
                            item["schema_id"],
                            item["header_row"],
                            header,
                            coerce_value(value, header or ""),
                            formula,
                            type(value).__name__ if value is not None else "",
                        ]
                    )
                    archive_row_count += 1
        wb_values.close()
        wb_formulas.close()

    ws_rows.auto_filter.ref = f"A1:{get_column_letter(len(columns))}{table_row_count + 1}"
    ws_archive.auto_filter.ref = f"A1:{get_column_letter(len(archive_columns))}{archive_row_count + 1}"

    ws_schema = wb_out.create_sheet("schema_map")
    append_schema_map(
        ws_schema,
        {
            sid: headers
            for sid, headers in schema_headers.items()
            if any(item["schema_id"] == sid and item["classification"] == "special" for item in catalog)
        },
    )
    ws_catalog = wb_out.create_sheet("source_catalog")
    append_catalog(ws_catalog, catalog)
    wb_out.save(SPECIAL_OUTPUT)
    return table_row_count, archive_row_count, len(columns)


def validate_outputs(expected_catalog: list[dict[str, Any]], player_rows: int, special_rows: int, archive_rows: int):
    player_expected = sum(item["nonblank_data_rows"] for item in expected_catalog if item["classification"] == "player_data")
    special_expected = sum(item["nonblank_data_rows"] for item in expected_catalog if item["classification"] == "special")
    result = {
        "source_files": len({item["source_file"] for item in expected_catalog}),
        "source_sheets": len(expected_catalog),
        "player_expected_data_rows": player_expected,
        "player_written_rows": player_rows,
        "special_expected_data_rows": special_expected,
        "special_table_rows_written": special_rows,
        "special_cell_archive_rows_written": archive_rows,
        "player_output": str(PLAYER_OUTPUT),
        "special_output": str(SPECIAL_OUTPUT),
    }

    checks = []
    checks.append(("source_files", result["source_files"] == 163))
    checks.append(("source_sheets", result["source_sheets"] == 238))
    checks.append(("player_rows", result["player_written_rows"] == result["player_expected_data_rows"]))
    checks.append(("special_rows_nonzero", result["special_table_rows_written"] > 0))
    checks.append(("archive_rows_nonzero", result["special_cell_archive_rows_written"] > 0))

    for output in [PLAYER_OUTPUT, SPECIAL_OUTPUT]:
        wb = load_workbook(output, read_only=True, data_only=False)
        result[f"{output.name}_sheets"] = wb.sheetnames
        dimensions = {}
        for ws in wb.worksheets:
            dimension = ws.calculate_dimension(force=True)
            dimensions[ws.title] = {"dimension": dimension}
        result[f"{output.name}_dimensions"] = dimensions
        wb.close()

    result["checks"] = [{"name": name, "passed": passed} for name, passed in checks]
    REPORT_OUTPUT.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
    return result


def main():
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    paths = workbook_paths()
    catalog, schema_headers, samples = scan_sources(paths)
    player_rows, player_cols = write_player_workbook(paths, catalog, schema_headers, samples)
    special_rows, archive_rows, special_cols = build_special_table_rows(paths, catalog, schema_headers)
    report = validate_outputs(catalog, player_rows, special_rows, archive_rows)
    report["player_columns"] = player_cols
    report["special_table_columns"] = special_cols
    REPORT_OUTPUT.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(report, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
