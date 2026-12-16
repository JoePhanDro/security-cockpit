// Liest den Cockpit-Bereich des Obsidian-Vaults und aggregiert Frontmatter, Fristen und Tasks.
import fs from "node:fs";
import path from "node:path";
import YAML from "yaml";

const SKIP_DIRS = new Set([".obsidian", ".git", ".trash", "_Templates", "_Logs", "_extract", "input", "node_modules"]);
const TASK_RE = /^\s*[-*]\s+\[( |x|X)\]\s+(.*)$/;
const DUE_EMOJI_RE = /📅\s*(\d{4}-\d{2}-\d{2})/;
const DUE_INLINE_RE = /\[?due::\s*(\d{4}-\d{2}-\d{2})\]?/;

export function parseNote(text) {
  let fm = {};
  let body = text;
  if (text.startsWith("---")) {
    const end = text.indexOf("\n---", 3);
    if (end !== -1) {
      try {
        fm = YAML.parse(text.slice(3, end)) || {};
      } catch {
        fm = { _frontmatterError: true };
      }
      body = text.slice(end + 4).replace(/^\r?\n/, "");
    }
  }
  if (typeof fm !== "object" || Array.isArray(fm)) fm = {};
  return { fm, body };
}

export function toDateStr(v) {
  if (!v) return null;
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  const s = String(v).trim();
  return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : null;
}

function walk(dir, base, out) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of entries) {
    if (e.name.startsWith(".") && e.name !== ".") {
      if (SKIP_DIRS.has(e.name) || e.isDirectory()) continue;
    }
    const full = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (!SKIP_DIRS.has(e.name)) walk(full, base, out);
    } else if (e.isFile() && e.name.endsWith(".md")) {
      out.push(path.relative(base, full).split(path.sep).join("/"));
    }
  }
}

/** [[Link]], "Name" oder Listen davon → Namen ohne Klammern/Alias. */
export function linkNames(v) {
  return [].concat(v || []).flatMap((x) => String(x).split(",")).map((x) => x.replace(/^\s*\[\[|\]\]\s*$/g, "").split("|")[0].split("#")[0].trim()).filter(Boolean)
    .map((x) => x.split("/").pop().replace(/\.md$/, ""));
}

export class Vault {
  constructor(config) {
    this.config = config;
    this.cache = null;
    this.cacheAt = 0;
  }

  get dir() {
    return this.config.cockpitDir;
  }

  /** Pfad relativ zum Cockpit-Ordner sicher auflösen (Schutz vor Path Traversal). */
  resolve(rel) {
    const full = path.resolve(this.dir, rel);
    const base = path.resolve(this.dir) + path.sep;
    if (!full.startsWith(base)) throw new Error("Pfad außerhalb des Cockpit-Ordners");
    return full;
  }

  scan(force = false) {
    if (!force && this.cache && Date.now() - this.cacheAt < 10_000) return this.cache;
    const files = [];
    walk(this.dir, this.dir, files);
    const notes = [];
    for (const rel of files) {
      const full = path.join(this.dir, rel);
      let text, stat;
      try {
        text = fs.readFileSync(full, "utf8");
        stat = fs.statSync(full);
      } catch {
        continue;
      }
      const { fm, body } = parseNote(text);
      const tasks = [];
      const bodyLines = body.split(/\r?\n/);
      const offset = text.split(/\r?\n/).length - bodyLines.length; // Zeilen des Frontmatters
      bodyLines.forEach((line, i) => {
        const m = line.match(TASK_RE);
        if (!m) return;
        const due = (m[2].match(DUE_EMOJI_RE) || m[2].match(DUE_INLINE_RE) || [])[1] || null;
        tasks.push({ line: offset + i, done: m[1] !== " ", text: m[2].replace(DUE_EMOJI_RE, "").replace(DUE_INLINE_RE, "").replace(/✅\s*\d{4}-\d{2}-\d{2}/, "").trim(), due });
      });
      const folder = rel.includes("/") ? rel.split("/")[0] : "";
      notes.push({
        path: rel,
        name: path.basename(rel, ".md"),
        folder,
        type: fm.type || null,
        title: fm.title || fm.system || path.basename(rel, ".md"),
        fm,
        tasks,
        mtime: stat.mtimeMs,
        excerpt: body.replace(/[#>*`|\-]/g, " ").replace(/\s+/g, " ").trim().slice(0, 200),
        fulltext: body.slice(0, 60_000).toLowerCase(),
      });
    }
    this.cache = notes;
    this.cacheAt = Date.now();
    return notes;
  }

  deadlines(today = new Date(), extra = []) {
    // lokales Datum (nicht UTC), damit Fristen um Mitternacht korrekt umspringen
    const local = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    const t = local(today);
    const in7 = local(new Date(today.getTime() + 7 * 864e5));
    const in30 = local(new Date(today.getTime() + 30 * 864e5));
    const items = [];
    for (const n of this.scan()) {
      const closed = ["closed", "done", "accepted", "superseded", "rejected"].includes(String(n.fm.status || ""));
      if (!closed) {
        for (const [key, kind] of [["due", "Frist"], ["review_date", "Review"], ["valid_until", "Ablauf Ausnahme"]]) {
          const d = toDateStr(n.fm[key]);
          if (d && !(key === "valid_until" && ["expired", "revoked"].includes(String(n.fm.status)))) items.push({ date: d, kind, text: n.title, path: n.path, type: n.type });
        }
      }
      for (const task of n.tasks) {
        if (!task.done && task.due) items.push({ date: task.due, kind: "Task", text: task.text, path: n.path, type: n.type, line: task.line });
      }
    }
    items.push(...extra);
    items.sort((a, b) => a.date.localeCompare(b.date));
    return {
      today: t,
      overdue: items.filter((i) => i.date < t),
      dueToday: items.filter((i) => i.date === t),
      next7: items.filter((i) => i.date > t && i.date <= in7),
      next30: items.filter((i) => i.date > in7 && i.date <= in30),
    };
  }

  overview({ extraDeadlines = [] } = {}) {
    const notes = this.scan();
    const byType = (type) => notes.filter((n) => n.type === type);
    const sevOrder = { critical: 0, high: 1, medium: 2, low: 3 };
    const incidents = byType("incident")
      .filter((n) => n.fm.status !== "closed")
      .map((n) => ({ path: n.path, id: n.fm.id, title: n.title, severity: n.fm.severity || "medium", status: n.fm.status, owner: n.fm.owner,
        detected: toDateStr(n.fm.detected), detectedRaw: n.fm.detected instanceof Date ? n.fm.detected.toISOString() : n.fm.detected ? String(n.fm.detected) : null,
        reporting: n.fm.reporting || "none", systems: [].concat(n.fm.systems || []) }))
      .sort((a, b) => (sevOrder[a.severity] ?? 9) - (sevOrder[b.severity] ?? 9));
    const risks = byType("risk")
      .filter((n) => n.fm.status !== "closed")
      .map((n) => {
        const l = Number(n.fm.likelihood) || null;
        const c = Number(n.fm.consequence ?? n.fm.impact) || null;
        const score = Number(n.fm.score) || (l && c ? l * c : null);
        return {
          path: n.path, id: n.fm.id, title: n.title, likelihood: l, consequence: c, score,
          residualScore: Number(n.fm.residual_score) || null, treatment: n.fm.treatment, owner: n.fm.owner,
          status: n.fm.status, reviewDate: toDateStr(n.fm.review_date), approach: n.fm.approach,
          openMeasures: n.tasks.filter((t) => !t.done).length,
        };
      })
      .sort((a, b) => (b.score || 0) - (a.score || 0));
    const kql = byType("kql").map((n) => ({
      path: n.path, title: n.title, product: n.fm.product, tables: [].concat(n.fm.tables || []),
      mitre: [].concat(n.fm.mitre || []), useCase: n.fm.use_case, status: n.fm.status, tested: toDateStr(n.fm.tested),
    }));
    const threatModels = byType("threatmodel").map((n) => ({
      path: n.path, title: n.title, system: n.fm.system, status: n.fm.status, version: n.fm.version,
      reviewDate: toDateStr(n.fm.review_date), tmbomStatus: n.fm.tmbom_status,
    }));
    const inbox = notes.filter((n) => n.folder === "00-Inbox").sort((a, b) => b.mtime - a.mtime)
      .map((n) => ({ path: n.path, title: n.title, excerpt: n.excerpt, mtime: n.mtime }));
    const recent = [...notes].sort((a, b) => b.mtime - a.mtime).slice(0, 12)
      .map((n) => ({ path: n.path, title: n.title, type: n.type, mtime: n.mtime }));
    return {
      generatedAt: new Date().toISOString(),
      counts: { notes: notes.length, inbox: inbox.length, incidents: incidents.length, risks: risks.length, kql: kql.length, threatModels: threatModels.length },
      deadlines: this.deadlines(new Date(), extraDeadlines),
      systems: this.systems(notes),
      exceptions: byType("exception").map((n) => ({
        path: n.path, id: n.fm.id, title: n.title, status: n.fm.status || "draft", requirement: n.fm.requirement,
        systems: linkNames(n.fm.systems ?? n.fm.system), validUntil: toDateStr(n.fm.valid_until), owner: n.fm.owner, risk: n.fm.risk_ref,
      })),
      incidents, risks, kql, threatModels, inbox, recent,
    };
  }

  search(q, limit = 30) {
    const terms = String(q || "").toLowerCase().split(/\s+/).filter(Boolean);
    if (!terms.length) return [];
    return this.scan()
      .map((n) => {
        const head = `${n.title} ${n.path} ${JSON.stringify(n.fm)}`.toLowerCase();
        const score = terms.reduce((s, t) => s + (head.includes(t) ? (n.title.toLowerCase().includes(t) ? 5 : 3) : n.fulltext.includes(t) ? 1 : -100), 0);
        let snippet = n.excerpt;
        const pos = n.fulltext.indexOf(terms[0]);
        if (pos > 80) snippet = "… " + n.fulltext.slice(pos - 60, pos + 140).replace(/\s+/g, " ");
        return { score, path: n.path, title: n.title, type: n.type, excerpt: snippet };
      })
      .filter((r) => r.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);
  }

  /** System-Steckbriefe inkl. aller Notizen, die auf das System verweisen. */
  systems(notes = this.scan()) {
    const sys = notes.filter((n) => n.type === "system");
    const keyOf = (n) => n.name.toLowerCase();
    const refs = new Map(sys.map((s) => [keyOf(s), []]));
    for (const n of notes) {
      if (n.type === "system") continue;
      const names = new Set([...linkNames(n.fm.systems), ...linkNames(n.fm.system), ...linkNames(n.fm.asset_system)].map((x) => x.toLowerCase()));
      for (const nm of names) if (refs.has(nm)) refs.get(nm).push({ path: n.path, title: n.title, type: n.type, status: n.fm.status || null });
    }
    return sys.map((s) => ({
      path: s.path, name: s.name, title: s.fm.title || s.name, owner: s.fm.owner, criticality: s.fm.criticality,
      protection: s.fm.protection_need || null, hosting: s.fm.hosting || null,
      azureSubscriptions: [].concat(s.fm.azure_subscriptions || []).map(String), awsAccounts: [].concat(s.fm.aws_accounts || []).map(String),
      registerIds: [].concat(s.fm.register_ids || []).map(String),
      linked: refs.get(keyOf(s)) || [],
    }));
  }

  /** Task abhaken/zurücksetzen – nur wenn die Zeile noch dem erwarteten Text entspricht. */
  toggleTask(rel, line, expectedText, done) {
    const full = this.resolve(rel);
    const text = fs.readFileSync(full, "utf8");
    const nl = text.includes("\r\n") ? "\r\n" : "\n";
    const lines = text.split(/\r?\n/);
    const cur = lines[line];
    const m = cur && cur.match(TASK_RE);
    if (!m || (expectedText && !cur.includes(String(expectedText).slice(0, 40)))) throw Object.assign(new Error("Task hat sich geändert – bitte neu laden"), { status: 409 });
    const today = new Date();
    const stamp = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
    lines[line] = done
      ? cur.replace(/\[ \]/, "[x]").replace(/\s*✅\s*\d{4}-\d{2}-\d{2}/, "") + ` ✅ ${stamp}`
      : cur.replace(/\[[xX]\]/, "[ ]").replace(/\s*✅\s*\d{4}-\d{2}-\d{2}/, "");
    const tmp = full + ".cockpit-tmp";
    fs.writeFileSync(tmp, lines.join(nl));
    fs.renameSync(tmp, full);
    this.cache = null;
    return { path: rel, line, text: lines[line] };
  }

  read(rel) {
    return fs.readFileSync(this.resolve(rel), "utf8");
  }

  capture(text, kind = "note") {
    const now = new Date();
    const pad = (x) => String(x).padStart(2, "0");
    const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`;
    const slug = String(text).toLowerCase()
      .replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss")
      .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "notiz";
    const safeKind = ["note", "idea", "risk", "incident", "kql", "task"].includes(kind) ? kind : "note";
    const rel = `00-Inbox/${stamp}-${slug}.md`;
    const content = `---\ntype: ${safeKind === "idea" ? "idea" : "note"}\ncapture_kind: ${safeKind}\ncreated: ${stamp.slice(0, 10)}\ntags: [inbox]\n---\n${safeKind === "task" ? "- [ ] " : ""}${String(text).trim()}\n`;
    const full = this.resolve(rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content, { flag: "wx" });
    this.cache = null;
    return rel;
  }
}
