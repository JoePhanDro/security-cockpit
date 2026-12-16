// Fortlaufende IDs werden vom Code vergeben, nicht vom LLM (keine Doppelvergabe).
import fs from "node:fs";
import path from "node:path";

const year = () => new Date().getFullYear();

export const ID_RULES = {
  "risk-new": () => ({ folder: "60-Risks", prefix: `R-${year()}-`, width: 3 }),
  "incident-new": () => ({ folder: "55-Incidents", prefix: `INC-${year()}-`, width: 3 }),
  adr: () => ({ folder: "30-ADRs", prefix: "ADR-", width: 4 }),
  assessment: () => ({ folder: "62-Assessments", prefix: `RA-${year()}-`, width: 3 }),
  "exception-new": () => ({ folder: "57-Ausnahmen", prefix: `EX-${year()}-`, width: 3 }),
};

function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Höchste vorhandene Nummer aus Datei-/Ordnernamen und `id:`-Zeilen im Zielordner + 1. */
export function nextId(cockpitDir, rule, reserved = new Set()) {
  const dir = path.join(cockpitDir, rule.folder);
  const re = new RegExp(`${escapeRe(rule.prefix)}(\\d{${rule.width},})`, "g");
  let max = 0;
  const scan = (text) => { for (const m of text.matchAll(re)) max = Math.max(max, Number(m[1])); };
  let entries = [];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { /* Ordner fehlt */ }
  for (const e of entries) {
    scan(e.name);
    if (e.isFile() && e.name.endsWith(".md")) {
      try { scan(fs.readFileSync(path.join(dir, e.name), "utf8").slice(0, 2000)); } catch { /* ignorieren */ }
    }
  }
  for (const r of reserved) scan(r);
  return `${rule.prefix}${String(max + 1).padStart(rule.width, "0")}`;
}
