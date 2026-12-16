// IOC-Sicht auf Incident-Notizen: Extraktion aus Text + Frontmatter, Übernahme, KQL-Vorschläge.
import fs from "node:fs";
import { parseNote } from "./vault.mjs";
import { extractIocs, parseFrontmatterIocs, toFrontmatter, suggestKql } from "./ioc.mjs";
import { extractQuery, parseParams } from "./kql.mjs";
import { setField } from "./scaffold.mjs";

export function incidentIocs(vault, rel, { includePrivate = false } = {}) {
  if (!/^55-Incidents\/[^/]+\.md$/.test(rel)) throw Object.assign(new Error("Nur Incident-Notizen aus 55-Incidents/"), { status: 400 });
  const text = vault.read(rel);
  const { fm, body } = parseNote(text);
  const known = parseFrontmatterIocs(fm.iocs);
  const knownKeys = new Set(known.map((i) => `${i.type}:${i.value}`));
  const found = extractIocs(body, { includePrivate }).map((i) => ({ ...i, inFrontmatter: knownKeys.has(`${i.type}:${i.value}`) }));
  const merged = [...known.map((i) => ({ ...i, inFrontmatter: true })), ...found.filter((i) => !i.inFrontmatter)];
  const kqlNotes = vault.scan().filter((n) => n.type === "kql").map((n) => {
    const q = extractQuery(vault.read(n.path));
    return { path: n.path, title: n.title, fm: n.fm, params: parseParams(q) };
  });
  return { path: rel, id: fm.id || null, iocs: merged, suggestions: suggestKql(merged.filter((i) => i.type !== "mitre"), kqlNotes) };
}

/** Ausgewählte IOCs (typ:wert) ins Frontmatter übernehmen – bestehende bleiben, Duplikate entfallen. */
export function writeIocs(vault, rel, values) {
  if (!/^55-Incidents\/[^/]+\.md$/.test(rel)) throw Object.assign(new Error("Nur Incident-Notizen aus 55-Incidents/"), { status: 400 });
  const full = vault.resolve(rel);
  const text = fs.readFileSync(full, "utf8");
  const { fm } = parseNote(text);
  const add = parseFrontmatterIocs([].concat(values || []).map(String));
  const current = toFrontmatter(parseFrontmatterIocs(fm.iocs));
  const next = [...new Set([...current, ...toFrontmatter(add)])];
  fs.writeFileSync(full, setField(text, "iocs", next));
  vault.cache = null;
  return { path: rel, iocs: next, added: next.length - current.length };
}
