import { loadMeta, loadIndex, loadPlayerProfile } from "./js/data-loader.js";
import { findAlternatives } from "./js/alternatives.js";
import {
  VALIDATION_LEVELS,
  LEVEL_STATUS,
  loadValidation,
  saveValidation,
  aggregateLiveValidation,
  validationLabel,
} from "./js/checklist.js";
import {
  DECISION_ROLES,
  DECISION_OPTIONS,
  loadDecision,
  saveDecision,
  aggregateDecisionStatus,
  decisionLabel,
  exportDecisionsAudit,
} from "./js/decision.js";
import { renderPlayerReportHtml, downloadReport } from "./js/reports.js";

const state = {
  meta: null,
  index: [],
  shortlistKey: null,
  selectedPlayerId: null,
  selectedProfile: null,
  activeRoleKey: "inverted_winger_10",
  search: { page: 1, pageSize: 50, sortKey: "overallFitScore", sortDir: -1 },
  bench: { country: "", league: "", position: "W" },
  filters: {
    q: "",
    country: "",
    league: "",
    position: "",
    maxAge: "",
    minMinutes: "",
    maxMarket: "",
    minJta: "",
    feasibilityBand: "",
  },
};

const money = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 0,
});

const FEASIBILITY_CLASS = { green: "band-green", amber: "band-amber", red: "band-red" };

function humanMetric(metric) {
  return String(metric).replace(/_/g, " ").replace(/\b pct\b/g, " %");
}

function formatValue(value) {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "number") {
    if (Math.abs(value) < 1 && !Number.isInteger(value)) return `${(value * 100).toFixed(1)}%`;
    return Number.isInteger(value) ? String(value) : value.toFixed(2);
  }
  return value;
}

function indexById(id) {
  return state.index.find((p) => p.id === id);
}

function activeRole() {
  return (state.meta?.roles || []).find((r) => r.key === state.activeRoleKey);
}

function filteredIndex() {
  const f = state.filters;
  let rows = state.index;
  if (f.q) {
    const q = f.q.toLowerCase();
    rows = rows.filter((p) => `${p.player} ${p.team} ${p.league}`.toLowerCase().includes(q));
  }
  if (f.country) rows = rows.filter((p) => p.country === f.country);
  if (f.league) rows = rows.filter((p) => p.leagueKey === f.league);
  if (f.position) rows = rows.filter((p) => p.normalizedPosition === f.position);
  if (f.maxAge) rows = rows.filter((p) => (p.age ?? 99) <= Number(f.maxAge));
  if (f.minMinutes) rows = rows.filter((p) => (p.minutes ?? 0) >= Number(f.minMinutes));
  if (f.maxMarket) rows = rows.filter((p) => !p.marketValue || p.marketValue <= Number(f.maxMarket));
  if (f.minJta) rows = rows.filter((p) => (p.jtaClubFitScore ?? 0) >= Number(f.minJta));
  if (f.feasibilityBand) rows = rows.filter((p) => p.feasibilityBand === f.feasibilityBand);
  const key = state.search.sortKey;
  const dir = state.search.sortDir;
  rows = [...rows].sort((a, b) => {
    const va = a[key] ?? -1;
    const vb = b[key] ?? -1;
    if (va < vb) return -1 * dir;
    if (va > vb) return 1 * dir;
    return 0;
  });
  return rows;
}

function pagedIndex() {
  const all = filteredIndex();
  const start = (state.search.page - 1) * state.search.pageSize;
  return { all, page: all.slice(start, start + state.search.pageSize), total: all.length };
}

async function selectPlayer(id) {
  state.selectedPlayerId = id;
  const row = indexById(id);
  if (!row) {
    state.selectedProfile = null;
    return;
  }
  document.getElementById("dataStatus").textContent = "Loading player shard…";
  try {
    state.selectedProfile = await loadPlayerProfile(row);
  } catch (e) {
    console.warn(e);
    state.selectedProfile = row;
  }
  document.getElementById("dataStatus").textContent =
    `${state.meta.summary.eligiblePlayers} Spieler · ${Object.keys(state.meta.rankings).length} Shortlists`;
  renderPlayerDetail();
  renderValidation();
  renderDecisionPanel();
  renderDecisionBoardList();
}

function renderDisclaimer() {
  const client = state.meta.client || {};
  document.getElementById("clientEyebrow").textContent =
    `Demo: ${client.client_name || state.meta.brand?.demoClient || "Client"}`;
  document.getElementById("disclaimerBanner").innerHTML = `
    <strong>Data trigger — keine Transferentscheidung.</strong>
    ${state.meta.disclaimer || client.disclaimer || ""}`;
  document.getElementById("validationSteps").innerHTML = (state.meta.validationSteps || [])
    .map((step) => `<li>${step}</li>`)
    .join("");
  const brandTitle = state.meta.brand?.name || "Codex Scouting Platform";
  document.querySelector(".brand-block h1").textContent = brandTitle;
  document.querySelector("#diagnosis h2").textContent = brandTitle;
}

function renderSummary() {
  const s = state.meta.summary || {};
  const cards = [
    ["Spieler gesamt", s.totalPlayers || 0],
    ["Minuten-eligible", s.eligiblePlayers || state.index.length],
    ["Länder", (s.countries || []).length],
    ["Shards", s.shardCount || "—"],
    ["Index", s.indexPlayers || state.index.length],
  ];
  document.getElementById("summaryGrid").innerHTML = cards
    .map(
      ([label, value]) =>
        `<article class="diagnosis-card"><span>${label}</span><b>${value}</b></article>`
    )
    .join("");
}

function renderClubRole() {
  const client = state.meta.client || {};
  const profile = client.clubProfile || {};
  const budget = client.budget || {};
  const needs = (profile.roleNeeds || [])
    .map((n) => `<li><b>${n.label || n.key}</b> — ${n.priority || "normal"}</li>`)
    .join("");
  document.getElementById("clubProfileBody").innerHTML = `
    <p><b>${profile.name || client.client_name}</b></p>
    <p>Besitz: ${profile.style?.possession ?? "—"} · Pressing: ${profile.style?.pressing ?? "—"}</p>
    <p>Angriffswege: ${(profile.style?.attackRoutes || []).join(", ") || "—"}</p>
    <p>Bedarf: ${profile.need || "—"}</p>
    <p>Budget max. Marktwert: ${budget.maxMarketValue ? money.format(budget.maxMarketValue) : "—"} · Max. Alter: ${budget.maxAge ?? "—"}</p>
    <ul>${needs || "<li>—</li>"}</ul>`;

  const roleSelect = document.getElementById("roleSelect");
  const roles = state.meta.roles || [];
  roleSelect.innerHTML = roles
    .map((r) => `<option value="${r.key}">${r.label || r.key}</option>`)
    .join("");
  roleSelect.value = state.activeRoleKey;
  const role = activeRole();
  const metrics = role?.key_metrics || [];
  document.getElementById("roleMetricsBody").innerHTML = metrics.length
    ? `<table class="inline-table"><tr><th>Metric</th><th>Gewicht</th></tr>${metrics
        .map((m) => `<tr><td>${humanMetric(m.metric || m.name)}</td><td>${m.weight ?? "—"}</td></tr>`)
        .join("")}</table>`
    : "<p>Keine Metriken für diese Rolle.</p>";
}

function leagueKeysForCountry(country) {
  const stats = state.meta.benchmarks?.leaguePositionStats || {};
  const keys = new Set();
  Object.values(stats).forEach((block) => {
    if (block.country === country) keys.add(block.leagueKey);
  });
  return [...keys].sort();
}

function populateBenchmarkFilters() {
  const countries = (state.meta.summary?.countries || []).filter(Boolean).sort();
  const countrySelect = document.getElementById("benchCountry");
  countrySelect.innerHTML = countries.map((c) => `<option value="${c}">${c}</option>`).join("");
  state.bench.country = countries[0] || "";
  updateBenchLeagues();
}

function updateBenchLeagues() {
  const leagues =
    state.meta.benchLeagues?.[state.bench.country] ||
    leagueKeysForCountry(state.bench.country);
  const leagueSelect = document.getElementById("benchLeague");
  leagueSelect.innerHTML = leagues.map((l) => `<option value="${l}">${l}</option>`).join("");
  state.bench.league = leagues[0] || "";
  renderBenchmarkTable();
}

function renderBenchmarkTable() {
  const position = document.getElementById("benchPosition").value;
  const stats = state.meta.benchmarks?.leaguePositionStats || {};
  const block = Object.values(stats).find(
    (entry) =>
      entry.country === state.bench.country &&
      entry.leagueKey === state.bench.league &&
      entry.normalizedPosition === position
  );
  const metrics = block?.keyMetrics || {};
  document.getElementById("benchmarkRows").innerHTML =
    Object.entries(metrics)
      .map(
        ([metric, values]) => `<tr>
      <td>${humanMetric(metric)}</td>
      <td>${formatValue(values.median)}</td>
      <td>${formatValue(values.p75)}</td>
      <td>${formatValue(values.p90)}</td>
      <td>${values.n ?? "—"}</td>
    </tr>`
      )
      .join("") || `<tr><td colspan="5">Kein Benchmark für diese Auswahl.</td></tr>`;
}

function populateSearchFilters() {
  const countries = [...new Set(state.index.map((p) => p.country).filter(Boolean))].sort();
  const leagues = [...new Set(state.index.map((p) => p.leagueKey).filter(Boolean))].sort();
  const positions = [...new Set(state.index.map((p) => p.normalizedPosition).filter(Boolean))].sort();
  const fill = (id, values, empty = "Alle") => {
    const el = document.getElementById(id);
    el.innerHTML =
      `<option value="">${empty}</option>` + values.map((v) => `<option value="${v}">${v}</option>`).join("");
  };
  fill("searchCountry", countries);
  fill("searchLeague", leagues);
  fill("searchPosition", positions);
}

function renderPlayerSearch() {
  const { all, page, total } = pagedIndex();
  const pages = Math.max(1, Math.ceil(total / state.search.pageSize));
  document.getElementById("searchResultCount").textContent = `${total} Treffer · Seite ${state.search.page}/${pages}`;
  document.getElementById("searchRows").innerHTML = page
    .map((row) => {
      const band = FEASIBILITY_CLASS[row.feasibilityBand] || "";
      return `<tr data-id="${row.id}" class="${row.id === state.selectedPlayerId ? "active-row" : ""}">
        <td>${row.player}</td>
        <td>${row.team}</td>
        <td>${row.league}</td>
        <td>${row.normalizedPosition}</td>
        <td>${row.age ?? "—"}</td>
        <td>${row.overallFitScore ?? "—"}</td>
        <td>${row.roleFitScore ?? "—"}</td>
        <td class="${band}">${row.feasibilityBand ?? "—"}</td>
      </tr>`;
    })
    .join("");
  document.querySelectorAll("#searchRows tr").forEach((tr) => {
    tr.addEventListener("click", () => {
      selectPlayer(tr.dataset.id);
      document.getElementById("player").scrollIntoView({ behavior: "smooth" });
    });
  });
  document.getElementById("searchPrev").disabled = state.search.page <= 1;
  document.getElementById("searchNext").disabled = state.search.page >= pages;
}

function populateShortlists() {
  const rankings = state.meta.rankings || {};
  const keys = Object.keys(rankings);
  state.shortlistKey = state.meta.defaultShortlist || keys[0];
  const select = document.getElementById("shortlistSelect");
  select.innerHTML = keys
    .map((key) => `<option value="${key}">${rankings[key].label || key}</option>`)
    .join("");
  select.value = state.shortlistKey;
  renderRankings();
}

function currentShortlistRows() {
  const block = state.meta.rankings?.[state.shortlistKey];
  if (!block) return [];
  const q = document.getElementById("rankingSearch").value.trim().toLowerCase();
  return block.rows.filter((row) => {
    if (!q) return true;
    return `${row.player} ${row.team} ${row.league}`.toLowerCase().includes(q);
  });
}

function renderRankings() {
  const block = state.meta.rankings?.[state.shortlistKey];
  document.getElementById("shortlistTitle").textContent = block?.label || "Shortlist";
  const rows = currentShortlistRows();
  document.getElementById("shortlistCount").textContent = `${rows.length} / ${block?.totalMatches || 0}`;
  document.getElementById("rankingRows").innerHTML = rows
    .map(
      (row) => `<tr data-id="${row.id}" class="${row.id === state.selectedPlayerId ? "active-row" : ""}">
      <td>${row.rank}</td>
      <td>${row.player}</td>
      <td>${row.team}</td>
      <td>${row.league}</td>
      <td>${row.age ?? "—"}</td>
      <td>${row.minutesPlayed ?? "—"}</td>
      <td>${row.bestJtaClubFit ?? "—"}</td>
      <td>${row.bestJtaScore ?? "—"}</td>
      <td>${row.overallFitScore ?? row.ownLeagueProfilePercentile ?? "—"}</td>
      <td>${row.feasibilityBand ?? "—"}</td>
    </tr>`
    )
    .join("");
  document.querySelectorAll("#rankingRows tr").forEach((tr) => {
    tr.addEventListener("click", () => selectPlayer(tr.dataset.id));
  });
}

function renderPlayerDetail() {
  const player = state.selectedProfile;
  if (!player) {
    document.getElementById("detailName").textContent = "Spieler aus Suche oder Shortlist wählen";
    document.getElementById("scoreGrid").innerHTML = "";
    document.getElementById("alternativesList").innerHTML = "";
    return;
  }
  document.getElementById("detailName").textContent = player.player;
  document.getElementById("detailJta").textContent = `${player.jtaClubFitScore ?? player.bestJtaScore ?? "—"} JTA`;
  document.getElementById("detailMeta").innerHTML = `
    <span>${player.team}</span>
    <span>${player.league}</span>
    <span>${player.position || player.normalizedPosition}</span>
    <span>Alter ${player.age ?? "—"}</span>
    <span>${player.minutes ?? "—"} min</span>
    <span>${player.marketValue ? money.format(player.marketValue) : "Markt n/a"}</span>
    <span class="${FEASIBILITY_CLASS[player.feasibilityBand] || ""}">${player.feasibilityBand ?? "—"} Machbarkeit</span>`;
  const scores = [
    ["Role Fit", player.roleFitScore],
    ["League Adj.", player.leagueAdjustedScore],
    ["JTA Club Fit", player.jtaClubFitScore],
    ["Feasibility", player.feasibilityScore],
    ["Overall Fit", player.overallFitScore],
  ];
  document.getElementById("scoreGrid").innerHTML = scores
    .map(([label, val]) => `<article class="diagnosis-card"><span>${label}</span><b>${val ?? "—"}</b></article>`)
    .join("");
  renderDetailTab(document.querySelector(".detail-tab.active")?.dataset.tab || "metrics");
  const alts = findAlternatives(player, state.index, 5);
  document.getElementById("alternativesList").innerHTML = alts.length
    ? `<ul>${alts
        .map(
          (a) =>
            `<li><button type="button" class="link-button" data-alt-id="${a.id}">${a.player}</button> — ${a.team} (${a.overallFitScore ?? "—"})</li>`
        )
        .join("")}</ul>`
    : "<p>Keine Alternativen gefunden.</p>";
  document.querySelectorAll("[data-alt-id]").forEach((btn) => {
    btn.addEventListener("click", () => selectPlayer(btn.dataset.altId));
  });
}

function renderDetailTab(tab) {
  const player = state.selectedProfile;
  if (!player) return;
  document.querySelectorAll(".detail-tab").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.tab === tab);
  });
  const el = document.getElementById("detailTabContent");
  if (tab === "jta") {
    const scores = player.jtaFitScores || {};
    el.innerHTML = `<ul>${Object.entries(scores)
      .map(([club, score]) => `<li><b>${club}</b>: ${score}</li>`)
      .join("")}</ul>`;
  } else if (tab === "role") {
    const breakdown = player.roleFitBreakdown || [];
    el.innerHTML = breakdown.length
      ? `<table class="inline-table"><tr><th>Metric</th><th>%</th></tr>${breakdown
          .map((r) => `<tr><td>${humanMetric(r.metric)}</td><td>${r.percentile ?? r.score ?? "—"}</td></tr>`)
          .join("")}</table>`
      : "<p>Rollen-Breakdown nach Shard-Laden.</p>";
  } else if (tab === "metrics") {
    const metrics = player.metricPercentiles || {};
    el.innerHTML = `<table class="inline-table"><tr><th>Metric</th><th>Perzentil</th></tr>${Object.entries(metrics)
      .map(([m, p]) => `<tr><td>${humanMetric(m)}</td><td>${p}</td></tr>`)
      .join("")}</table>`;
  } else {
    el.innerHTML = `
      <p><b>P90:</b> ${(player.p90StandoutMetrics || []).map(humanMetric).join(", ") || "—"}</p>
      <p><b>Risiken:</b> ${(player.riskMetrics || []).map(humanMetric).join(", ") || "—"}</p>`;
  }
}

function renderValidation() {
  const player = state.selectedProfile;
  const container = document.getElementById("validationLevels");
  if (!player) {
    container.innerHTML = "<p>Spieler wählen.</p>";
    return;
  }
  const payload = loadValidation(player.id);
  const live = aggregateLiveValidation(payload);
  document.getElementById("validationStatus").textContent = validationLabel(live);
  container.innerHTML = VALIDATION_LEVELS.map((level) => {
    const current = payload[level.key] || "";
    const opts = LEVEL_STATUS.map(
      (s) =>
        `<option value="${s}" ${current === s ? "selected" : ""}>${s}</option>`
    ).join("");
    return `<label class="validation-row">
      <span>${level.label}</span>
      <select data-level="${level.key}"><option value="">—</option>${opts}</select>
    </label>`;
  }).join("");
  container.querySelectorAll("select").forEach((sel) => {
    sel.addEventListener("change", () => {
      const next = loadValidation(player.id);
      next[sel.dataset.level] = sel.value || undefined;
      if (!sel.value) delete next[sel.dataset.level];
      next.liveValidation = aggregateLiveValidation(next);
      saveValidation(player.id, next);
      document.getElementById("validationStatus").textContent = validationLabel(next.liveValidation);
    });
  });
}

function renderDecisionPanel() {
  const player = state.selectedProfile;
  const container = document.getElementById("decisionRoles");
  if (!player) {
    container.innerHTML = "<p>Spieler wählen.</p>";
    return;
  }
  const payload = loadDecision(player.id);
  container.innerHTML = DECISION_ROLES.map((role) => {
    const row = payload[role.key] || {};
    const opts = DECISION_OPTIONS.map(
      (o) => `<option value="${o.value}" ${row.vote === o.value ? "selected" : ""}>${o.label}</option>`
    ).join("");
    return `<div class="decision-role-card">
      <h3>${role.label}</h3>
      <select data-role="${role.key}"><option value="">—</option>${opts}</select>
      <textarea data-comment="${role.key}" placeholder="Kommentar">${row.comment || ""}</textarea>
    </div>`;
  }).join("");
  const status = aggregateDecisionStatus(payload);
  document.getElementById("decisionAggregate").textContent = decisionLabel(status);
  container.querySelectorAll("select").forEach((sel) => {
    sel.addEventListener("change", () => persistDecision(player.id, container));
  });
  container.querySelectorAll("textarea").forEach((ta) => {
    ta.addEventListener("blur", () => persistDecision(player.id, container));
  });
}

function persistDecision(playerId, container) {
  const payload = loadDecision(playerId);
  DECISION_ROLES.forEach((role) => {
    const vote = container.querySelector(`select[data-role="${role.key}"]`)?.value;
    const comment = container.querySelector(`textarea[data-comment="${role.key}"]`)?.value;
    if (vote || comment) {
      payload[role.key] = {
        vote: vote || undefined,
        comment: comment || "",
        at: new Date().toISOString(),
      };
    }
  });
  payload.decisionStatus = aggregateDecisionStatus(payload);
  saveDecision(playerId, payload);
  document.getElementById("decisionAggregate").textContent = decisionLabel(payload.decisionStatus);
  renderDecisionBoardList();
}

function renderDecisionBoardList() {
  const rows = currentShortlistRows();
  const el = document.getElementById("decisionBoardRows");
  el.innerHTML = rows
    .map((row) => {
      const d = loadDecision(row.id);
      const v = loadValidation(row.id);
      return `<tr data-id="${row.id}">
        <td>${row.rank}</td>
        <td>${row.player}</td>
        <td>${decisionLabel(d.decisionStatus || "pending")}</td>
        <td>${validationLabel(v.liveValidation || "pending")}</td>
      </tr>`;
    })
    .join("");
  el.querySelectorAll("tr").forEach((tr) => {
    tr.addEventListener("click", () => selectPlayer(tr.dataset.id));
  });
}

function bindEvents() {
  document.getElementById("benchCountry").addEventListener("change", (e) => {
    state.bench.country = e.target.value;
    updateBenchLeagues();
  });
  document.getElementById("benchLeague").addEventListener("change", (e) => {
    state.bench.league = e.target.value;
    renderBenchmarkTable();
  });
  document.getElementById("benchPosition").addEventListener("change", renderBenchmarkTable);
  document.getElementById("shortlistSelect").addEventListener("change", (e) => {
    state.shortlistKey = e.target.value;
    renderRankings();
    renderDecisionBoardList();
  });
  document.getElementById("rankingSearch").addEventListener("input", () => {
    renderRankings();
    renderDecisionBoardList();
  });
  document.querySelectorAll(".detail-tab").forEach((btn) => {
    btn.addEventListener("click", () => renderDetailTab(btn.dataset.tab));
  });
  document.getElementById("roleSelect").addEventListener("change", (e) => {
    state.activeRoleKey = e.target.value;
    renderClubRole();
  });

  const filterIds = [
    ["searchQuery", "q"],
    ["searchCountry", "country"],
    ["searchLeague", "league"],
    ["searchPosition", "position"],
    ["searchMaxAge", "maxAge"],
    ["searchMinMinutes", "minMinutes"],
    ["searchMaxMarket", "maxMarket"],
    ["searchMinJta", "minJta"],
    ["searchFeasibility", "feasibilityBand"],
  ];
  filterIds.forEach(([id, key]) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener("input", () => {
      state.filters[key] = el.value;
      state.search.page = 1;
      renderPlayerSearch();
    });
    el.addEventListener("change", () => {
      state.filters[key] = el.value;
      state.search.page = 1;
      renderPlayerSearch();
    });
  });
  document.getElementById("searchSort").addEventListener("change", (e) => {
    state.search.sortKey = e.target.value;
    renderPlayerSearch();
  });
  document.getElementById("searchPrev").addEventListener("click", () => {
    state.search.page = Math.max(1, state.search.page - 1);
    renderPlayerSearch();
  });
  document.getElementById("searchNext").addEventListener("click", () => {
    state.search.page += 1;
    renderPlayerSearch();
  });
  document.getElementById("exportDecisionAudit").addEventListener("click", () => {
    const ids = currentShortlistRows().map((r) => r.id);
    const blob = new Blob([exportDecisionsAudit(ids)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "decision-audit.json";
    a.click();
  });
  ["de", "nl", "en"].forEach((lang) => {
    document.getElementById(`report${lang.toUpperCase()}`)?.addEventListener("click", async () => {
      const player = state.selectedProfile;
      if (!player) return;
      const alts = findAlternatives(player, state.index, 5);
      const html = renderPlayerReportHtml(player, {
        lang,
        roleLabel: activeRole()?.label || state.activeRoleKey,
        alternatives: alts,
        decision: loadDecision(player.id),
        validation: loadValidation(player.id),
      });
      downloadReport(html, `report-${player.player.replace(/\s+/g, "-")}-${lang}.html`);
    });
  });
}

async function boot() {
  const status = document.getElementById("dataStatus");
  try {
    status.textContent = "Lade Meta…";
    state.meta = await loadMeta();
    state.activeRoleKey = state.meta.defaultRole || state.activeRoleKey;
    status.textContent = "Lade Index (alle Spieler)…";
    state.index = await loadIndex();
    renderDisclaimer();
    renderSummary();
    renderClubRole();
    populateBenchmarkFilters();
    populateSearchFilters();
    populateShortlists();
    renderPlayerSearch();
    renderDecisionBoardList();
    bindEvents();
    document.querySelector(".status-dot").style.background = "#31b879";
    status.textContent = `${state.index.length} Spieler index · live`;
    const first = currentShortlistRows()[0];
    if (first) await selectPlayer(first.id);
  } catch (error) {
    status.textContent = `Datenladefehler — ${error.message}`;
    console.error(error);
  }
}

document.addEventListener("DOMContentLoaded", boot);
