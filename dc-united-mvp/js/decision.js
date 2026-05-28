export const DECISION_ROLES = [
  { key: "sportDirector", label: "Sportdirektor" },
  { key: "technicalManager", label: "Technischer Manager" },
  { key: "chiefScout", label: "Chefscout" },
];

export const DECISION_OPTIONS = [
  { value: "go", label: "Go" },
  { value: "monitor", label: "Monitor" },
  { value: "no_go", label: "No Go" },
];

export function decisionKey(playerId) {
  return `codex-decision:${playerId}`;
}

export function loadDecision(playerId) {
  try {
    return JSON.parse(localStorage.getItem(decisionKey(playerId)) || "{}");
  } catch {
    return {};
  }
}

export function saveDecision(playerId, payload) {
  localStorage.setItem(decisionKey(playerId), JSON.stringify(payload));
}

export function aggregateDecisionStatus(payload) {
  const votes = DECISION_ROLES.map((r) => payload[r.key]?.vote).filter(Boolean);
  if (!votes.length) return "pending";
  if (votes.some((v) => v === "no_go")) return "no_go";
  if (votes.every((v) => v === "go")) return "go";
  if (votes.some((v) => v === "go")) return "go";
  return "monitor";
}

export function decisionLabel(status) {
  const map = {
    pending: "Offen",
    go: "Go",
    monitor: "Monitor",
    no_go: "No Go",
  };
  return map[status] || status;
}

export function exportDecisionsAudit(shortlistIds) {
  const rows = shortlistIds.map((id) => ({
    playerId: id,
    decision: loadDecision(id),
  }));
  return JSON.stringify(rows, null, 2);
}
