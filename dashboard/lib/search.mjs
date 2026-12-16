// Lokaler Volltextindex über den ganzen Vault (BM25, abschnittsweise), inkrementell nach mtime.
// Reines JavaScript ohne Abhängigkeiten: node:sqlite/FTS5 gibt es erst ab Node 22, das Cockpit soll ab Node 18 laufen.
import fs from "node:fs";
import path from "node:path";
import { parseNote } from "./vault.mjs";
import { dataDir } from "./usage.mjs";

const VERSION = 2;
const SKIP = new Set([".obsidian", ".git", ".trash", "_Logs", "_extract", "input", "node_modules", "_Templates"]);
const MAX_SECTION = 8000;
const K1 = 1.2;
const B = 0.75;
const REFRESH_MS = 60_000;

const STOP = new Set(("der die das den dem des ein eine einer eines einem einen und oder aber nicht kein keine ist sind war waren wird werden "
  + "wurde wurden hat haben hatte sein mit von vom zu zum zur im in an am auf aus bei fur uber unter nach vor bis als wie wo was wer "
  + "welche welcher welches es er sie wir ihr ich du man sich auch noch nur schon so dass da dann wenn ob um durch gegen ohne "
  + "the a an and or of to in on for is are be with by this that it as at from not").split(" "));

export const fold = (s) => String(s || "").toLowerCase().replace(/ß/g, "ss").normalize("NFD").replace(/[̀-ͯ]/g, "");

function stem(t) {
  if (/\d/.test(t) || t.length < 6) return t;
  for (const suf of ["ungen", "ung", "en", "er", "es", "e", "n", "s"]) {
    if (t.endsWith(suf) && t.length - suf.length >= 4) return t.slice(0, -suf.length);
  }
  return t;
}

/** Tokens: Wörter gestemmt; IDs wie R-2026-001 oder SigninLogs.UserPrincipalName zusätzlich als Ganzes. */
export function tokenize(text) {
  const out = [];
  for (const m of fold(text).matchAll(/[a-z0-9]+(?:[-_.][a-z0-9]+)*/g)) {
    const w = m[0];
    if (/[-_.]/.test(w)) {
      out.push(w);
      for (const p of w.split(/[-_.]/)) if (p.length >= 2 && !STOP.has(p)) out.push(stem(p));
    } else if (w.length >= 2 && !STOP.has(w)) out.push(stem(w));
  }
  return out;
}

const tf = (tokens, weight, into = {}) => { for (const t of tokens) into[t] = (into[t] || 0) + weight; return into; };

/** Notiz in Abschnitte (Überschriften bis Ebene 3) zerlegen. */
export function sections(text) {
  const { fm, body } = parseNote(text);
  const out = [];
  let cur = { heading: "", lines: [] };
  for (const line of body.split(/\r?\n/)) {
    const m = line.match(/^(#{1,3})\s+(.+?)\s*#*\s*$/);
    if (m) { if (cur.lines.join("").trim() || cur.heading) out.push(cur); cur = { heading: m[2], lines: [] }; }
    else cur.lines.push(line);
  }
  if (cur.lines.join("").trim() || cur.heading) out.push(cur);
  return { fm, sections: out.map((s) => ({ heading: s.heading, text: s.lines.join("\n").trim().slice(0, MAX_SECTION) })) };
}

function walk(root, dir, out) {
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of entries) {
    if (e.name.startsWith(".") || SKIP.has(e.name) || e.name.startsWith(".git-alt-")) continue;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) walk(root, full, out);
    else if (e.isFile() && e.name.endsWith(".md")) out.push(path.relative(root, full).split(path.sep).join("/"));
  }
}

export class VaultSearch {
  constructor(config, { file = path.join(dataDir(), "search-index.json") } = {}) {
    this.config = config;
    this.root = config.vaultRoot;
    this.file = file;
    this.index = null;
    this.checkedAt = 0;
    this.stats = null;
  }

  #load() {
    if (this.index) return;
    try {
      const j = JSON.parse(fs.readFileSync(this.file, "utf8"));
      if (j.version === VERSION && j.root === this.root) this.index = j;
    } catch { /* neu aufbauen */ }
    this.index ??= { version: VERSION, root: this.root, files: {} };
  }

  /** Geänderte/neue/gelöschte Dateien nachziehen. Gibt die Zahl der Änderungen zurück. */
  refresh(force = false) {
    this.#load();
    if (!force && Date.now() - this.checkedAt < REFRESH_MS) return 0;
    this.checkedAt = Date.now();
    const files = [];
    walk(this.root, this.root, files);
    const seen = new Set(files);
    let changed = 0;
    for (const rel of Object.keys(this.index.files)) if (!seen.has(rel)) { delete this.index.files[rel]; changed++; }
    for (const rel of files) {
      let st;
      try { st = fs.statSync(path.join(this.root, rel)); } catch { continue; }
      const old = this.index.files[rel];
      if (old && old.mtime === st.mtimeMs && old.size === st.size) continue;
      let text;
      try { text = fs.readFileSync(path.join(this.root, rel), "utf8"); } catch { continue; }
      const { fm, sections: secs } = sections(text);
      const title = String(fm.title || path.basename(rel, ".md"));
      const head = tokenize(`${title} ${[].concat(fm.tags || []).join(" ")} ${fm.id || ""} ${[].concat(fm.aliases || []).join(" ")}`);
      this.index.files[rel] = {
        mtime: st.mtimeMs, size: st.size, title, type: fm.type ? String(fm.type) : null,
        sections: (secs.length ? secs : [{ heading: "", text: "" }]).map((s, i) => {
          const terms = tf(tokenize(s.text), 1, tf(tokenize(s.heading), 2, i === 0 ? tf(head, 3) : tf(tokenize(title), 1)));
          return { heading: s.heading, text: s.text, terms, len: Object.values(terms).reduce((a, b) => a + b, 0) };
        }),
      };
      changed++;
    }
    if (changed || !fs.existsSync(this.file)) {
      this.stats = null;
      try { fs.mkdirSync(path.dirname(this.file), { recursive: true }); fs.writeFileSync(this.file, JSON.stringify(this.index)); } catch { /* Index bleibt im Speicher */ }
    }
    return changed;
  }

  #stats() {
    if (this.stats) return this.stats;
    const df = new Map();
    let n = 0, total = 0;
    for (const f of Object.values(this.index.files)) for (const s of f.sections) {
      n++; total += s.len;
      for (const t of Object.keys(s.terms)) df.set(t, (df.get(t) || 0) + 1);
    }
    this.stats = { df, n, avg: n ? total / n : 1, vocab: [...df.keys()] };
    return this.stats;
  }

  /**
   * @param {string} query
   * @param {{k?: number, type?: string, prefix?: string}} opts  type = Frontmatter-type, prefix = Ordner relativ zum Vault
   */
  search(query, { k = 8, type = null, prefix = null } = {}) {
    this.refresh();
    const { df, n, avg, vocab } = this.#stats();
    const qTerms = [...new Set(tokenize(query))];
    if (!qTerms.length || !n) return [];
    // Komposita: „firewall“ findet auch „firewallregel“ (geringeres Gewicht)
    const weights = new Map();
    for (const t of qTerms) {
      weights.set(t, Math.max(weights.get(t) || 0, 1));
      if (t.length >= 5 && !/\d/.test(t)) {
        let c = 0;
        for (const v of vocab) if (v !== t && v.startsWith(t) && c++ < 30) weights.set(v, Math.max(weights.get(v) || 0, 0.5));
      }
    }
    const idf = (t) => { const d = df.get(t) || 0; return Math.log(1 + (n - d + 0.5) / (d + 0.5)); };
    const hits = [];
    for (const [rel, f] of Object.entries(this.index.files)) {
      if (type && f.type !== type) continue;
      if (prefix && !rel.startsWith(prefix.replace(/^\/+/, ""))) continue;
      f.sections.forEach((s, i) => {
        let score = 0;
        const matched = new Set();
        for (const [t, w] of weights) {
          const x = s.terms[t];
          if (!x) continue;
          score += w * idf(t) * ((x * (K1 + 1)) / (x + K1 * (1 - B + B * (s.len / avg))));
          matched.add(w === 1 ? t : qTerms.find((q) => t.startsWith(q)));
        }
        if (!score) return;
        score *= 1 + 0.5 * (matched.size / qTerms.length); // mehrere Suchbegriffe im selben Abschnitt bevorzugen
        hits.push({ rel, i, score, matched: matched.size });
      });
    }
    hits.sort((a, b) => b.score - a.score);
    // höchstens zwei Abschnitte je Datei, damit Top-k nicht von einer Notiz belegt wird
    const perFile = new Map();
    const out = [];
    for (const h of hits) {
      const c = perFile.get(h.rel) || 0;
      if (c >= 2) continue;
      perFile.set(h.rel, c + 1);
      const f = this.index.files[h.rel];
      const s = f.sections[h.i];
      out.push({ path: h.rel, title: f.title, type: f.type, heading: s.heading, score: Math.round(h.score * 100) / 100, matched: h.matched, of: qTerms.length, snippet: snippet(s.text || s.heading, qTerms) });
      if (out.length >= k) break;
    }
    return out;
  }

  info() {
    this.refresh();
    const files = Object.keys(this.index.files).length;
    const secs = Object.values(this.index.files).reduce((a, f) => a + f.sections.length, 0);
    let bytes = 0;
    try { bytes = fs.statSync(this.file).size; } catch { /* */ }
    return { files, sections: secs, bytes, file: this.file };
  }
}

/** Ausschnitt um die Zeile mit den meisten Suchbegriffen. */
export function snippet(text, qTerms, max = 320) {
  const lines = String(text).replace(/<!--[\s\S]*?-->/g, " ").split(/\n+/)
    .map((l) => l.trim().replace(/\*\*|__|`/g, "").replace(/^\|\s*|\s*\|$/g, "").replace(/\s*\|\s*/g, " · "))
    .filter((l) => l && !/^[\s·:-]+$/.test(l));
  if (!lines.length) return "";
  let best = 0, bestScore = -1;
  lines.forEach((l, i) => {
    const toks = new Set(tokenize(l));
    const sc = qTerms.reduce((a, t) => a + ([...toks].some((x) => x === t || x.startsWith(t)) ? 1 : 0), 0);
    if (sc > bestScore) { best = i; bestScore = sc; }
  });
  let out = lines[best];
  for (let j = best + 1; j < lines.length && out.length < max * 0.7; j++) out += ` · ${lines[j]}`;
  if (best > 0 && out.length < max * 0.5) out = `${lines[best - 1]} · ${out}`;
  return out.length > max ? `${out.slice(0, max)} …` : out;
}

export function formatHits(hits) {
  return hits.map((h, i) => `${i + 1}. vault/${h.path}${h.heading ? ` › ${h.heading}` : ""} (Score ${h.score})\n   ${h.snippet.replace(/\n/g, " ")}`).join("\n");
}
