const state = {
  data: null,
  mode: "role",
  role: "inverted_winger_10",
  selectedId: null,
  selectedDcPlayerId: null,
  detailTab: "summary",
  leagueOverrides: {},
  filters: {
    league: "all",
    level: "all",
    query: "",
    minMinutes: 450,
    maxAge: 31,
    maxMarket: 6000000,
    lowerOnly: true,
  },
  params: {
    roleWeight: 0.65,
    leagueWeight: 0.42,
    marketWeight: 0.12,
    hiddenGem: false,
    safeMode: false,
  },
};

const LOGO_MARK_SM =
  '<div class="logo-mark logo-mark--sm" role="img" aria-label="Talent Hunter"><img src="./assets/talent-hunter-logo.svg" alt="" width="58" height="58" /></div>';

const money = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 0,
});

const number = new Intl.NumberFormat("en-US");

const els = {};

async function loadAppData() {
  const sources = ["./data/app-data.json.gz", "./data/app-data.json"];
  for (const url of sources) {
    const response = await fetch(url);
    if (!response.ok) continue;
    if (url.endsWith(".gz")) {
      const stream = response.body.pipeThrough(new DecompressionStream("gzip"));
      return JSON.parse(await new Response(stream).text());
    }
    return response.json();
  }
  throw new Error("Could not load app data");
}

document.addEventListener("DOMContentLoaded", async () => {
  cacheElements();
  bindStaticControls();
  try {
    state.data = await loadAppData();
    initializeApp();
    document.querySelector(".status-dot").style.background = "#31b879";
    document.getElementById("dataStatus").textContent = "Consolidated data loaded";
  } catch (error) {
    document.getElementById("dataStatus").textContent = "Data load failed";
    console.error(error);
  }
});

function cacheElements() {
  [
    "clubHeadline",
    "diagnosisGrid",
    "modeSelect",
    "dcPlayerPitch",
    "selectedDcPill",
    "selectedDcCard",
    "roleSelect",
    "leagueSelect",
    "levelSelect",
    "searchInput",
    "minMinutes",
    "maxAge",
    "maxMarket",
    "lowerOnly",
    "roleWeight",
    "roleWeightValue",
    "leagueWeight",
    "leagueWeightValue",
    "marketWeight",
    "marketWeightValue",
    "hiddenGemMode",
    "safeMode",
    "leagueEditor",
    "leagueMatrix",
    "candidateRows",
    "resultCount",
    "detailName",
    "detailScore",
    "detailMeta",
    "fitHeader",
    "upgradeHeader",
    "detailTabContent",
    "metricRadar",
    "metricList",
    "briefOutput",
  ].forEach((id) => {
    els[id] = document.getElementById(id);
  });
}

function bindStaticControls() {
  document.getElementById("resetMultipliers").addEventListener("click", () => {
    state.leagueOverrides = {};
    renderLeagueEditor();
    renderAll();
  });
  document.getElementById("generateBrief").addEventListener("click", renderBrief);
  document.getElementById("printBrief").addEventListener("click", () => window.print());
  document.getElementById("exportCsv").addEventListener("click", exportCsv);
  document.querySelectorAll(".detail-tab").forEach((button) => {
    button.addEventListener("click", () => {
      state.detailTab = button.dataset.tab;
      document.querySelectorAll(".detail-tab").forEach((tab) => tab.classList.toggle("active", tab === button));
      const selected = currentSelectedEntity(filteredCandidates());
      if (selected) renderDetail(selected);
    });
  });
}

function initializeApp() {
  const { data } = state;
  state.role = data.roles[0].key;
  els.clubHeadline.textContent = data.club.headline;
  renderDiagnosis();
  renderDcPitch();
  buildRoleSelect();
  buildLeagueFilters();
  bindControls();
  renderLeagueEditor();
  renderAll();
}

function renderDiagnosis() {
  const findings = state.data.club.keyFindings;
  const titles = ["Identity", "Control gap", "Role need", "Recruitment logic"];
  els.diagnosisGrid.innerHTML = findings
    .map((text, index) => `<div class="finding"><b>${titles[index]}</b><p>${text}</p></div>`)
    .join("");
}

function renderDcPitch() {
  const players = state.data.dcPlayers || [];
  els.dcPlayerPitch.querySelectorAll(".dc-marker").forEach((marker) => marker.remove());
  players.slice(0, 18).forEach((player) => {
    const marker = document.createElement("button");
    marker.className = `dc-marker${player.id === state.selectedDcPlayerId ? " active" : ""}`;
    marker.style.left = `${player.pitch?.x ?? 50}%`;
    marker.style.top = `${player.pitch?.y ?? 50}%`;
    marker.dataset.id = player.id;
    marker.title = `${player.player} · ${player.position}`;
    marker.textContent = player.player
      .split(" ")
      .map((part) => part[0])
      .join("")
      .slice(0, 3);
    marker.addEventListener("click", () => selectDcPlayer(player.id));
    els.dcPlayerPitch.appendChild(marker);
  });
  renderSelectedDcCard();
}

function selectDcPlayer(id) {
  const player = state.data.dcPlayers.find((item) => item.id === id);
  if (!player) return;
  state.selectedDcPlayerId = id;
  state.mode = "twin";
  state.role = player.roleKey || state.role;
  state.selectedId = referenceRowId(player.id);
  els.modeSelect.value = "twin";
  els.roleSelect.value = state.role;
  renderDcPitch();
  buildLeagueFilters();
  renderLeagueEditor();
  renderAll();
}

function renderSelectedDcCard() {
  const player = state.data.dcPlayers.find((item) => item.id === state.selectedDcPlayerId);
  if (!player) {
    els.selectedDcPill.textContent = "No player selected";
    els.selectedDcCard.innerHTML = `<p class="selected-empty">Pick a DC United player to load the reference profile.</p>`;
    return;
  }
  const profile = player.profile || {};
  const topMetrics = topMetricPercentiles(player, 5);
  els.selectedDcPill.textContent = player.player;
  els.selectedDcCard.innerHTML = `
    <div class="selected-dc-title">
      <div>
        <b>${player.player}</b>
        <span>${player.position} · DC United reference</span>
      </div>
      <span class="ref-badge">in comparison table</span>
    </div>
    <div class="selected-dc-grid">
      <div><span>Age</span><b>${player.age ?? "-"}</b></div>
      <div><span>Foot</span><b>${player.foot || "-"}</b></div>
      <div><span>Minutes</span><b>${number.format(player.minutes || 0)}</b></div>
      <div><span>Market</span><b>${player.marketValue ? money.format(player.marketValue) : "unknown"}</b></div>
      <div><span>Contract</span><b>${formatContract(player.contractExpires)}</b></div>
      <div><span>Passport</span><b>${profile.passport_country || profile.birth_country || player.country || "-"}</b></div>
    </div>
    <div class="selected-dc-metrics">
      ${topMetrics
        .map(
          (metric) => `
            <span>
              <b>${humanMetric(metric.metric)}</b>
              ${formatValue(metric.value)} · ${metric.percentile} pct
            </span>
          `,
        )
        .join("")}
    </div>
  `;
}

function buildRoleSelect() {
  els.roleSelect.innerHTML = state.data.roles
    .map((role) => `<option value="${role.key}">${role.label}</option>`)
    .join("");
  els.roleSelect.value = state.role;
}

function buildLeagueFilters() {
  const roleCandidates = allCandidates();
  const leagues = [...new Set(roleCandidates.map((c) => c.leagueKey))].sort();
  const levels = [...new Set(roleCandidates.map((c) => c.leagueLevel))].sort();
  els.leagueSelect.innerHTML = `<option value="all">All leagues</option>${leagues
    .map((league) => `<option value="${escapeAttr(league)}">${league}</option>`)
    .join("")}`;
  els.levelSelect.innerHTML = `<option value="all">All levels</option>${levels
    .map((level) => `<option value="${escapeAttr(level)}">${level}</option>`)
    .join("")}`;
}

function bindControls() {
  els.modeSelect.addEventListener("change", () => {
    state.mode = els.modeSelect.value;
    state.selectedId = null;
    if (state.mode === "twin" && !state.selectedDcPlayerId && state.data.dcPlayers.length) {
      state.selectedDcPlayerId = state.data.dcPlayers[0].id;
      state.role = state.data.dcPlayers[0].roleKey || state.role;
      els.roleSelect.value = state.role;
    }
    renderDcPitch();
    buildLeagueFilters();
    renderLeagueEditor();
    renderAll();
  });
  els.roleSelect.addEventListener("change", () => {
    state.role = els.roleSelect.value;
    state.selectedId = null;
    state.mode = "role";
    els.modeSelect.value = "role";
    state.filters.league = "all";
    state.filters.level = "all";
    buildLeagueFilters();
    renderLeagueEditor();
    renderAll();
  });
  [
    ["leagueSelect", "league"],
    ["levelSelect", "level"],
    ["searchInput", "query"],
    ["minMinutes", "minMinutes"],
    ["maxAge", "maxAge"],
    ["maxMarket", "maxMarket"],
  ].forEach(([id, key]) => {
    els[id].addEventListener("input", () => {
      const value = els[id].type === "number" ? Number(els[id].value || 0) : els[id].value;
      state.filters[key] = value;
      renderAll();
    });
  });
  els.lowerOnly.addEventListener("change", () => {
    state.filters.lowerOnly = els.lowerOnly.checked;
    renderAll();
  });
  els.roleWeight.addEventListener("input", () => {
    state.params.roleWeight = Number(els.roleWeight.value) / 100;
    els.roleWeightValue.textContent = `${els.roleWeight.value}%`;
    renderAll();
  });
  els.leagueWeight.addEventListener("input", () => {
    state.params.leagueWeight = Number(els.leagueWeight.value) / 100;
    els.leagueWeightValue.textContent = `${els.leagueWeight.value}%`;
    renderAll();
  });
  els.marketWeight.addEventListener("input", () => {
    state.params.marketWeight = Number(els.marketWeight.value) / 100;
    els.marketWeightValue.textContent = `${els.marketWeight.value}%`;
    renderAll();
  });
  els.hiddenGemMode.addEventListener("change", () => {
    state.params.hiddenGem = els.hiddenGemMode.checked;
    renderAll();
  });
  els.safeMode.addEventListener("change", () => {
    state.params.safeMode = els.safeMode.checked;
    renderAll();
  });
}

function allCandidates() {
  if (state.mode === "twin" && state.selectedDcPlayerId) {
    return state.data.twinsByDcPlayer?.[state.selectedDcPlayerId] || [];
  }
  return state.data.candidatesByRole[state.role] || [];
}

function getRole() {
  return state.data.roles.find((role) => role.key === state.role);
}

function renderAll() {
  const scored = filteredCandidates();
  const reference = selectedReferenceProfile();
  els.fitHeader.textContent = state.mode === "twin" ? "Similarity" : "Role Fit";
  els.upgradeHeader.textContent = state.mode === "twin" ? "Upgrade" : "Data";
  renderLeagueMatrix(scored);
  renderRows(scored);
  const selected = currentSelectedEntity(scored);
  if (selected) {
    state.selectedId = selected.id;
    renderDetail(selected);
    renderBrief();
  }
  els.resultCount.textContent =
    state.mode === "twin" && reference
      ? `${number.format(scored.length)} candidates + DC reference`
      : `${number.format(scored.length)} candidates`;
  if (!els.briefOutput.innerHTML.trim() && selected) {
    renderBrief();
  }
}

function filteredCandidates() {
  const filters = state.filters;
  const query = filters.query.trim().toLowerCase();
  return allCandidates()
    .filter((candidate) => {
      if (filters.league !== "all" && candidate.leagueKey !== filters.league) return false;
      if (filters.level !== "all" && candidate.leagueLevel !== filters.level) return false;
      if (filters.lowerOnly && !candidate.isLowerLeague) return false;
      if ((candidate.minutes || 0) < filters.minMinutes) return false;
      if (candidate.age && candidate.age > filters.maxAge) return false;
      if (candidate.marketValue && candidate.marketValue > filters.maxMarket) return false;
      if (query) {
        const haystack = `${candidate.player} ${candidate.team} ${candidate.leagueKey} ${candidate.position}`.toLowerCase();
        if (!haystack.includes(query)) return false;
      }
      return true;
    })
    .map((candidate) => ({ ...candidate, dynamic: calculateDynamicScores(candidate) }))
    .sort((a, b) => b.dynamic.overall - a.dynamic.overall);
}

function calculateDynamicScores(candidate) {
  const roleWeight = state.params.roleWeight;
  const translationWeight = 1 - roleWeight;
  const leagueMultiplier = effectiveLeagueMultiplier(candidate);
  let leagueWeight = state.params.leagueWeight;
  let marketWeight = state.params.marketWeight;
  let minutesWeight = 0.24;
  let ageWeight = 0.16;
  let contractWeight = 0.06;

  if (state.params.safeMode) {
    leagueWeight += 0.08;
    minutesWeight += 0.07;
    marketWeight += 0.03;
  }

  const total = leagueWeight + minutesWeight + ageWeight + marketWeight + contractWeight;
  let translation =
    ((leagueMultiplier * 100) * leagueWeight +
      minutesScore(candidate.minutes) * minutesWeight +
      ageScore(candidate.age) * ageWeight +
      marketScore(candidate.marketValue) * marketWeight +
      contractScore(candidate.contractExpires) * contractWeight) /
    total;

  if (state.params.safeMode && candidate.minutes < 900) translation -= 6;
  if (state.params.safeMode && leagueMultiplier < 0.86) translation -= 5;

  translation = clamp(translation);
  if (state.mode === "twin") {
    const similarity = candidate.similarityScore ?? candidate.roleFitScore ?? 0;
    const upgrade = candidate.upgradeScore ?? 0;
    const completeness = candidate.dataCompleteness ?? 0;
    const overall = clamp(similarity * 0.45 + upgrade * 0.25 + translation * 0.25 + completeness * 0.05);
    return {
      roleFit: round1(similarity),
      upgrade: round1(upgrade),
      translation: round1(translation),
      overall: round1(overall),
      leagueMultiplier: round2(leagueMultiplier),
      completeness: round1(completeness),
    };
  }
  const completeness = candidate.dataCompleteness ?? 0;
  const overall = clamp(candidate.roleFitScore * roleWeight + translation * translationWeight);
  return {
    roleFit: round1(candidate.roleFitScore),
    upgrade: round1(completeness),
    translation: round1(translation),
    overall: round1(overall),
    leagueMultiplier: round2(leagueMultiplier),
    completeness: round1(completeness),
  };
}

function effectiveLeagueMultiplier(candidate) {
  const override = state.leagueOverrides[candidate.leagueKey];
  let multiplier = override ?? candidate.leagueMultiplier;
  if (state.params.hiddenGem) {
    multiplier = 1 - (1 - multiplier) * 0.45;
  }
  return clamp(multiplier, 0.4, 1.15);
}

function renderLeagueEditor() {
  const counts = new Map();
  allCandidates().forEach((candidate) => {
    const current = counts.get(candidate.leagueKey) || { count: 0, item: candidate };
    current.count += 1;
    counts.set(candidate.leagueKey, current);
  });
  const rows = [...counts.entries()]
    .sort((a, b) => b[1].count - a[1].count)
    .slice(0, 80);

  els.leagueEditor.innerHTML = rows
    .map(([league, info]) => {
      const value = state.leagueOverrides[league] ?? info.item.leagueMultiplier;
      return `
        <label class="league-factor">
          <span>${league}<br><small>${info.item.leagueLevel} · ${info.count} players</small></span>
          <input type="number" min="0.4" max="1.15" step="0.01" value="${round2(value)}" data-league="${escapeAttr(league)}">
        </label>
      `;
    })
    .join("");

  els.leagueEditor.querySelectorAll("input").forEach((input) => {
    input.addEventListener("input", () => {
      state.leagueOverrides[input.dataset.league] = Number(input.value);
      renderAll();
    });
  });
}

function renderLeagueMatrix(scored) {
  const map = new Map();
  scored.forEach((candidate) => {
    const item =
      map.get(candidate.leagueKey) ||
      {
        leagueKey: candidate.leagueKey,
        leagueLevel: candidate.leagueLevel,
        count: 0,
        best: 0,
        avg: 0,
      };
    item.count += 1;
    item.best = Math.max(item.best, candidate.dynamic.overall);
    item.avg += candidate.dynamic.overall;
    map.set(candidate.leagueKey, item);
  });

  els.leagueMatrix.innerHTML = [...map.values()]
    .sort((a, b) => b.best - a.best || b.count - a.count)
    .slice(0, 15)
    .map((item) => {
      const avg = item.count ? item.avg / item.count : 0;
      return `
        <button class="league-tile" data-league="${escapeAttr(item.leagueKey)}">
          <b>${item.leagueKey}</b>
          <span>${item.count} players · best ${round1(item.best)} · avg ${round1(avg)}</span>
          <span>${item.leagueLevel}</span>
        </button>
      `;
    })
    .join("");

  els.leagueMatrix.querySelectorAll("button").forEach((button) => {
    button.addEventListener("click", () => {
      state.filters.league = button.dataset.league;
      els.leagueSelect.value = state.filters.league;
      renderAll();
    });
  });
}

function renderRows(scored) {
  const rows = scored.slice(0, 110);
  const reference = selectedReferenceProfile();
  const referenceHtml =
    state.mode === "twin" && reference
      ? `
        <tr class="reference-row ${state.selectedId === reference.id ? "selected-row" : ""}" data-id="${reference.id}" data-reference="true">
          <td><b>${reference.player}</b><br><span>DC reference · ${reference.position}</span></td>
          <td>${reference.team}</td>
          <td>${reference.leagueKey}</td>
          <td>${reference.leagueLevel}</td>
          <td>${reference.age ?? "-"}</td>
          <td>${number.format(reference.minutes || 0)}</td>
          <td class="score-cell score-high">100</td>
          <td><span class="ref-badge">Base</span></td>
          <td class="score-cell score-high">100</td>
          <td><span class="ref-badge">DC player</span></td>
          <td>${reference.riskNote}</td>
        </tr>
      `
      : "";
  els.candidateRows.innerHTML =
    referenceHtml +
    rows
    .map((candidate) => {
      const selected = candidate.id === state.selectedId ? "selected-row" : "";
      return `
        <tr class="${selected}" data-id="${candidate.id}">
          <td><b>${candidate.player}</b><br><span>${candidate.position}</span></td>
          <td>${candidate.team}</td>
          <td>${candidate.leagueKey}</td>
          <td>${candidate.leagueLevel}</td>
          <td>${candidate.age ?? "-"}</td>
          <td>${number.format(candidate.minutes || 0)}</td>
          <td class="score-cell ${scoreClass(candidate.dynamic.roleFit)}">${candidate.dynamic.roleFit}</td>
          <td class="score-cell ${scoreClass(candidate.dynamic.upgrade)}">${candidate.dynamic.upgrade}</td>
          <td class="score-cell ${scoreClass(candidate.dynamic.translation)}">${candidate.dynamic.translation}</td>
          <td class="score-cell ${scoreClass(candidate.dynamic.overall)}">${candidate.dynamic.overall}</td>
          <td>${candidate.riskNote}</td>
        </tr>
      `;
    })
    .join("");

  els.candidateRows.querySelectorAll("tr").forEach((row) => {
    row.addEventListener("click", () => {
      state.selectedId = row.dataset.id;
      const selected = row.dataset.reference === "true" ? selectedReferenceProfile() : scored.find((candidate) => candidate.id === state.selectedId);
      renderRows(scored);
      renderDetail(selected);
      renderBrief();
    });
  });
}

function renderDetail(candidate) {
  if (!candidate) return;
  const dyn = candidate.dynamic || calculateDynamicScores(candidate);
  const reference = selectedDcPlayer();
  els.detailName.textContent = candidate.player;
  els.detailScore.textContent = candidate.isReference ? "DC" : dyn.overall;
  els.detailMeta.innerHTML = [
    ["Club", candidate.team],
    ["League", `${candidate.leagueKey} (${candidate.leagueLevel})`],
    ["Mode", candidate.isReference ? "Selected DC reference" : state.mode === "twin" && reference ? `Twin of ${reference.player}` : getRole().label],
    ["Age / Foot", `${candidate.age ?? "-"} / ${candidate.foot}`],
    ["Market", candidate.marketValue ? money.format(candidate.marketValue) : "unknown"],
    ["Minutes", number.format(candidate.minutes || 0)],
    ["League factor", dyn.leagueMultiplier],
    ["Raw fields", `${candidate.rawProfile?.length || 0} / ${state.data.dataColumns.length}`],
    ["Source", candidate.sourceFile],
  ]
    .map(([label, value]) => `<div><span>${label}</span><b>${value}</b></div>`)
    .join("");

  renderDetailTab(candidate);
  drawRadar(candidate);
  const metricRows = normalizedTopMetrics(candidate);
  els.metricList.innerHTML = metricRows
    .map(
      (metric) => `
        <div class="metric-bar">
          <div>
            <span>${humanMetric(metric.metric)}</span>
            <div class="metric-track"><div class="metric-fill" style="width:${metric.percentile}%"></div></div>
          </div>
          <b>${metric.percentile}</b>
        </div>
      `,
    )
    .join("");
}

function selectedDcPlayer() {
  return state.data.dcPlayers.find((player) => player.id === state.selectedDcPlayerId);
}

function referenceRowId(id) {
  return `dc-reference:${id}`;
}

function selectedReferenceProfile() {
  const player = selectedDcPlayer();
  if (!player) return null;
  return {
    ...player,
    id: referenceRowId(player.id),
    referencePlayerId: player.id,
    isReference: true,
    leagueKey: "MLS / DC United",
    leagueLevel: "Current squad reference",
    leagueMultiplier: 1,
    isLowerLeague: false,
    riskNote: "Current DC United baseline",
    topMetrics: topMetricPercentiles(player, 8),
    dynamic: {
      roleFit: 100,
      upgrade: 0,
      translation: 100,
      overall: 100,
      leagueMultiplier: 1,
      completeness: round1(player.dataCompleteness || 0),
    },
  };
}

function currentSelectedEntity(scored) {
  const reference = selectedReferenceProfile();
  if (reference && state.selectedId === reference.id) return reference;
  return scored.find((candidate) => candidate.id === state.selectedId) || (state.mode === "twin" && reference ? reference : scored[0]);
}

function topMetricPercentiles(player, limit = 8) {
  return Object.entries(player.metricPercentiles || {})
    .filter(([, percentile]) => Number.isFinite(Number(percentile)))
    .sort((a, b) => Number(b[1]) - Number(a[1]))
    .slice(0, limit)
    .map(([metric, percentile]) => ({
      metric,
      percentile: round1(Number(percentile)),
      value: player.allMetrics?.[metric],
    }));
}

function normalizedTopMetrics(candidate) {
  const source = candidate.topMetrics || topMetricPercentiles(candidate, 8);
  return source
    .map((metric) => {
      if (metric.percentile !== undefined) return metric;
      return {
        metric: metric.metric,
        percentile: clamp(metric.candidatePercentile ?? Math.abs(metric.difference || 0)),
        difference: metric.difference,
      };
    })
    .slice(0, 8);
}

function renderDetailTab(candidate) {
  if (state.detailTab === "twin") {
    if (state.mode !== "twin") {
      els.detailTabContent.innerHTML = `<p>Select a DC United player on the pitch to activate player-twin comparison.</p>`;
      return;
    }
    const reference = selectedDcPlayer();
    if (candidate.isReference) {
      const metrics = topMetricPercentiles(candidate, 8);
      els.detailTabContent.innerHTML = `
        <p><b>${candidate.player}</b> is the selected DC United baseline for the twin search.</p>
        <table class="mini-table">
          <thead><tr><th>Metric</th><th>DC value</th><th>Percentile</th></tr></thead>
          <tbody>
            ${metrics
              .map((m) => `<tr><td>${humanMetric(m.metric)}</td><td>${formatValue(m.value)}</td><td>${m.percentile}</td></tr>`)
              .join("")}
          </tbody>
        </table>
      `;
      return;
    }
    const upgrades = candidate.twinUpgrades || [];
    const downgrades = candidate.twinDowngrades || [];
    els.detailTabContent.innerHTML = `
      <p><b>${candidate.player}</b> compared to <b>${reference?.player || "DC reference"}</b>.</p>
      <table class="mini-table">
        <thead><tr><th>Metric</th><th>DC</th><th>Twin</th><th>Diff</th></tr></thead>
        <tbody>
          ${[...upgrades.slice(0, 5), ...downgrades.slice(0, 3)]
            .map(
              (m) =>
                `<tr><td>${humanMetric(m.metric)}</td><td>${formatValue(m.referenceValue)}</td><td>${formatValue(m.candidateValue)}</td><td>${m.difference > 0 ? "+" : ""}${m.difference}</td></tr>`,
            )
            .join("")}
        </tbody>
      </table>
    `;
    return;
  }
  if (state.detailTab === "metrics") {
    const rows = state.data.dataColumns
      .map((column, index) => [column, candidate.rawProfile?.[index]])
      .slice(0, 157);
    els.detailTabContent.innerHTML = `
      <table class="mini-table">
        <thead><tr><th>Original field</th><th>Value</th></tr></thead>
        <tbody>${rows.map(([key, value]) => `<tr><td>${humanMetric(key)}</td><td>${formatValue(value)}</td></tr>`).join("")}</tbody>
      </table>
    `;
    return;
  }
  if (state.detailTab === "source") {
    els.detailTabContent.innerHTML = `
      <div class="metric-pill-list">
        <span>${candidate.sourceFile}</span>
        <span>${candidate.sourceSheet || "sheet unknown"}</span>
        <span>${candidate.leagueKey}</span>
        <span>${candidate.leagueLevel}</span>
        <span>${candidate.id}</span>
      </div>
    `;
    return;
  }
  const dyn = candidate.dynamic || calculateDynamicScores(candidate);
  if (candidate.isReference) {
    els.detailTabContent.innerHTML = `
      <p><b>${candidate.player}</b> is the current DC United comparison profile shown as the first row in candidate results.</p>
      <div class="metric-pill-list">
        <span>Market ${candidate.marketValue ? money.format(candidate.marketValue) : "unknown"}</span>
        <span>Contract ${formatContract(candidate.contractExpires)}</span>
        <span>${candidate.dataCompleteness || 0}% data completeness</span>
        <span>${candidate.riskNote}</span>
      </div>
    `;
    return;
  }
  els.detailTabContent.innerHTML = `
    <p><b>${candidate.player}</b> is currently ranked with an overall score of <b>${dyn.overall}</b>.</p>
    <div class="metric-pill-list">
      <span>Market ${candidate.marketValue ? money.format(candidate.marketValue) : "unknown"}</span>
      <span>Contract ${candidate.contractExpires || "unknown"}</span>
      <span>${candidate.dataCompleteness || 0}% data completeness</span>
      <span>${candidate.riskNote}</span>
    </div>
  `;
}

function drawRadar(candidate) {
  const canvas = els.metricRadar;
  const ctx = canvas.getContext("2d");
  const width = canvas.width;
  const height = canvas.height;
  ctx.clearRect(0, 0, width, height);
  const metrics = normalizedTopMetrics(candidate).slice(0, 6);
  if (!metrics.length) return;
  const cx = width / 2;
  const cy = height / 2 + 8;
  const radius = Math.min(width, height) * 0.34;

  ctx.strokeStyle = "#dce2ea";
  ctx.fillStyle = "#f7f9fb";
  for (let ring = 1; ring <= 4; ring += 1) {
    polygon(ctx, cx, cy, radius * (ring / 4), metrics.length);
    ctx.stroke();
  }

  ctx.beginPath();
  metrics.forEach((metric, index) => {
    const angle = -Math.PI / 2 + (index * 2 * Math.PI) / metrics.length;
    const r = radius * (metric.percentile / 100);
    const x = cx + Math.cos(angle) * r;
    const y = cy + Math.sin(angle) * r;
    if (index === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.closePath();
  ctx.fillStyle = "rgba(200, 16, 46, 0.18)";
  ctx.strokeStyle = "#c8102e";
  ctx.lineWidth = 3;
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = "#29313c";
  ctx.font = "12px Inter, sans-serif";
  metrics.forEach((metric, index) => {
    const angle = -Math.PI / 2 + (index * 2 * Math.PI) / metrics.length;
    const x = cx + Math.cos(angle) * (radius + 34);
    const y = cy + Math.sin(angle) * (radius + 22);
    ctx.textAlign = x < cx - 10 ? "right" : x > cx + 10 ? "left" : "center";
    ctx.fillText(shortMetric(metric.metric), x, y);
  });
}

function polygon(ctx, cx, cy, radius, sides) {
  ctx.beginPath();
  for (let i = 0; i < sides; i += 1) {
    const angle = -Math.PI / 2 + (i * 2 * Math.PI) / sides;
    const x = cx + Math.cos(angle) * radius;
    const y = cy + Math.sin(angle) * radius;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

function renderBrief() {
  const selected = currentSelectedEntity(filteredCandidates());
  if (!selected) return;
  const dyn = selected.dynamic || calculateDynamicScores(selected);
  const role = getRole();
  const reference = selectedDcPlayer();
  const metricText = normalizedTopMetrics(selected)
    .slice(0, 4)
    .map((metric) => `${humanMetric(metric.metric)} (${metric.percentile} percentile)`)
    .join(", ");
  const title =
    selected.isReference
      ? `${selected.player} as the DC United reference profile`
      : state.mode === "twin" && reference
      ? `${selected.player} as a twin profile for ${reference.player}`
      : `${selected.player} as ${role.label}`;
  els.briefOutput.innerHTML = `
    <div class="product-lockup report-lockup">
      ${LOGO_MARK_SM}
      <div><p class="eyebrow">Talent Hunter Report · Demo client: DC United</p><h3>${title}</h3></div>
    </div>
    <p><b>TD conclusion:</b> ${
      selected.isReference
        ? `${selected.player} is the current DC United baseline used to compare lower-league twins.`
        : `${selected.player} profiles as a data-relevant option because the metrics match the selected DC United reference/role.`
    }</p>
    <ul>
      ${
        selected.isReference
          ? `<li><b>Reference profile:</b> Main signals: ${metricText}.</li>
             <li><b>Data profile:</b> ${selected.rawProfile?.length || 0} / ${state.data.dataColumns.length} fields available, with ${selected.dataCompleteness || 0}% data completeness.</li>`
          : `<li><b>${state.mode === "twin" ? "Similarity Score" : "Role Fit Score"}:</b> ${dyn.roleFit}. Main signals: ${metricText}.</li>
             <li><b>Upgrade/Data Score:</b> ${dyn.upgrade}. ${state.mode === "twin" ? "This captures where the twin exceeds the DC reference." : "This captures full-profile data completeness."}</li>
             <li><b>Translation / Market Score:</b> ${dyn.translation}. League factor is ${dyn.leagueMultiplier}, with ${selected.riskNote}.</li>
             <li><b>Overall Talent Hunter Fit:</b> ${dyn.overall}, using the current dashboard weights.</li>`
      }
      <li><b>Market / contract:</b> ${selected.marketValue ? money.format(selected.marketValue) : "unknown market value"} · contract ${selected.contractExpires || "unknown"}.</li>
      <li><b>Next scout action:</b> verify video clips for half-space receiving, final-ball decisions and whether the data translates against MLS-level pressure.</li>
      <li><b>Source:</b> ${selected.sourceFile}</li>
    </ul>
  `;
}

function exportCsv() {
  const rows = filteredCandidates().slice(0, 250);
  const header = ["Player", "Team", "League", "Level", "Age", "Market Value", "Minutes", "Fit/Similarity", "Upgrade/Data", "Translation", "Overall", "Risk", "Source"];
  const lines = [header, ...rows.map((c) => [c.player, c.team, c.leagueKey, c.leagueLevel, c.age, c.marketValue, c.minutes, c.dynamic.roleFit, c.dynamic.upgrade, c.dynamic.translation, c.dynamic.overall, c.riskNote, c.sourceFile])];
  const csv = lines.map((line) => line.map((cell) => `"${String(cell ?? "").replaceAll('"', '""')}"`).join(",")).join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = `dc-united-${state.role}-candidates.csv`;
  link.click();
  URL.revokeObjectURL(link.href);
}

function minutesScore(minutes) {
  if (!minutes) return 35;
  if (minutes < 250) return 18;
  if (minutes < 450) return 38;
  if (minutes < 900) return 64;
  if (minutes < 1500) return 86;
  return 100;
}

function ageScore(age) {
  if (!age) return 62;
  if (age <= 20) return 82;
  if (age <= 24) return 100;
  if (age <= 27) return 88;
  if (age <= 30) return 68;
  if (age <= 33) return 48;
  return 30;
}

function marketScore(value) {
  if (!value || value <= 0) return 76;
  if (value <= 250000) return 100;
  if (value <= 750000) return 94;
  if (value <= 1500000) return 86;
  if (value <= 3000000) return 72;
  if (value <= 6000000) return 55;
  if (value <= 10000000) return 38;
  return 22;
}

function contractScore(value) {
  const year = Number(String(value || "").slice(0, 4));
  if (!year) return 64;
  if (year <= 2026) return 96;
  if (year === 2027) return 86;
  if (year === 2028) return 68;
  return 52;
}

function scoreClass(score) {
  if (score >= 78) return "score-high";
  if (score >= 64) return "score-mid";
  return "score-low";
}

function formatValue(value) {
  if (value === null || value === undefined || value === "") return "-";
  if (typeof value === "number") {
    if (Math.abs(value) >= 1000) return number.format(Math.round(value));
    return String(round2(value));
  }
  return String(value);
}

function formatContract(value) {
  if (!value) return "unknown";
  return String(value).slice(0, 10);
}

function humanMetric(metric) {
  return metric.replaceAll("_", " ").replace(/\bpct\b/g, "%").replace(/\bxa\b/gi, "xA").replace(/\bxg\b/gi, "xG");
}

function shortMetric(metric) {
  return humanMetric(metric)
    .replace(" per 90", "")
    .replace("accurate ", "acc. ")
    .slice(0, 18);
}

function clamp(value, low = 0, high = 100) {
  return Math.max(low, Math.min(high, value));
}

function round1(value) {
  return Math.round(value * 10) / 10;
}

function round2(value) {
  return Math.round(value * 100) / 100;
}

function escapeAttr(value) {
  return String(value).replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;");
}
