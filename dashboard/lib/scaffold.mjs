// Notiz-Gerüste per Code: Vorlage + ID + Dateiname + Frontmatter. Das LLM füllt danach nur den Inhalt.
import fs from "node:fs";
import path from "node:path";
import YAML from "yaml";
import { ID_RULES, nextId } from "./ids.mjs";

const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

export const slugify = (s) => String(s || "").toLowerCase()
  .replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss")
  .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 50);

export const NOTE_TYPES = {
  incident: { template: "incident.md", folder: "55-Incidents", idRule: "incident-new", file: (id, slug) => `${id}-${slug}.md` },
  risk: { template: "risk.md", folder: "60-Risks", idRule: "risk-new", file: (id, slug) => `${id}-${slug}.md` },
  exception: { template: "exception.md", folder: "57-Ausnahmen", idRule: "exception-new", file: (id, slug) => `${id}-${slug}.md` },
  adr: { template: "adr.md", folder: "30-ADRs", idRule: "adr", file: (id, slug) => `${id}-${slug}.md` },
  system: { template: "system.md", folder: "15-Systeme", file: (id, slug) => `${slug}.md` },
  kql: { template: "kql.md", folder: "70-KQL", file: (id, slug) => `kql-${slug}.md` },
  threatmodel: { template: "threatmodel.md", folder: "65-ThreatModels", titleField: "system", file: (id, slug) => `TM-${slug}.md` },
  review: { template: "review.md", folder: "40-Reviews", file: (id, slug) => `review-${slug}-${today()}.md` },
  change: { template: "change.md", folder: "50-Changes", file: (id, slug) => `change-${slug}-${today()}.md` },
  requirements: { template: "requirements.md", folder: "20-Projekte", titleField: "project", file: (id, slug) => `${slug}/anforderungen.md` },
};

function yamlValue(v) {
  if (v == null) return "";
  if (Array.isArray(v) || typeof v === "object") return JSON.stringify(v);
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  const s = String(v);
  return /^[\w.\-/ äöüÄÖÜß()]+$/.test(s) && !/^(true|false|null|yes|no|\d+)$/i.test(s) ? s : JSON.stringify(s);
}

/** Frontmatter-Feld setzen (Zeile ersetzen, Kommentar fällt weg) oder vor dem Abschluss einfügen. */
export function setField(text, key, value) {
  const end = text.indexOf("\n---", 3);
  if (!text.startsWith("---") || end === -1) throw new Error("Vorlage ohne Frontmatter");
  let fm = text.slice(0, end);
  const line = `${key}: ${yamlValue(value)}`;
  const re = new RegExp(`^${key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}:.*$`, "m");
  fm = re.test(fm) ? fm.replace(re, () => line) : `${fm}\n${line}`;
  return fm + text.slice(end);
}

/** Wert aus der CLI: YAML-Syntax erlaubt ([a, b], 3, true, "text"). */
export function parseSetValue(raw) {
  try { return YAML.parse(raw); } catch { return raw; }
}

export function scaffold(cockpitDir, type, { title, id = null, set = {}, name = null } = {}) {
  const t = NOTE_TYPES[type];
  if (!t) throw new Error(`Unbekannter Typ: ${type} (möglich: ${Object.keys(NOTE_TYPES).join(", ")})`);
  if (!title || !String(title).trim()) throw new Error("--title fehlt");
  let noteId = null;
  if (t.idRule) {
    const rule = ID_RULES[t.idRule]();
    if (id) {
      if (!new RegExp(`^${rule.prefix.replace(/[-]/g, "\\-")}\\d{${rule.width},}$`).test(id)) throw new Error(`ID ${id} passt nicht zu ${rule.prefix}${"N".repeat(rule.width)}`);
      noteId = id;
    } else noteId = nextId(cockpitDir, rule);
  }
  const slug = slugify(name || title) || "notiz";
  const rel = `${t.folder}/${t.file(noteId, slug)}`;
  const full = path.resolve(cockpitDir, rel);
  if (!full.startsWith(path.resolve(cockpitDir) + path.sep)) throw new Error("Pfad außerhalb des Cockpit-Ordners");
  if (fs.existsSync(full)) throw Object.assign(new Error(`Existiert bereits: ${rel}`), { exists: rel });

  const tplPath = path.join(cockpitDir, "_Templates", t.template);
  if (!fs.existsSync(tplPath)) throw new Error(`Vorlage fehlt: _Templates/${t.template}`);
  let text = fs.readFileSync(tplPath, "utf8")
    .replace(/\{\{date:YYYY-MM-DD\}\}/g, today())
    .replace(/\{\{date:[^}]*\}\}/g, today())
    .replace(/\{\{(title|system|project)\}\}/g, String(title));
  if (noteId) text = setField(text, "id", noteId);
  text = setField(text, t.titleField || "title", String(title));
  if (/^created:/m.test(text)) text = setField(text, "created", today());
  for (const [k, v] of Object.entries(set)) {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(k)) throw new Error(`Ungültiger Feldname: ${k}`);
    text = setField(text, k, v);
  }
  // Ergebnis muss gültiges YAML-Frontmatter sein
  const end = text.indexOf("\n---", 3);
  YAML.parse(text.slice(3, end));
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, text, { flag: "wx" });
  return { path: rel, vaultPath: `vault/${path.basename(cockpitDir)}/${rel}`, id: noteId };
}
