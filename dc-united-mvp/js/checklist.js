export const VALIDATION_LEVELS = [
  { key: "technique", label: "Technik" },
  { key: "physical", label: "Physis" },
  { key: "tactical", label: "Taktik" },
  { key: "mentality", label: "Mentalität" },
  { key: "levelGap", label: "Niveauunterschied" },
];

export const LEVEL_STATUS = ["confirmed", "doubt", "rejected"];

export function checklistKey(playerId) {
  return `codex-validation:${playerId}`;
}

export function loadValidation(playerId) {
  try {
    return JSON.parse(localStorage.getItem(checklistKey(playerId)) || "{}");
  } catch {
    return {};
  }
}

export function saveValidation(playerId, payload) {
  localStorage.setItem(checklistKey(playerId), JSON.stringify(payload));
}

export function aggregateLiveValidation(payload) {
  const statuses = VALIDATION_LEVELS.map((l) => payload[l.key]).filter(Boolean);
  if (!statuses.length) return "pending";
  if (statuses.some((s) => s === "rejected")) return "rejected";
  if (statuses.some((s) => s === "doubt")) return "doubt";
  if (statuses.every((s) => s === "confirmed")) return "confirmed";
  return "doubt";
}

export function validationLabel(status) {
  const map = {
    pending: "Offen",
    confirmed: "Bestätigt",
    doubt: "Zweifel",
    rejected: "Abgelehnt",
  };
  return map[status] || status;
}
