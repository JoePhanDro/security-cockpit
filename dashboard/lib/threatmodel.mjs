// Threat Models: Tabellen der TM-Notiz prüfen, CycloneDX-TM-BOM erzeugen, MITRE-Abdeckung gegen die KQL-Library.
import { createHash } from "node:crypto";
import { parseNote } from "./vault.mjs";
import { tablesBySection, findTable, col, listOf } from "./mdtable.mjs";

const TYPE_BY_PREFIX = { E: "external-entity", P: "process", D: "data-store", F: "data-flow", TB: "trust-boundary" };
// STRIDE je Elementtyp (Microsoft-Schema, siehe methodik/threat-modeling.md)
const STRIDE_ALLOWED = { "external-entity": "SR", process: "STRIDE", "data-store": "TRID", "data-flow": "TID" };
const STRIDE_NAMES = { S: "Spoofing", T: "Tampering", R: "Repudiation", I: "Information Disclosure", D: "Denial of Service", E: "Elevation of Privilege" };
const MITRE_RE = /^T\d{4}(\.\d{3})?$/;

const idOf = (s) => (String(s).match(/\b(TB|[EPDFTC])-\d+\b/) || [])[0] || null;
const idsIn = (s) => [...String(s).matchAll(/\b(TB|[EPDFTC])-\d+\b/g)].map((m) => m[0]);
const levelOf = (score) => (score == null ? null : score >= 20 ? "kritisch" : score >= 10 ? "hoch" : score >= 5 ? "mittel" : "niedrig");

function strideLetters(v) {
  const s = String(v).trim();
  const letters = new Set();
  for (const [k, name] of Object.entries(STRIDE_NAMES)) if (new RegExp(`\\b${name}\\b`, "i").test(s)) letters.add(k);
  for (const tok of s.split(/[\s,/;]+/)) if (/^[STRIDE]$/i.test(tok)) letters.add(tok.toUpperCase());
  if (!letters.size && /^[STRIDE]+$/i.test(s)) for (const ch of s.toUpperCase()) letters.add(ch);
  return [...letters];
}

/** TM-Notiz → strukturiertes Modell. */
export function parseThreatModel(text) {
  const { fm, body } = parseNote(text);
  const tables = tablesBySection(body);
  const el = findTable(tables, /^elemente/i), fl = findTable(tables, /^datenfl/i), th = findTable(tables, /^threats?/i), ct = findTable(tables, /^controls?/i);
  const elements = (el?.rows || []).map((r) => {
    const id = idOf(col(r, "id"));
    const prefix = id?.split("-")[0];
    return { id, raw: col(r, "id"), declaredType: col(r, "typ", "type"), type: TYPE_BY_PREFIX[prefix] || null, name: col(r, "name"), description: col(r, "beschreibung", "description"), zone: idOf(col(r, "trust zone", "zone", "trust boundary")) };
  });
  const flows = (fl?.rows || []).map((r) => {
    const route = col(r, "von → nach", "von -> nach", "von→nach", "von", "quelle → ziel");
    const ids = idsIn(route);
    return { id: idOf(col(r, "id")), raw: col(r, "id"), source: ids[0] || null, target: ids[1] || null, route, protocol: col(r, "protokoll", "protocol"), authn: col(r, "authn", "authentisierung"), encryption: col(r, "verschlüsselung", "encryption"), data: col(r, "daten", "data"), crosses: idsIn(col(r, "kreuzt tb", "kreuzt", "trust boundary")) };
  });
  const threats = (th?.rows || []).map((r) => {
    const l = Number.parseInt(col(r, "l", "likelihood"), 10), k = Number.parseInt(col(r, "k", "konsequenz", "i", "impact"), 10);
    return { id: idOf(col(r, "id")), raw: col(r, "id"), stride: strideLetters(col(r, "stride", "kategorie")), strideRaw: col(r, "stride", "kategorie"), elements: idsIn(col(r, "elemente", "element")), scenario: col(r, "szenario", "beschreibung"), mitre: listOf(col(r, "mitre")).map((m) => m.toUpperCase()), likelihood: Number.isNaN(l) ? null : l, consequence: Number.isNaN(k) ? null : k, levelRaw: col(r, "niveau", "level"), controls: idsIn(col(r, "controls", "control")) };
  });
  const controls = (ct?.rows || []).map((r) => ({ id: idOf(col(r, "id")), raw: col(r, "id"), name: col(r, "control", "name"), status: col(r, "status"), addresses: idsIn(col(r, "adressiert", "addresses", "threats")), owner: col(r, "owner"), due: col(r, "frist", "due") }));
  return { fm, system: fm.system || fm.title || "", elements, flows, threats, controls, found: { elements: !!el, flows: !!fl, threats: !!th, controls: !!ct } };
}

/** Prüfungen: Struktur, Referenzen, STRIDE-Zuordnung, Bewertung, Abdeckung von Trust-Boundary-Flüssen. */
export function checkThreatModel(m) {
  const issues = [];
  const add = (level, where, msg) => issues.push({ level, where, msg });
  for (const [k, ok] of Object.entries(m.found)) if (!ok) add("error", k, `Tabelle „${{ elements: "Elemente", flows: "Datenflüsse", threats: "Threats", controls: "Controls" }[k]}“ fehlt`);
  if (!m.system) add("error", "frontmatter", "system fehlt");

  const all = new Map();
  const reg = (obj, expectPrefix) => {
    if (!obj.id) { add("error", obj.raw || "?", `ungültige ID „${obj.raw}“ (erwartet ${expectPrefix.join("/")}-n)`); return; }
    if (!expectPrefix.includes(obj.id.split("-")[0])) add("error", obj.id, `ID-Präfix passt nicht (erwartet ${expectPrefix.join("/")})`);
    if (all.has(obj.id)) add("error", obj.id, "ID doppelt");
    all.set(obj.id, obj);
  };
  m.elements.forEach((e) => reg(e, ["E", "P", "D", "TB"]));
  m.flows.forEach((f) => reg(f, ["F"]));
  m.threats.forEach((t) => reg(t, ["T"]));
  m.controls.forEach((c) => reg(c, ["C"]));
  const exists = (id) => all.has(id);
  const boundaries = new Set(m.elements.filter((e) => e.type === "trust-boundary").map((e) => e.id));

  for (const e of m.elements) if (e.zone && !boundaries.has(e.zone)) add("error", e.id, `Trust Zone ${e.zone} ist nicht als TB-Element definiert`);
  for (const f of m.flows) {
    if (!f.source || !f.target) add("error", f.id || f.raw, `Von → Nach nicht lesbar („${f.route}“)`);
    for (const x of [f.source, f.target]) if (x && !exists(x)) add("error", f.id, `${x} existiert nicht`);
    for (const x of [f.source, f.target]) if (x && all.get(x)?.type === "data-flow") add("error", f.id, `${x} ist selbst ein Fluss`);
    for (const b of f.crosses) if (!boundaries.has(b)) add("error", f.id, `kreuzt ${b}, das nicht definiert ist`);
    if (f.crosses.length && !/tls|ipsec|vpn|mtls|https|ssh|verschl|encrypt/i.test(f.encryption)) add("warn", f.id, "Fluss über Trust Boundary ohne erkennbare Verschlüsselung");
    if (f.crosses.length && !String(f.authn).trim()) add("warn", f.id, "Fluss über Trust Boundary ohne Angabe zur Authentisierung");
  }
  for (const t of m.threats) {
    if (!t.stride.length) add("error", t.id, `STRIDE-Kategorie „${t.strideRaw}“ nicht erkannt`);
    if (!t.elements.length) add("error", t.id, "keinem Element/Fluss zugeordnet");
    for (const x of t.elements) {
      if (!exists(x)) { add("error", t.id, `${x} existiert nicht`); continue; }
      const allowed = STRIDE_ALLOWED[all.get(x).type];
      if (allowed) for (const s of t.stride) if (!allowed.includes(s)) add("warn", t.id, `${STRIDE_NAMES[s]} ist für ${x} (${all.get(x).type}) untypisch`);
    }
    for (const mt of t.mitre) if (!MITRE_RE.test(mt)) add("error", t.id, `MITRE „${mt}“ hat falsches Format`);
    for (const [k, v] of [["L", t.likelihood], ["K", t.consequence]]) if (v == null || v < 1 || v > 5) add("error", t.id, `${k} muss 1–5 sein`);
    const score = t.likelihood && t.consequence ? t.likelihood * t.consequence : null;
    if (score && t.levelRaw && !new RegExp(levelOf(score), "i").test(t.levelRaw) && !t.levelRaw.includes(String(score))) add("warn", t.id, `Niveau „${t.levelRaw}“ passt nicht zu ${t.likelihood}×${t.consequence}=${score} (${levelOf(score)})`);
    for (const c of t.controls) if (!exists(c)) add("error", t.id, `Control ${c} existiert nicht`);
  }
  for (const c of m.controls) for (const t of c.addresses) if (!exists(t)) add("error", c.id, `adressiert ${t}, das nicht existiert`);
  // Flüsse über Trust Boundaries ohne Threat
  const threatened = new Set(m.threats.flatMap((t) => t.elements));
  for (const f of m.flows) if (f.crosses.length && !threatened.has(f.id)) add("warn", f.id, "Fluss über Trust Boundary ohne zugeordnete Threat");

  const controlled = (t) => t.controls.length || m.controls.some((c) => c.addresses.includes(t.id));
  const riskCandidates = m.threats.filter((t) => t.likelihood && t.consequence && t.likelihood * t.consequence >= 10 && !controlled(t))
    .map((t) => ({ id: t.id, score: t.likelihood * t.consequence, level: levelOf(t.likelihood * t.consequence), scenario: t.scenario }));
  return {
    errors: issues.filter((i) => i.level === "error").length, warnings: issues.filter((i) => i.level === "warn").length, issues,
    stats: { elements: m.elements.length, flows: m.flows.length, threats: m.threats.length, controls: m.controls.length, boundaryFlows: m.flows.filter((f) => f.crosses.length).length },
    riskCandidates,
  };
}

/** CycloneDX-2.0-TM-BOM (best effort, solange keine Precogly-Referenz vorliegt). Referenzen werden geprüft. */
export function toTmBom(m, { now = new Date() } = {}) {
  const ns = String(m.system || "tm").toLowerCase().replace(/[^a-z0-9]+/g, "-");
  const ref = (id) => `${ns}:${id}`;
  const serial = createHash("sha256").update(`${ns}:${now.toISOString()}`).digest("hex");
  const bom = {
    specFormat: "CycloneDX",
    specVersion: "2.0",
    serialNumber: `urn:uuid:${serial.slice(0, 8)}-${serial.slice(8, 12)}-4${serial.slice(13, 16)}-a${serial.slice(17, 20)}-${serial.slice(20, 32)}`,
    version: 1,
    metadata: { timestamp: now.toISOString(), component: { "bom-ref": ref("system"), type: "application", name: m.system }, tools: [{ name: "security-cockpit tm-export" }], properties: [{ name: "cockpit:status", value: String(m.fm.status || "draft") }, { name: "cockpit:tmbom_status", value: "best-effort" }] },
    blueprints: [{
      "bom-ref": ref("blueprint"),
      name: `DFD ${m.system}`,
      trustBoundaries: m.elements.filter((e) => e.type === "trust-boundary").map((e) => ({ "bom-ref": ref(e.id), name: e.name, description: e.description })),
      components: m.elements.filter((e) => e.type && e.type !== "trust-boundary").map((e) => ({ "bom-ref": ref(e.id), type: e.type, name: e.name, description: e.description, ...(e.zone ? { trustZone: ref(e.zone) } : {}) })),
      dataFlows: m.flows.map((f) => ({ "bom-ref": ref(f.id), name: f.id, source: ref(f.source), destination: ref(f.target), protocol: f.protocol, authentication: f.authn, encryption: f.encryption, data: f.data, crosses: f.crosses.map(ref) })),
    }],
    threats: m.threats.map((t) => ({
      "bom-ref": ref(t.id), name: t.id, description: t.scenario,
      categories: t.stride.map((s) => ({ taxonomy: "STRIDE", value: STRIDE_NAMES[s] })),
      ...(t.mitre.length ? { references: t.mitre.map((x) => ({ taxonomy: "MITRE ATT&CK", id: x })) } : {}),
      affects: t.elements.map(ref),
      rating: { likelihood: t.likelihood, impact: t.consequence, score: t.likelihood && t.consequence ? t.likelihood * t.consequence : null, level: levelOf(t.likelihood * t.consequence) },
      controls: [...new Set([...t.controls, ...m.controls.filter((c) => c.addresses.includes(t.id)).map((c) => c.id)])].map(ref),
    })),
    controls: m.controls.map((c) => ({ "bom-ref": ref(c.id), name: c.name, status: c.status, mitigates: c.addresses.map(ref), ...(c.owner ? { properties: [{ name: "cockpit:owner", value: c.owner }, ...(c.due ? [{ name: "cockpit:due", value: c.due }] : [])] } : {}) })),
  };
  return { bom, problems: validateTmBom(bom) };
}

/** Eindeutige bom-refs, alle Referenzen auflösbar, Pflichtfelder der Precogly-Prüfung. */
export function validateTmBom(bom) {
  const problems = [];
  if (bom?.specFormat !== "CycloneDX") problems.push("specFormat muss CycloneDX sein");
  if (!String(bom?.specVersion || "").startsWith("2.")) problems.push("specVersion muss mit 2. beginnen");
  const refs = new Map();
  const walk = (o, p) => {
    if (Array.isArray(o)) return o.forEach((x, i) => walk(x, `${p}[${i}]`));
    if (o && typeof o === "object") {
      if (o["bom-ref"]) { if (refs.has(o["bom-ref"])) problems.push(`bom-ref doppelt: ${o["bom-ref"]}`); refs.set(o["bom-ref"], p); }
      for (const [k, v] of Object.entries(o)) walk(v, `${p}.${k}`);
    }
  };
  walk(bom, "$");
  const check = (v, where) => { if (v && !refs.has(v)) problems.push(`${where}: Referenz ${v} nicht auflösbar`); };
  for (const bp of bom.blueprints || []) {
    for (const c of bp.components || []) check(c.trustZone, c["bom-ref"]);
    for (const f of bp.dataFlows || []) { check(f.source, f["bom-ref"]); check(f.destination, f["bom-ref"]); (f.crosses || []).forEach((x) => check(x, f["bom-ref"])); }
  }
  for (const t of bom.threats || []) { (t.affects || []).forEach((x) => check(x, t["bom-ref"])); (t.controls || []).forEach((x) => check(x, t["bom-ref"])); }
  for (const c of bom.controls || []) (c.mitigates || []).forEach((x) => check(x, c["bom-ref"]));
  return problems;
}

/**
 * MITRE-Abdeckung: Techniken aus Threat Models gegen KQL-Notizen (mitre-Feld).
 * Eine Detection für die Haupttechnik (T1078) zählt als teilweise Abdeckung der Untertechnik (T1078.004).
 */
export function mitreCoverage(models, kqlNotes) {
  const kqlBy = new Map();
  for (const k of kqlNotes) for (const t of [].concat(k.fm.mitre || []).map((x) => String(x).toUpperCase())) (kqlBy.get(t) || kqlBy.set(t, []).get(t)).push({ path: k.path, title: k.title, status: k.fm.status || "draft" });
  const tech = new Map();
  for (const m of models) for (const t of m.threats) for (const x of t.mitre) {
    if (!MITRE_RE.test(x)) continue;
    const e = tech.get(x) || tech.set(x, { technique: x, threats: [] }).get(x);
    e.threats.push({ model: m.path, system: m.system, threat: t.id, score: t.likelihood && t.consequence ? t.likelihood * t.consequence : null });
  }
  const rank = { production: 3, tested: 2, draft: 1 };
  const rows = [...tech.values()].map((e) => {
    const exact = kqlBy.get(e.technique) || [];
    const parent = e.technique.includes(".") ? kqlBy.get(e.technique.split(".")[0]) || [] : [];
    const best = [...exact, ...parent].reduce((a, q) => Math.max(a, rank[q.status] || 1), 0);
    const coverage = exact.length ? (best >= 2 ? "abgedeckt" : "entwurf") : parent.length ? "teilweise" : "lücke";
    return { ...e, queries: exact, parentQueries: parent, coverage, maxScore: Math.max(0, ...e.threats.map((t) => t.score || 0)) };
  }).sort((a, b) => ({ lücke: 0, teilweise: 1, entwurf: 2, abgedeckt: 3 }[a.coverage] - { lücke: 0, teilweise: 1, entwurf: 2, abgedeckt: 3 }[b.coverage]) || b.maxScore - a.maxScore);
  const count = (c) => rows.filter((r) => r.coverage === c).length;
  return { techniques: rows.length, gaps: count("lücke"), partial: count("teilweise"), draft: count("entwurf"), covered: count("abgedeckt"), rows };
}
