const T = {
  de: {
    title: "Spielerreport",
    role: "Rolle",
    scores: "Scores",
    risks: "Risiken",
    alts: "Alternativen",
    decision: "Entscheidung",
    disclaimer:
      "Datenbasierter Trigger — Video- und Live-Scouting, Medizin und Vertrag verpflichtend.",
  },
  nl: {
    title: "Spelersrapport",
    role: "Rol",
    scores: "Scores",
    risks: "Risico's",
    alts: "Alternatieven",
    decision: "Beslissing",
    disclaimer: "Data-trigger — video en live scouting verplicht.",
  },
  en: {
    title: "Player Report",
    role: "Role",
    scores: "Scores",
    risks: "Risks",
    alts: "Alternatives",
    decision: "Decision",
    disclaimer: "Data trigger — video and live scouting required.",
  },
};

export function renderPlayerReportHtml(player, opts = {}) {
  const lang = opts.lang || "de";
  const t = T[lang] || T.de;
  const roleLabel = opts.roleLabel || player.activeRoleKey || "—";
  const alts = opts.alternatives || [];
  const decision = opts.decision || {};
  const validation = opts.validation || {};
  const altLi = alts
    .map(
      (a) =>
        `<li>${a.player} (${a.team}, ${a.league}) — Overall ${a.overallFitScore ?? "—"}</li>`
    )
    .join("");
  return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><title>${t.title} — ${player.player}</title>
<style>body{font-family:Inter,sans-serif;padding:32px;color:#111}h1{color:#c8102e}table{border-collapse:collapse;width:100%}td,th{border:1px solid #ddd;padding:8px}</style></head><body>
<h1>${t.title}: ${player.player}</h1>
<p><b>${player.team}</b> · ${player.league} · ${player.position || ""}</p>
<p><i>${t.disclaimer}</i></p>
<h2>${t.role}</h2><p>${roleLabel}</p>
<h2>${t.scores}</h2>
<table><tr><th>Role Fit</th><th>League</th><th>JTA</th><th>Feasibility</th><th>Overall</th></tr>
<tr><td>${player.roleFitScore ?? "—"}</td><td>${player.leagueAdjustedScore ?? "—"}</td>
<td>${player.jtaClubFitScore ?? "—"}</td><td>${player.feasibilityScore ?? "—"} (${player.feasibilityBand ?? "—"})</td>
<td>${player.overallFitScore ?? "—"}</td></tr></table>
<h2>${t.risks}</h2><p>${(player.riskMetrics || []).join(", ") || "—"}</p>
<h2>${t.alts}</h2><ul>${altLi || "<li>—</li>"}</ul>
<h2>Validation</h2><pre>${JSON.stringify(validation, null, 2)}</pre>
<h2>${t.decision}</h2><pre>${JSON.stringify(decision, null, 2)}</pre>
</body></html>`;
}

export function downloadReport(html, filename) {
  const blob = new Blob([html], { type: "text/html;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
