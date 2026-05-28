from __future__ import annotations

import gzip
import json
import math
import re
from collections import Counter, defaultdict
from datetime import datetime
from pathlib import Path
from typing import Any

from openpyxl import load_workbook


ROOT = Path(__file__).resolve().parents[2]
APP_ROOT = Path(__file__).resolve().parents[1]
PLAYER_XLSX = ROOT / "outputs" / "consolidated_football_data" / "01_Gesamt_Player_Data.xlsx"
SPECIAL_XLSX = ROOT / "outputs" / "consolidated_football_data" / "02_Gesamt_Spezial_Arbeitsblaetter.xlsx"
DC_REPORT = ROOT / "DC United" / "DC United - project samenvatting en verbeterpunten.md"
TEAM_STATS = ROOT / "Team Stats DC United.xlsx"
OUTPUT = APP_ROOT / "data" / "app-data.json"
OUTPUT_GZ = APP_ROOT / "data" / "app-data.json.gz"
ROLE_CANDIDATE_LIMIT = 1200
TWIN_CANDIDATE_LIMIT = 120


ROLE_PROFILES = {
    "inverted_winger_10": {
        "label": "Inverted Winger / 10 Hybrid",
        "short": "IW / 10",
        "position_tokens": ["RW", "RWF", "RAMF", "LW", "LWF", "LAMF", "AMF"],
        "need": "Add half-space creation, final-ball quality and box threat around Baribo.",
        "metrics": {
            "xa_per_90": 1.25,
            "shot_assists_per_90": 1.18,
            "key_passes_per_90": 0.92,
            "passes_to_penalty_area_per_90": 1.12,
            "through_passes_per_90": 1.04,
            "accurate_through_passes_pct": 0.5,
            "touches_in_box_per_90": 0.88,
            "progressive_runs_per_90": 0.76,
            "dribbles_per_90": 0.72,
            "successful_dribbles_pct": 0.42,
            "goals_per_90": 0.5,
            "xg_per_90": 0.46,
        },
    },
    "creative_8_10": {
        "label": "Creative 8 / 10",
        "short": "8 / 10",
        "position_tokens": ["AMF", "CMF", "LCMF", "RCMF", "DMF", "LW", "RW"],
        "need": "Improve central control, receive between lines and connect buildup to chance creation.",
        "metrics": {
            "passes_per_90": 0.65,
            "accurate_passes_pct": 0.48,
            "forward_passes_per_90": 0.7,
            "progressive_passes_per_90": 1.0,
            "passes_to_final_third_per_90": 0.9,
            "passes_to_penalty_area_per_90": 1.08,
            "xa_per_90": 0.9,
            "shot_assists_per_90": 0.86,
            "key_passes_per_90": 0.8,
            "received_passes_per_90": 0.65,
            "smart_passes_per_90": 0.72,
            "through_passes_per_90": 0.78,
            "interceptions_per_90": 0.35,
        },
    },
    "left_back_wingback": {
        "label": "Left Back / Wingback",
        "short": "LB / WB",
        "position_tokens": ["LB", "LWB", "RB", "RWB"],
        "need": "Find an upgrade profile that adds buildup control without losing flank threat.",
        "metrics": {
            "build_control_score": 1.15,
            "attacking_threat_score": 1.0,
            "defensive_reliability_score": 0.94,
            "progressive_passes_per_90": 0.76,
            "accurate_progressive_passes_pct": 0.42,
            "forward_passes_per_90": 0.68,
            "crosses_per_90": 0.58,
            "accurate_crosses_pct": 0.42,
            "dribbles_per_90": 0.45,
            "progressive_runs_per_90": 0.58,
            "defensive_duels_won_pct": 0.54,
            "interceptions_per_90": 0.45,
        },
    },
}


LOWER_HINTS = [
    "2LIG",
    "2LIGA",
    "3LIG",
    "3LIGA",
    "2DIV",
    "3DIV",
    "LEAGUE ONE",
    "LEAGUE TWO",
    "LIGUE2",
    "LALIGA2",
    "NATIONAL",
    "CHALLENGE",
    "PROM",
    "OBOS",
    "SUPERETTAN",
    "FIRST DIV",
    "KKD",
    "CPL",
    "RFEF",
]

BASIC_PROFILE_FIELDS = {
    "player",
    "team",
    "team_within_selected_timeframe",
    "position",
    "age",
    "market_value",
    "contract_expires",
    "matches_played",
    "minutes_played",
    "birth_country",
    "passport_country",
    "foot",
    "height",
    "weight",
    "on_loan",
}

SOURCE_FIELDS = {
    "source_file",
    "source_folder",
    "source_sheet",
    "source_row",
    "source_header_row",
    "schema_id",
    "source_row_hash",
}

SIMILARITY_EXCLUDE = {
    *SOURCE_FIELDS,
    "age",
    "market_value",
    "matches_played",
    "minutes_played",
    "rank",
    "yellow_cards",
    "red_cards",
    "penalties_taken",
}

ROLE_SECONDARY_METRICS = {
    "successful_attacking_actions_per_90",
    "assists_per_90",
    "second_assists_per_90",
    "third_assists_per_90",
    "accelerations_per_90",
    "received_passes_per_90",
    "accurate_passes_pct",
    "accurate_forward_passes_pct",
    "accurate_passes_to_penalty_area_pct",
    "accurate_progressive_passes_pct",
    "offensive_duels_won_pct",
    "successful_defensive_actions_per_90",
    "duels_won_pct",
    "aerial_duels_won_pct",
    "potential_value_score",
    "dc_fit_score",
    "jta_pos7_fit_score",
    "dc_rw_fit_score",
}


def clean_text(value: Any) -> str:
    if value is None:
        return ""
    return re.sub(r"\s+", " ", str(value).strip())


def number(value: Any) -> float | None:
    if value is None or value == "":
        return None
    if isinstance(value, bool):
        return None
    if isinstance(value, (int, float)):
        if math.isnan(value) if isinstance(value, float) else False:
            return None
        return float(value)
    text = clean_text(value).replace(",", ".")
    if re.fullmatch(r"-?\d+(?:\.\d+)?", text):
        return float(text)
    return None


def json_value(value: Any) -> Any:
    if value is None:
        return None
    if isinstance(value, datetime):
        return value.date().isoformat()
    if isinstance(value, bool):
        return value
    if isinstance(value, (int, float)):
        return round(float(value), 6) if isinstance(value, float) else value
    return clean_text(value)


def clamp(value: float, low: float = 0, high: float = 100) -> float:
    return max(low, min(high, value))


def split_position(position: str) -> set[str]:
    return {token.strip().upper() for token in re.split(r"[,/ ]+", position or "") if token.strip()}


def position_matches(position: str, tokens: list[str]) -> bool:
    parts = split_position(position)
    return any(token in parts for token in tokens)


def infer_role_key(position: str) -> str:
    parts = split_position(position)
    if parts & {"RW", "RWF", "RAMF", "LW", "LWF", "LAMF", "AMF"}:
        return "inverted_winger_10"
    if parts & {"LB", "LWB", "RB", "RWB"}:
        return "left_back_wingback"
    return "creative_8_10"


def pitch_coordinates(position: str, ordinal: int) -> dict[str, float]:
    parts = split_position(position)
    offset = ((ordinal % 3) - 1) * 4
    if "GK" in parts:
        return {"x": 9, "y": 50 + offset}
    if parts & {"LCB", "CB", "RCB"}:
        return {"x": 24, "y": 38 + offset}
    if parts & {"LB", "LWB"}:
        return {"x": 34, "y": 22 + offset}
    if parts & {"RB", "RWB"}:
        return {"x": 34, "y": 78 + offset}
    if parts & {"DMF"}:
        return {"x": 45, "y": 50 + offset}
    if parts & {"CMF", "LCMF", "RCMF"}:
        return {"x": 55, "y": 50 + offset}
    if parts & {"AMF"}:
        return {"x": 66, "y": 50 + offset}
    if parts & {"LW", "LWF", "LAMF"}:
        return {"x": 70, "y": 24 + offset}
    if parts & {"RW", "RWF", "RAMF"}:
        return {"x": 70, "y": 76 + offset}
    if parts & {"CF"}:
        return {"x": 84, "y": 50 + offset}
    return {"x": 58, "y": 50 + offset}


def derive_league(source_file: str, source_folder: str) -> dict[str, Any]:
    raw = f"{source_folder}/{source_file}".upper()
    name = Path(source_file).stem.upper()
    label = name
    label = re.sub(r"\b20\d{2}\b", "", label)
    label = re.sub(r"\b(BEST|REST|BESTXLSX|TOP5 LEAGUES|CHECK)\b", "", label)
    label = re.sub(r"\b\d+\s*(BEST|REST)?\b", "", label)
    label = re.sub(r"(BEST|REST)\s*\d+", "", label)
    label = re.sub(r"\s+", " ", label).strip(" -_") or name

    if "DC UNITED" in raw or "MLS " in raw or " MLS" in raw:
        label = "MLS"
        level = "MLS benchmark"
        multiplier = 1.0
    elif "TOP5 LEAGUES" in raw:
        label = "Top 5 reference"
        level = "Reference elite"
        multiplier = 1.0
    elif any(hint in label for hint in LOWER_HINTS):
        level = "Lower / value league"
        if any(h in label for h in ["3LIG", "3LIGA", "3DIV", "NATIONAL3", "PROM", "POL 2", "POR 3"]):
            multiplier = 0.78
        else:
            multiplier = 0.86
    elif any(h in label for h in ["ERE", "BEL JPL", "POR 1", "GREECE SUPER", "TURKIA SUPER", "SWI SUPER", "SCO PREMIERSHIP"]):
        level = "Strong non-top5"
        multiplier = 0.95
    elif any(h in label for h in ["PREMIER LEAGUE", "CHAMPIONSHIP", "LALIGA", "SUPERLEAGUE", "EKSTRAKLASA", "ALLSVENSKAN", "ELITEN"]):
        level = "Strong / top division"
        multiplier = 0.92
    else:
        level = "Scouted market"
        multiplier = 0.84

    country = label.split(" ")[0] if label else "Unknown"
    return {
        "leagueKey": label,
        "country": country,
        "leagueLevel": level,
        "leagueMultiplier": multiplier,
        "isLowerLeague": multiplier < 0.9,
    }


def age_score(age: float | None) -> float:
    if age is None:
        return 62
    if age <= 20:
        return 82
    if age <= 24:
        return 100
    if age <= 27:
        return 88
    if age <= 30:
        return 68
    if age <= 33:
        return 48
    return 30


def minutes_score(minutes: float | None) -> float:
    if minutes is None:
        return 35
    if minutes < 250:
        return 18
    if minutes < 450:
        return 38
    if minutes < 900:
        return 64
    if minutes < 1500:
        return 86
    return 100


def market_score(market_value: float | None) -> float:
    if market_value is None or market_value <= 0:
        return 76
    if market_value <= 250_000:
        return 100
    if market_value <= 750_000:
        return 94
    if market_value <= 1_500_000:
        return 86
    if market_value <= 3_000_000:
        return 72
    if market_value <= 6_000_000:
        return 55
    if market_value <= 10_000_000:
        return 38
    return 22


def contract_score(value: Any) -> float:
    text = clean_text(value)
    if not text:
        return 64
    try:
        year = int(text[:4])
    except ValueError:
        return 64
    if year <= 2026:
        return 96
    if year == 2027:
        return 86
    if year == 2028:
        return 68
    return 52


def sample_risk(minutes: float | None) -> str:
    if minutes is None or minutes < 450:
        return "High sample risk"
    if minutes < 900:
        return "Moderate sample risk"
    return "Stable sample"


def percentile_maps(rows: list[dict[str, Any]], metrics: set[str]) -> dict[str, dict[int, float]]:
    out: dict[str, dict[int, float]] = {}
    for metric in metrics:
        values = [(i, row["allMetrics"].get(metric)) for i, row in enumerate(rows)]
        values = [(i, v) for i, v in values if isinstance(v, (int, float))]
        values.sort(key=lambda item: item[1])
        if not values:
            out[metric] = {}
            continue
        denom = max(1, len(values) - 1)
        out[metric] = {idx: 100 * rank / denom for rank, (idx, _) in enumerate(values)}
    return out


def data_completeness(row: dict[str, Any], metric_pool: set[str]) -> float:
    if not metric_pool:
        return 0
    filled = sum(1 for metric in metric_pool if row["allMetrics"].get(metric) is not None)
    return round(clamp((filled / len(metric_pool)) * 100), 1)


def role_fit(row_index: int, role: dict[str, Any], percentiles: dict[str, dict[int, float]]) -> tuple[float, list[dict[str, Any]]]:
    total_weight = 0.0
    score = 0.0
    metric_rows = []
    for metric, weight in role["metrics"].items():
        pct = percentiles.get(metric, {}).get(row_index)
        if pct is None:
            pct = 42.0
        total_weight += weight
        score += pct * weight
        metric_rows.append({"metric": metric, "percentile": round(pct, 1), "weight": weight})
    primary_score = score / total_weight if total_weight else 0
    secondary_values = [
        percentiles.get(metric, {}).get(row_index)
        for metric in ROLE_SECONDARY_METRICS
        if metric not in role["metrics"] and percentiles.get(metric, {}).get(row_index) is not None
    ]
    if secondary_values:
        secondary_score = sum(secondary_values) / len(secondary_values)
        final_score = primary_score * 0.88 + secondary_score * 0.12
    else:
        final_score = primary_score
    return round(final_score, 1), sorted(metric_rows, key=lambda m: m["weight"], reverse=True)[:6]


def translation_score(league_multiplier: float, minutes: float | None, age: float | None, market_value: float | None, contract: Any) -> float:
    raw = (
        (league_multiplier * 100) * 0.42
        + minutes_score(minutes) * 0.24
        + age_score(age) * 0.16
        + market_score(market_value) * 0.12
        + contract_score(contract) * 0.06
    )
    if minutes is None or minutes < 450:
        raw -= 12
    return round(clamp(raw), 1)


def risk_note(candidate: dict[str, Any]) -> str:
    notes = []
    if candidate["leagueMultiplier"] < 0.82:
        notes.append("larger level jump")
    elif candidate["leagueMultiplier"] < 0.9:
        notes.append("translation check")
    if candidate["minutes"] < 450:
        notes.append("small sample")
    elif candidate["minutes"] < 900:
        notes.append("medium sample")
    if candidate["marketValue"] and candidate["marketValue"] > 5_000_000:
        notes.append("price risk")
    if candidate["age"] and candidate["age"] >= 31:
        notes.append("age curve")
    return ", ".join(notes) if notes else "clean data profile"


def make_public_row(row: dict[str, Any]) -> dict[str, Any]:
    return {
        **{k: v for k, v in row.items() if k not in {"allMetrics", "rawProfile", "profile", "sourceTrace", "metricPercentiles"}},
        "profile": row["profile"],
        "allMetrics": row["allMetrics"],
        "rawProfile": row["rawProfile"],
        "sourceTrace": row["sourceTrace"],
        "metricPercentiles": row.get("metricPercentiles", {}),
    }


def read_player_rows() -> tuple[list[dict[str, Any]], list[str], set[str]]:
    wb = load_workbook(PLAYER_XLSX, read_only=True, data_only=True)
    ws = wb["player_data"]
    headers = list(next(ws.iter_rows(min_row=1, max_row=1, values_only=True)))
    index = {name: i for i, name in enumerate(headers)}

    def get(row, key):
        pos = index.get(key)
        if pos is None or pos >= len(row):
            return None
        return row[pos]

    rows = []
    metric_columns: set[str] = set()
    for row in ws.iter_rows(min_row=2, values_only=True):
        player = clean_text(get(row, "player"))
        team = clean_text(get(row, "team"))
        position = clean_text(get(row, "position"))
        if not player or not team or not position:
            continue
        source_file = clean_text(get(row, "source_file"))
        source_folder = clean_text(get(row, "source_folder"))
        league = derive_league(source_file, source_folder)
        raw_profile_map = {}
        raw_profile_values = []
        all_metrics = {}
        for idx, header in enumerate(headers):
            value = row[idx] if idx < len(row) else None
            raw_value = json_value(value)
            raw_profile_map[header] = raw_value
            raw_profile_values.append(raw_value)
            numeric = number(value)
            if numeric is not None and header not in SOURCE_FIELDS:
                all_metrics[header] = round(numeric, 6)
                if header not in SIMILARITY_EXCLUDE:
                    metric_columns.add(header)
        profile = {field: raw_profile_map.get(field) for field in sorted(BASIC_PROFILE_FIELDS)}
        source_trace = {field: raw_profile_map.get(field) for field in sorted(SOURCE_FIELDS)}
        source_trace.update(league)
        rows.append(
            {
                "id": clean_text(get(row, "source_row_hash"))[:14],
                "player": player,
                "team": team,
                "position": position,
                "age": number(get(row, "age")),
                "marketValue": number(get(row, "market_value")),
                "contractExpires": clean_text(get(row, "contract_expires")),
                "minutes": number(get(row, "minutes_played")) or 0,
                "matches": number(get(row, "matches_played")) or 0,
                "foot": clean_text(get(row, "foot")) or "unknown",
                "sourceFile": source_file,
                "sourceFolder": source_folder,
                "sourceSheet": clean_text(get(row, "source_sheet")),
                "profile": profile,
                "allMetrics": all_metrics,
                "rawProfile": raw_profile_values,
                "sourceTrace": source_trace,
                **league,
            }
        )
    wb.close()
    return rows, headers, metric_columns


def metric_percentiles_for_row(row_index: int, row: dict[str, Any], percentiles: dict[str, dict[int, float]]) -> dict[str, float]:
    out = {}
    for metric in row["allMetrics"]:
        pct = percentiles.get(metric, {}).get(row_index)
        if pct is not None:
            out[metric] = round(pct, 1)
    return out


def build_candidates(rows: list[dict[str, Any]], metric_columns: set[str]) -> tuple[dict[str, list[dict[str, Any]]], dict[str, dict[str, float]]]:
    all_metrics = set(metric_columns)
    for role in ROLE_PROFILES.values():
        all_metrics.update(role["metrics"].keys())
    all_metrics.update(ROLE_SECONDARY_METRICS)
    percentiles = percentile_maps(rows, all_metrics)
    by_role: dict[str, list[dict[str, Any]]] = {}
    seen_by_role: dict[str, set[tuple[str, str, str, str]]] = defaultdict(set)

    for role_key, role in ROLE_PROFILES.items():
        candidates = []
        for i, row in enumerate(rows):
            if row["team"].lower() == "dc united":
                continue
            if row["minutes"] < 250:
                continue
            if not position_matches(row["position"], role["position_tokens"]):
                continue
            fit, top_metrics = role_fit(i, role, percentiles)
            trans = translation_score(
                row["leagueMultiplier"],
                row["minutes"],
                row["age"],
                row["marketValue"],
                row["contractExpires"],
            )
            overall = round(fit * 0.65 + trans * 0.35, 1)
            dedupe_key = (
                row["player"].lower(),
                row["team"].lower(),
                row["position"].lower(),
                row["leagueKey"].lower(),
            )
            if dedupe_key in seen_by_role[role_key]:
                continue
            seen_by_role[role_key].add(dedupe_key)
            completeness = data_completeness(row, metric_columns)
            candidate = {
                **make_public_row(row),
                "roleKey": role_key,
                "roleFitScore": fit,
                "translationScore": trans,
                "overallScore": overall,
                "dataCompleteness": completeness,
                "sampleRisk": sample_risk(row["minutes"]),
                "riskNote": "",
                "topMetrics": top_metrics,
                "metrics": {
                    metric: row["allMetrics"].get(metric)
                    for metric in sorted(role["metrics"].keys())
                    if row["allMetrics"].get(metric) is not None
                },
            }
            candidate["metricPercentiles"] = metric_percentiles_for_row(i, row, percentiles)
            candidate["riskNote"] = risk_note(candidate)
            candidates.append(candidate)
        candidates.sort(key=lambda item: item["overallScore"], reverse=True)
        by_role[role_key] = candidates[:ROLE_CANDIDATE_LIMIT]
    return by_role, percentiles


def build_dc_players(rows: list[dict[str, Any]], percentiles: dict[str, dict[int, float]], metric_columns: set[str]) -> list[dict[str, Any]]:
    seen: set[tuple[str, str]] = set()
    dc_rows = []
    for i, row in enumerate(rows):
        if row["team"].lower() != "dc united":
            continue
        key = (row["player"].lower(), row["position"].lower())
        if key in seen:
            continue
        seen.add(key)
        player = make_public_row(row)
        player["metricPercentiles"] = metric_percentiles_for_row(i, row, percentiles)
        player["roleKey"] = infer_role_key(row["position"])
        player["dataCompleteness"] = data_completeness(row, metric_columns)
        player["pitch"] = pitch_coordinates(row["position"], len(dc_rows))
        dc_rows.append(player)
    dc_rows.sort(key=lambda item: item["minutes"] or 0, reverse=True)
    for ordinal, item in enumerate(dc_rows):
        item["pitch"] = pitch_coordinates(item["position"], ordinal)
    return dc_rows[:26]


def shared_percentile_metrics(reference: dict[str, Any], candidate: dict[str, Any]) -> list[str]:
    reference_metrics = reference.get("metricPercentiles", {})
    candidate_metrics = candidate.get("metricPercentiles", {})
    metrics = [
        metric
        for metric in reference_metrics.keys() & candidate_metrics.keys()
        if metric not in SIMILARITY_EXCLUDE
    ]
    return metrics


def twin_scores(reference: dict[str, Any], candidate: dict[str, Any], trans: float) -> tuple[float, float, float, list[dict[str, Any]], list[dict[str, Any]], float]:
    metrics = shared_percentile_metrics(reference, candidate)
    if not metrics:
        return 0, 0, 0, [], [], 0
    diffs = []
    upgrades = []
    downgrades = []
    for metric in metrics:
        ref_pct = reference["metricPercentiles"][metric]
        cand_pct = candidate["metricPercentiles"][metric]
        diff = cand_pct - ref_pct
        diffs.append(abs(diff))
        item = {
            "metric": metric,
            "referencePercentile": round(ref_pct, 1),
            "candidatePercentile": round(cand_pct, 1),
            "difference": round(diff, 1),
            "referenceValue": reference["allMetrics"].get(metric),
            "candidateValue": candidate["allMetrics"].get(metric),
        }
        if diff >= 4:
            upgrades.append(item)
        elif diff <= -4:
            downgrades.append(item)
    similarity = clamp(100 - (sum(diffs) / len(diffs)) * 1.18)
    upgrade = clamp(50 + (sum(max(0, candidate["metricPercentiles"][m] - reference["metricPercentiles"][m]) for m in metrics) / len(metrics)) * 1.45)
    completeness = clamp((len(metrics) / max(24, min(72, len(reference.get("metricPercentiles", {}))))) * 100)
    overall = clamp(similarity * 0.45 + upgrade * 0.25 + trans * 0.25 + completeness * 0.05)
    upgrades.sort(key=lambda item: item["difference"], reverse=True)
    downgrades.sort(key=lambda item: item["difference"])
    return round(similarity, 1), round(upgrade, 1), round(overall, 1), upgrades[:8], downgrades[:8], round(completeness, 1)


def build_twins_by_dc_player(rows: list[dict[str, Any]], dc_players: list[dict[str, Any]], percentiles: dict[str, dict[str, float]], metric_columns: set[str]) -> dict[str, list[dict[str, Any]]]:
    by_player: dict[str, list[dict[str, Any]]] = {}
    row_percentile_cache: dict[str, dict[str, float]] = {}
    for dc_player in dc_players:
        role_key = dc_player.get("roleKey", "creative_8_10")
        dc_parts = split_position(dc_player["position"])
        scored = []
        seen: set[tuple[str, str, str, str]] = set()
        for i, row in enumerate(rows):
            if row["team"].lower() == "dc united":
                continue
            if row["minutes"] < 250:
                continue
            if not (split_position(row["position"]) & dc_parts):
                continue
            dedupe_key = (
                row["player"].lower(),
                row["team"].lower(),
                row["position"].lower(),
                row["leagueKey"].lower(),
            )
            if dedupe_key in seen:
                continue
            seen.add(dedupe_key)
            candidate = make_public_row(row)
            cache_key = row["id"]
            if cache_key not in row_percentile_cache:
                row_percentile_cache[cache_key] = metric_percentiles_for_row(i, row, percentiles)
            candidate["metricPercentiles"] = row_percentile_cache[cache_key]
            trans = translation_score(
                row["leagueMultiplier"],
                row["minutes"],
                row["age"],
                row["marketValue"],
                row["contractExpires"],
            )
            similarity, upgrade, overall, upgrades, downgrades, completeness = twin_scores(dc_player, candidate, trans)
            if similarity < 42:
                continue
            candidate.update(
                {
                    "roleKey": role_key,
                    "twinReferenceId": dc_player["id"],
                    "similarityScore": similarity,
                    "upgradeScore": upgrade,
                    "translationScore": trans,
                    "overallTwinScore": overall,
                    "overallScore": overall,
                    "dataCompleteness": completeness,
                    "sampleRisk": sample_risk(row["minutes"]),
                    "riskNote": "",
                    "twinUpgrades": upgrades,
                    "twinDowngrades": downgrades,
                    "topMetrics": upgrades[:6] or downgrades[:6],
                }
            )
            candidate["riskNote"] = risk_note(candidate)
            scored.append(candidate)
        scored.sort(key=lambda item: item["overallTwinScore"], reverse=True)
        by_player[dc_player["id"]] = scored[:TWIN_CANDIDATE_LIMIT]
    return by_player


def read_dc_context() -> dict[str, Any]:
    report = DC_REPORT.read_text(encoding="utf-8") if DC_REPORT.exists() else ""
    bullets = []
    for line in report.splitlines():
        if line.strip().startswith("- "):
            bullets.append(line.strip()[2:])

    team_rows = []
    if TEAM_STATS.exists():
        wb = load_workbook(TEAM_STATS, read_only=True, data_only=True)
        ws = wb.active
        headers = list(next(ws.iter_rows(min_row=1, max_row=1, values_only=True)))
        for row in ws.iter_rows(min_row=2, max_row=min(ws.max_row, 9), values_only=True):
            team_rows.append([clean_text(v) if not isinstance(v, (int, float)) else round(float(v), 2) for v in row[:14]])
        wb.close()

    return {
        "headline": "DC United are direct and reactive, but need more central control and half-space creation.",
        "keyFindings": [
            "Low-possession profile around 40.2% with opponents carrying more pass volume.",
            "Threat comes through flanks, crosses, transitions and individual moments.",
            "The first recruitment problem is not a classic touchline winger, but a creator who adds control and final-ball quality.",
            "Baribo needs better supply from between the lines and half-spaces.",
        ],
        "reportBullets": bullets[:34],
        "teamStatsPreview": team_rows,
    }


def league_matrix(candidates_by_role: dict[str, list[dict[str, Any]]]) -> list[dict[str, Any]]:
    counter: dict[str, dict[str, Any]] = {}
    for role_key, candidates in candidates_by_role.items():
        for c in candidates:
            entry = counter.setdefault(
                c["leagueKey"],
                {
                    "leagueKey": c["leagueKey"],
                    "leagueLevel": c["leagueLevel"],
                    "leagueMultiplier": c["leagueMultiplier"],
                    "country": c["country"],
                    "roles": defaultdict(int),
                    "topOverall": 0,
                    "candidateCount": 0,
                },
            )
            entry["roles"][role_key] += 1
            entry["candidateCount"] += 1
            entry["topOverall"] = max(entry["topOverall"], c["overallScore"])
    out = []
    for entry in counter.values():
        entry["roles"] = dict(entry["roles"])
        entry["topOverall"] = round(entry["topOverall"], 1)
        out.append(entry)
    return sorted(out, key=lambda item: (item["candidateCount"], item["topOverall"]), reverse=True)


def source_summary(rows: list[dict[str, Any]]) -> dict[str, Any]:
    league_counts = Counter(row["leagueKey"] for row in rows)
    lower = sum(1 for row in rows if row["isLowerLeague"])
    return {
        "totalPlayers": len(rows),
        "leagueCount": len(league_counts),
        "lowerLeagueRows": lower,
        "topLeagues": [{"league": k, "rows": v} for k, v in league_counts.most_common(30)],
    }


def main() -> None:
    rows, headers, metric_columns = read_player_rows()
    candidates_by_role, percentiles = build_candidates(rows, metric_columns)
    dc_players = build_dc_players(rows, percentiles, metric_columns)
    twins_by_dc_player = build_twins_by_dc_player(rows, dc_players, percentiles, metric_columns)
    data = {
        "generatedAt": datetime.now().isoformat(timespec="seconds"),
        "brand": {
            "name": "Talent Hunter",
            "claim": "AI-powered recruitment intelligence",
            "demoClient": "DC United",
        },
        "club": read_dc_context(),
        "summary": source_summary(rows),
        "dataColumns": headers,
        "numericMetricColumns": sorted(metric_columns),
        "roles": [
            {"key": key, **{k: v for k, v in role.items() if k != "metrics"}, "metrics": role["metrics"]}
            for key, role in ROLE_PROFILES.items()
        ],
        "scoreDefaults": {
            "roleFitWeight": 0.65,
            "translationWeight": 0.35,
            "leagueTranslationWeight": 0.42,
            "minutesReliabilityWeight": 0.24,
            "ageUpsideWeight": 0.16,
            "marketValueWeight": 0.12,
            "contractWeight": 0.06,
            "hiddenGemLift": 0.55,
            "safeModePenalty": 8,
        },
        "leagueMatrix": league_matrix(candidates_by_role),
        "dcPlayers": dc_players,
        "candidatesByRole": candidates_by_role,
        "twinsByDcPlayer": twins_by_dc_player,
    }
    payload = json.dumps(data, ensure_ascii=False, indent=2)
    OUTPUT.write_text(payload, encoding="utf-8")
    compact = json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    with gzip.open(OUTPUT_GZ, "wb", compresslevel=9) as gz_file:
        gz_file.write(compact)
    print(
        json.dumps(
            {
                "output": str(OUTPUT),
                "outputGz": str(OUTPUT_GZ),
                "rows": len(rows),
                "columns": len(headers),
                "numericMetricColumns": len(metric_columns),
                "dcPlayers": len(dc_players),
                "roles": {k: len(v) for k, v in candidates_by_role.items()},
                "twins": {k: len(v) for k, v in twins_by_dc_player.items()},
            },
            indent=2,
        )
    )


if __name__ == "__main__":
    main()
