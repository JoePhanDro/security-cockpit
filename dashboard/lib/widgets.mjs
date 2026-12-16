// Deklarative Widgets: feste Typen + feste Datenquellen + Filter-Sprache. Kein ausführbarer Code.
// Aktiv:      Cockpit/_Cockpit/widgets.yaml
// Vorschläge: Cockpit/_Cockpit/widget-proposals/*.yaml  (vom LLM erzeugt, vom Menschen übernommen)
import fs from "node:fs";
import path from "node:path";
import YAML from "yaml";

const TYPES = ["counter", "list", "table", "bars"];
const SOURCES = ["notes", "register", "posture"];
const OPS = ["eq", "ne", "in", "nin", "contains", "exists", "missing", "lt", "lte", "gt", "gte", "within_days", "overdue", "older_than_days"];
const KEYS = ["id", "title", "type", "source", "filter", "columns", "groupBy", "sort", "order", "limit", "description"];

export function validateWidget(w) {
  const errors = [];
  if (!w || typeof w !== "object" || Array.isArray(w)) return ["Widget ist kein Objekt"];
  for (const k of Object.keys(w)) if (!KEYS.includes(k)) errors.push(`unbekanntes Feld: ${k}`);
  if (!/^[a-z0-9-]{2,40}$/.test(String(w.id || ""))) errors.push("id: 2–40 Zeichen a-z0-9-");
  if (!w.title || String(w.title).length > 80) errors.push("title: Pflicht, max. 80 Zeichen");
  if (!TYPES.includes(w.type)) errors.push(`type: eines von ${TYPES.join(", ")}`);
  if (!SOURCES.includes(w.source)) errors.push(`source: eines von ${SOURCES.join(", ")}`);
  if (w.filter != null) {
    if (!Array.isArray(w.filter) || w.filter.length > 10) errors.push("filter: Liste mit max. 10 Bedingungen");
    else w.filter.forEach((f, i) => {
      if (!f || typeof f.field !== "string" || !/^[A-Za-z0-9_.]{1,40}$/.test(f.field)) errors.push(`filter[${i}].field ungültig`);
      if (!OPS.includes(f.op)) errors.push(`filter[${i}].op: eines von ${OPS.join(", ")}`);
      for (const k of Object.keys(f || {})) if (!["field", "op", "value"].includes(k)) errors.push(`filter[${i}]: unbekanntes Feld ${k}`);
    });
  }
  if (w.columns != null && (!Array.isArray(w.columns) || w.columns.length > 8 || w.columns.some((c) => !/^[A-Za-z0-9_.]{1,40}$/.test(String(c))))) errors.push("columns: max. 8 Feldnamen");
  if (w.type === "bars" && !w.groupBy) errors.push("bars braucht groupBy");
  if (w.groupBy != null && !/^[A-Za-z0-9_.]{1,40}$/.test(String(w.groupBy))) errors.push("groupBy ungültig");
  if (w.sort != null && !/^[A-Za-z0-9_.]{1,40}$/.test(String(w.sort))) errors.push("sort ungültig");
  if (w.order != null && !["asc", "desc"].includes(w.order)) errors.push("order: asc|desc");
  if (w.limit != null && !(Number.isInteger(w.limit) && w.limit >= 1 && w.limit <= 50)) errors.push("limit: 1–50");
  return errors;
}

const get = (o, f) => String(f).split(".").reduce((x, k) => (x == null ? undefined : x[k]), o);
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const asDate = (v) => (v instanceof Date ? v.toISOString().slice(0, 10) : typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null);
const norm = (v) => (v instanceof Date ? v.toISOString().slice(0, 10) : v);

function match(row, f) {
  const v = norm(get(row, f.field));
  const list = (x) => [].concat(x ?? []).map((y) => String(y).toLowerCase());
  switch (f.op) {
    case "eq": return String(v ?? "").toLowerCase() === String(f.value ?? "").toLowerCase();
    case "ne": return String(v ?? "").toLowerCase() !== String(f.value ?? "").toLowerCase();
    case "in": return list(f.value).includes(String(v ?? "").toLowerCase());
    case "nin": return !list(f.value).includes(String(v ?? "").toLowerCase());
    case "contains": return (Array.isArray(v) ? v.join(" ") : String(v ?? "")).toLowerCase().includes(String(f.value ?? "").toLowerCase());
    case "exists": return v != null && v !== "" && !(Array.isArray(v) && !v.length);
    case "missing": return v == null || v === "" || (Array.isArray(v) && !v.length);
    case "lt": case "lte": case "gt": case "gte": {
      const a = typeof v === "number" ? v : Number(v), b = Number(f.value);
      const [x, y] = Number.isNaN(a) || Number.isNaN(b) ? [String(v ?? ""), String(f.value ?? "")] : [a, b];
      return f.op === "lt" ? x < y : f.op === "lte" ? x <= y : f.op === "gt" ? x > y : x >= y;
    }
    case "within_days": { const d = asDate(v); if (!d) return false; const lim = new Date(Date.now() + Number(f.value || 0) * 864e5).toISOString().slice(0, 10); return d >= today() && d <= lim; }
    case "overdue": { const d = asDate(v); return !!d && d < today(); }
    case "older_than_days": { const d = asDate(v) || (typeof v === "number" ? new Date(v).toISOString().slice(0, 10) : null); return !!d && d < new Date(Date.now() - Number(f.value || 0) * 864e5).toISOString().slice(0, 10); }
    default: return false;
  }
}

/** Datenquellen → flache Zeilen. */
function rowsFor(source, ctx) {
  if (source === "notes") return ctx.notes.map((n) => ({ ...n.fm, path: n.path, title: n.title, type: n.type, folder: n.folder, modified: new Date(n.mtime).toISOString().slice(0, 10), openTasks: n.tasks.filter((t) => !t.done).length }));
  if (source === "register") return ctx.register?.risks || [];
  if (source === "posture") return ctx.posture?.latest?.scopes?.map((s) => ({ ...s, highCritical: (s.High || 0) + (s.Critical || 0) })) || [];
  return [];
}

export function evaluateWidget(w, ctx) {
  let rows = rowsFor(w.source, ctx).filter((r) => (w.filter || []).every((f) => match(r, f)));
  if (w.type === "counter") return { value: rows.length };
  if (w.type === "bars") {
    const groups = {};
    for (const r of rows) { for (const g of [].concat(norm(get(r, w.groupBy)) ?? "–")) groups[String(g)] = (groups[String(g)] || 0) + 1; }
    return { groups: Object.entries(groups).sort((a, b) => b[1] - a[1]).slice(0, w.limit || 12).map(([label, n]) => ({ label, n })) };
  }
  if (w.sort) {
    const dir = w.order === "desc" ? -1 : 1;
    rows = [...rows].sort((a, b) => { const x = norm(get(a, w.sort)), y = norm(get(b, w.sort)); return (x == null) - (y == null) || (x > y ? dir : x < y ? -dir : 0); });
  }
  const cols = w.columns?.length ? w.columns : ["title"];
  return {
    total: rows.length,
    columns: cols,
    rows: rows.slice(0, w.limit || 10).map((r) => ({ path: r.path || null, registerId: w.source === "register" ? r.id : null, cells: cols.map((c) => { const v = norm(get(r, c)); return Array.isArray(v) ? v.join(", ") : v ?? ""; }) })),
  };
}

export class Widgets {
  constructor(config) {
    this.base = path.join(config.cockpitDir, "_Cockpit");
    this.file = path.join(this.base, "widgets.yaml");
    this.propDir = path.join(this.base, "widget-proposals");
  }

  active() {
    if (!fs.existsSync(this.file)) return [];
    const doc = YAML.parse(fs.readFileSync(this.file, "utf8")) || {};
    return [].concat(doc.widgets || []);
  }

  saveActive(list) {
    fs.mkdirSync(this.base, { recursive: true });
    const header = "# Aktive Cockpit-Widgets – deklarativ, kein Code. Schema: methodik/widgets.md\n";
    const tmp = this.file + ".tmp";
    fs.writeFileSync(tmp, header + YAML.stringify({ widgets: list }));
    fs.renameSync(tmp, this.file);
  }

  proposals() {
    if (!fs.existsSync(this.propDir)) return [];
    return fs.readdirSync(this.propDir).filter((f) => /^[A-Za-z0-9._-]+\.ya?ml$/.test(f)).map((f) => {
      try {
        const spec = YAML.parse(fs.readFileSync(path.join(this.propDir, f), "utf8"));
        const w = spec?.widget || spec;
        return { file: f, spec: w, errors: validateWidget(w) };
      } catch (e) { return { file: f, spec: null, errors: [`YAML-Fehler: ${e.message}`] }; }
    });
  }

  render(ctx) {
    const out = (w) => { const errors = validateWidget(w); if (errors.length) return { spec: w, errors }; try { return { spec: w, result: evaluateWidget(w, ctx) }; } catch (e) { return { spec: w, errors: [e.message] }; } };
    return { widgets: this.active().map(out), proposals: this.proposals().map((p) => (p.errors.length ? p : { ...p, preview: evaluateWidget(p.spec, ctx) })) };
  }

  accept(file) {
    const p = this.proposals().find((x) => x.file === file);
    if (!p) throw Object.assign(new Error("Vorschlag nicht gefunden"), { status: 404 });
    if (p.errors.length) throw Object.assign(new Error(`Vorschlag ungültig: ${p.errors.join("; ")}`), { status: 400 });
    const list = this.active().filter((w) => w.id !== p.spec.id);
    list.push(p.spec);
    this.saveActive(list);
    fs.unlinkSync(path.join(this.propDir, file));
    return { ok: true, id: p.spec.id };
  }

  reject(file) {
    if (!/^[A-Za-z0-9._-]+\.ya?ml$/.test(file)) throw Object.assign(new Error("Ungültiger Dateiname"), { status: 400 });
    const f = path.join(this.propDir, file);
    if (fs.existsSync(f)) fs.unlinkSync(f);
    return { ok: true };
  }

  remove(id) {
    this.saveActive(this.active().filter((w) => w.id !== id));
    return { ok: true };
  }

  /** Bekannte Felder je Quelle – Hilfe für das LLM beim Vorschlagen. */
  fields(ctx) {
    const byType = {};
    for (const n of ctx.notes) { const k = n.type || "(ohne type)"; (byType[k] ||= new Set()); Object.keys(n.fm).forEach((f) => byType[k].add(f)); }
    return {
      notes: { virtual: ["path", "title", "type", "folder", "modified", "openTasks"], frontmatterByType: Object.fromEntries(Object.entries(byType).map(([k, v]) => [k, [...v].sort()])) },
      register: Object.keys(ctx.register?.risks?.[0] || { id: 0, title: 0, owner: 0, status: 0, review_date: 0, level: 0, residual_level: 0, residual_score: 0, system: 0 }),
      posture: ["scope", "Critical", "High", "Medium", "Low", "highCritical", "secureScore"],
    };
  }
}
