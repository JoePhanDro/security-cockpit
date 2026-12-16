// Security Cockpit – lokales Web-Dashboard (nur 127.0.0.1, Token-geschützt).
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { fileURLToPath } from "node:url";
import { loadConfig, ROOT } from "./lib/config.mjs";
import { Vault } from "./lib/vault.mjs";
import { Runner, RepoStatus } from "./lib/runner.mjs";
import { KqlEngine, extractQuery, parseParams, applyParams } from "./lib/kql.mjs";
import { Assessments } from "./lib/assessments.mjs";
import { RiskRegister } from "./lib/register.mjs";
import { nowImportant, reportingClocks } from "./lib/insights.mjs";
import { Posture } from "./lib/posture.mjs";
import { Widgets } from "./lib/widgets.mjs";
import { lintVault } from "./lib/schema.mjs";
import { buildIndex, inspect as msInspect, loadIndex, findRequirements, checkReferences, coverage as msCoverage, indexIds } from "./lib/mindeststandard.mjs";
import { incidentIocs, writeIocs } from "./lib/incidents.mjs";
import { parseThreatModel, checkThreatModel, toTmBom, mitreCoverage } from "./lib/threatmodel.mjs";
import { CloudChecks } from "./lib/cloudchecks.mjs";
import { retroStats } from "./lib/retro.mjs";
import { diagnose } from "./lib/doctor.mjs";
import { VaultSearch } from "./lib/search.mjs";
import { loadPolicy, parseRules, lintRules, toMarkdown as fwMarkdown, writeIntoNote as fwWrite } from "./lib/firewall.mjs";

const config = loadConfig();
const vault = new Vault(config);
const runner = new Runner(config);
const repos = new RepoStatus(config);
const kql = new KqlEngine(config);
const ra = new Assessments(config);
const register = new RiskRegister(config);
const posture = new Posture(config);
const widgets = new Widgets(config);
const cloudChecks = new CloudChecks(config);
const widgetCtx = async () => ({ notes: vault.scan(), register: await register.get(), posture: await posture.summary().catch(() => null) });

async function buildOverview(refresh = false) {
  if (refresh) vault.scan(true);
  const reg = await register.get(refresh);
  const extraDeadlines = (reg.risks || []).filter((r) => r.review_date)
    .map((r) => ({ date: r.review_date, kind: "Review (Register)", text: `${r.id} ${r.title}`, register: r.id }));
  const ov = vault.overview({ extraDeadlines });
  ov.assessments = ra.list();
  ov.incidents = ov.incidents.map((i) => ({ ...i, clocks: reportingClocks(i) }));
  ov.register = reg;
  ov.posture = await posture.summary().catch((e) => ({ enabled: true, error: e.message }));
  ov.cloudChecks = cloudChecks.list();
  const lint = lintVault(vault.scan(), { msIds: indexIds() });
  ov.lint = { errors: lint.errors, warnings: lint.warnings };
  ov.now = nowImportant({ overview: ov, register: reg, posture: ov.posture });
  return ov;
}
const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), "public");
const HOST = "127.0.0.1";
const PORT = Number(process.env.PORT || config.port);
const ALLOWED_HOSTS = new Set([`127.0.0.1:${PORT}`, `localhost:${PORT}`]);
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml" };

// Zugriffstoken: bleibt über Neustarts gleich (Datei mit 0600), neu erzeugen = Datei löschen
const TOKEN_FILE = process.env.COCKPIT_TOKEN_FILE || path.join(ROOT, ".cockpit-token");
if (!fs.existsSync(TOKEN_FILE)) fs.writeFileSync(TOKEN_FILE, randomBytes(24).toString("hex") + "\n", { mode: 0o600 });
const TOKEN = Buffer.from(fs.readFileSync(TOKEN_FILE, "utf8").trim());
const tokenOk = (t) => { const b = Buffer.from(String(t || "")); return b.length === TOKEN.length && timingSafeEqual(b, TOKEN); };

function send(res, status, body, type = "application/json; charset=utf-8") {
  res.writeHead(status, {
    "Content-Type": type,
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Content-Security-Policy": "default-src 'self'; style-src 'self'; script-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'",
  });
  res.end(typeof body === "string" ? body : JSON.stringify(body));
}

async function readBody(req, limit = 256_000) {
  let size = 0;
  const chunks = [];
  for await (const c of req) {
    size += c.length;
    if (size > limit) throw Object.assign(new Error("Body zu groß"), { status: 413 });
    chunks.push(c);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}"); }
  catch { throw Object.assign(new Error("Ungültiges JSON"), { status: 400 }); }
}

function kqlNote(rel) {
  if (!/^70-KQL\/[^/]+\.md$/.test(rel)) throw Object.assign(new Error("Nur Notizen aus 70-KQL/"), { status: 400 });
  const text = vault.read(rel);
  const fm = (vault.scan().find((n) => n.path === rel) || {}).fm || {};
  const query = extractQuery(text);
  return { path: rel, title: fm.title || rel, query, params: parseParams(query), engine: kql.engineFor(fm), product: fm.product || null, lastRun: kql.lastRuns.get(rel) || null };
}

const routes = [];
const route = (method, re, fn) => routes.push({ method, re, fn });

// --- Übersicht & Notizen
route("GET", /^\/api\/config$/, () => ({ obsidianVaultName: config.obsidianVaultName || "", cockpitFolder: config.cockpitFolder, gitHandoff: config.runner.handoff || "opencode --continue", huntingEnabled: kql.huntingEnabled }));
route("GET", /^\/api\/overview$/, (req, url) => buildOverview(!!url.searchParams.get("refresh")));
route("POST", /^\/api\/posture\/refresh$/, async () => { await posture.fetch(); return posture.summary(); });
route("GET", /^\/api\/widgets$/, async () => widgets.render(await widgetCtx()));
route("POST", /^\/api\/widgets\/accept$/, async (req) => { const { file } = await readBody(req); return widgets.accept(String(file || "")); });
route("POST", /^\/api\/widgets\/reject$/, async (req) => { const { file } = await readBody(req); return widgets.reject(String(file || "")); });
route("POST", /^\/api\/widgets\/remove$/, async (req) => { const { id } = await readBody(req); return widgets.remove(String(id || "")); });
route("POST", /^\/api\/widgets\/propose$/, async (req) => {
  const { text } = await readBody(req);
  if (!String(text || "").trim()) throw Object.assign(new Error("Beschreibung fehlt"), { status: 400 });
  const d = new Date(); const file = `w-${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}-${String(d.getHours()).padStart(2, "0")}${String(d.getMinutes()).padStart(2, "0")}${String(d.getSeconds()).padStart(2, "0")}.yaml`;
  return runner.enqueue("widget-propose", `"${file}" ${String(text).slice(0, 1500)}`);
});
route("GET", /^\/api\/incidents\/iocs$/, (req, url) => incidentIocs(vault, url.searchParams.get("path") || "", { includePrivate: !!url.searchParams.get("private") }));
route("POST", /^\/api\/incidents\/iocs$/, async (req) => { const { path: rel, values } = await readBody(req); return writeIocs(vault, String(rel || ""), values); });
// --- Threat Models (deterministisch)
const tmPath = (rel) => { if (!/^65-ThreatModels\/[^/]+\.md$/.test(String(rel || ""))) throw Object.assign(new Error("Nur Notizen aus 65-ThreatModels/"), { status: 400 }); return String(rel); };
route("GET", /^\/api\/tm\/check$/, (req, url) => { const rel = tmPath(url.searchParams.get("path")); const m = parseThreatModel(vault.read(rel)); return { path: rel, system: m.system, ...checkThreatModel(m) }; });
route("POST", /^\/api\/tm\/export$/, async (req) => {
  const { path: p, force } = await readBody(req);
  const rel = tmPath(p);
  const m = parseThreatModel(vault.read(rel));
  const c = checkThreatModel(m);
  if (c.errors && force !== true) throw Object.assign(new Error(`${c.errors} Fehler im Threat Model – erst beheben`), { status: 400 });
  const { bom, problems } = toTmBom(m);
  if (problems.length) throw Object.assign(new Error(`TM-BOM ungültig: ${problems.slice(0, 5).join("; ")}`), { status: 400 });
  const out = rel.replace(/\.md$/, ".cdx.json");
  fs.writeFileSync(vault.resolve(out), JSON.stringify(bom, null, 2));
  return { written: out, threats: bom.threats.length, controls: bom.controls.length };
});
route("GET", /^\/api\/mitre-coverage$/, () => {
  const notes = vault.scan();
  const models = notes.filter((n) => n.type === "threatmodel").map((n) => ({ path: n.path, ...parseThreatModel(vault.read(n.path)) }));
  return mitreCoverage(models, notes.filter((n) => n.type === "kql"));
});

// --- Diagnose (Port-Prüfung entfällt sinngemäß: der Server belegt ihn selbst)
route("GET", /^\/api\/doctor$/, async (req, url) => {
  const r = await diagnose(config, { quick: url.searchParams.get("quick") === "1" });
  r.checks = r.checks.filter((c) => !c.name.startsWith("Port "));
  return r;
});

// --- Retro-Kennzahlen
route("GET", /^\/api\/retro-stats$/, (req, url) => retroStats(config, { days: Math.min(365, Math.max(1, Number(url.searchParams.get("days")) || 14)) }));

// --- Cloud-Checks (feste Resource-Graph-Bibliothek)
route("GET", /^\/api\/cloud-checks$/, () => cloudChecks.list());
route("GET", /^\/api\/cloud-checks\/([a-z0-9-]+)$/, (req, url, m) => cloudChecks.result(m[1]));
route("POST", /^\/api\/cloud-checks\/run$/, async (req) => { const { id } = await readBody(req); if (!/^(all|[a-z0-9-]+)$/.test(String(id || ""))) throw Object.assign(new Error("Ungültige Check-ID"), { status: 400 }); const r = await cloudChecks.run(String(id)); vault.cache = null; return r; });

// --- Firewall-Prüfer (deterministisch)
const changePath = (rel) => { if (!/^50-Changes\/[^/]+\.md$/.test(String(rel || ""))) throw Object.assign(new Error("Nur Notizen aus 50-Changes/"), { status: 400 }); return String(rel); };
route("GET", /^\/api\/changes$/, () => vault.scan().filter((n) => n.type === "change").map((n) => {
  let check = null;
  try { const r = lintRules(parseRules(vault.read(n.path)), loadPolicy()); check = { verdict: r.verdict, counts: r.counts, rules: r.rules }; } catch (e) { check = { error: e.message }; }
  return { path: n.path, title: n.title, kind: n.fm.kind, status: n.fm.status, ticket: n.fm.ticket, due: n.fm.due, check };
}));
route("GET", /^\/api\/changes\/fw-lint$/, (req, url) => { const rel = changePath(url.searchParams.get("path")); const rules = parseRules(vault.read(rel)); return { path: rel, parsed: rules, ...lintRules(rules, loadPolicy()) }; });
route("POST", /^\/api\/changes\/fw-lint$/, async (req) => {
  const { path: rel, text } = await readBody(req);
  if (rel) {
    const p = changePath(rel);
    const full = vault.resolve(p);
    const content = fs.readFileSync(full, "utf8");
    const r = lintRules(parseRules(content), loadPolicy());
    fs.writeFileSync(full, fwWrite(content, fwMarkdown(r)));
    vault.cache = null;
    return { written: p, ...r };
  }
  const rules = parseRules(String(text || ""));
  return { parsed: rules, ...lintRules(rules, loadPolicy()) };
});
route("GET", /^\/api\/lint$/, () => lintVault(vault.scan(true), { msIds: indexIds() }));
// --- Mindeststandard
route("GET", /^\/api\/ms$/, (req, url) => {
  const idx = loadIndex();
  const q = url.searchParams.get("q");
  if (q) return { results: findRequirements(idx, q) };
  if (!idx) return { index: null };
  const notes = vault.scan();
  return { index: { builtAt: idx.builtAt, count: idx.count, byLevel: idx.byLevel, sources: idx.sources }, references: checkReferences(idx, config.cockpitDir, notes), coverage: msCoverage(idx, config.cockpitDir, notes) };
});
route("POST", /^\/api\/ms\/build$/, () => { const i = buildIndex(); return { count: i.count, byLevel: i.byLevel, sources: i.sources }; });
route("GET", /^\/api\/ms\/inspect$/, () => msInspect());
route("GET", /^\/api\/register$/, (req, url) => register.get(!!url.searchParams.get("refresh")));
route("POST", /^\/api\/task\/toggle$/, async (req) => {
  const { path: rel, line, text, done } = await readBody(req);
  if (!String(rel || "").endsWith(".md") || !Number.isInteger(line)) throw Object.assign(new Error("Ungültige Task-Angabe"), { status: 400 });
  return vault.toggleTask(String(rel), line, String(text || ""), done !== false);
});
const vaultSearch = new VaultSearch(config);
route("GET", /^\/api\/search$/, (req, url) => {
  const prefix = `${config.cockpitFolder}/`;
  return vaultSearch.search(String(url.searchParams.get("q") || "").slice(0, 500), { k: Math.min(30, Number(url.searchParams.get("k")) || 12) })
    .map((h) => ({ ...h, vaultPath: h.path, path: h.path.startsWith(prefix) ? h.path.slice(prefix.length) : null, excerpt: h.snippet }));
});
route("GET", /^\/api\/search\/info$/, () => vaultSearch.info());
route("GET", /^\/api\/note$/, (req, url) => {
  const rel = url.searchParams.get("path") || "";
  if (!rel.endsWith(".md")) throw Object.assign(new Error("Nur .md"), { status: 400 });
  return { path: rel, content: vault.read(rel) };
});
route("POST", /^\/api\/capture$/, async (req) => {
  const { text, kind } = await readBody(req);
  if (!text || !String(text).trim()) throw Object.assign(new Error("Text fehlt"), { status: 400 });
  return { path: vault.capture(String(text).slice(0, 20_000), kind) };
});
route("GET", /^\/api\/repos$/, (req, url) => repos.get(!!url.searchParams.get("refresh")));

// --- opencode-Jobs
route("GET", /^\/api\/commands$/, () => runner.listCommands().filter((c) => !c.hidden).map(({ template, ...c }) => c));

// --- Frag den Vault (nur lesend)
function contextPath(p) {
  if (!p) return null;
  const rel = String(p).replace(/\\/g, "/").replace(/^\/+/, "");
  if (rel.includes("..") || !rel.endsWith(".md")) throw Object.assign(new Error("Ungültiger Kontextpfad"), { status: 400 });
  if (fs.existsSync(path.join(config.cockpitDir, rel))) return `vault/${config.cockpitFolder}/${rel}`;
  if (fs.existsSync(path.join(config.vaultRoot, rel))) return `vault/${rel}`;
  throw Object.assign(new Error(`Kontextnotiz nicht gefunden: ${rel}`), { status: 404 });
}
route("POST", /^\/api\/ask$/, async (req) => {
  const { question, context, history = [] } = await readBody(req);
  const q = String(question || "").trim();
  if (!q) throw Object.assign(new Error("Frage fehlt"), { status: 400 });
  const ctx = contextPath(context);
  let hist = "";
  for (const t of [].concat(history).slice(-3)) hist += `\nFrage: ${String(t.q || "").slice(0, 500)}\nAntwort (gekürzt): ${String(t.a || "").slice(-1500)}\n`;
  let args = `Frage: ${q.slice(0, 2000)}`;
  if (ctx) args += `\n\nKontextnotiz (zuerst lesen): ${ctx}`;
  if (hist) args += `\n\nBisheriger Gesprächsverlauf (für Folgefragen):${hist}`;
  return runner.enqueue("ask", args.slice(0, 7900));
});
route("GET", /^\/api\/jobs$/, () => runner.list());
route("POST", /^\/api\/jobs$/, async (req) => { const { command, args } = await readBody(req); return runner.enqueue(String(command || ""), String(args || "")); });
route("GET", /^\/api\/jobs\/([0-9a-f-]{36})$/, (req, url, m) => { const j = runner.get(m[1]); if (!j) throw Object.assign(new Error("Job nicht gefunden"), { status: 404 }); if (j.status !== "running") vault.cache = null; return j; });
route("POST", /^\/api\/jobs\/([0-9a-f-]{36})\/resume$/, (req, url, m) => runner.resume(m[1]));
route("POST", /^\/api\/jobs\/([0-9a-f-]{36})\/cancel$/, (req, url, m) => ({ ok: runner.cancel(m[1]) }));
route("GET", /^\/api\/jobs\/([0-9a-f-]{36})\/diff$/, (req, url, m) => runner.diff(m[1]));
route("POST", /^\/api\/jobs\/([0-9a-f-]{36})\/revert$/, async (req, url, m) => { const r = await runner.revert(m[1]); vault.cache = null; return r; });

// --- KQL direkt
route("GET", /^\/api\/kql$/, (req, url) => kqlNote(url.searchParams.get("path") || ""));
route("GET", /^\/api\/kql\/tables$/, (req, url) => kql.tables(!!url.searchParams.get("refresh")));
route("POST", /^\/api\/kql\/run$/, async (req) => {
  const { path: rel, overrides = {}, engine, timespan } = await readBody(req);
  const note = kqlNote(String(rel || ""));
  const eng = engine === "hunting" && kql.huntingEnabled ? "hunting" : note.engine;
  if (timespan && !/^P(\d+D|T\d+H|\d+DT\d+H)$/.test(timespan)) throw Object.assign(new Error("Zeitraum im ISO-8601-Format, z. B. P7D oder PT12H"), { status: 400 });
  const query = applyParams(note.query, overrides);
  return { query, ...(await kql.execute({ query, engine: eng, timespan, notePath: note.path })) };
});

// --- Risk Assessments
route("GET", /^\/api\/assessments$/, () => ra.list());
route("POST", /^\/api\/assessments$/, async (req) => { const { title } = await readBody(req); return ra.create(title); });
route("GET", /^\/api\/assessments\/(RA-\d{4}-\d{3,})$/, (req, url, m) => ra.status(m[1]));
route("POST", /^\/api\/assessments\/(RA-\d{4}-\d{3,})\/extract$/, (req, url, m) => ra.extract(m[1]));
route("POST", /^\/api\/assessments\/(RA-\d{4}-\d{3,})\/run$/, async (req, url, m) => {
  const st = ra.status(m[1]);
  if (!st.inputFiles) throw Object.assign(new Error("Keine Eingangsdateien in input/"), { status: 400 });
  if (!st.extractCurrent) throw Object.assign(new Error("Extrakte fehlen oder sind veraltet – zuerst „Extrahieren“"), { status: 400 });
  const { hint = "" } = await readBody(req);
  return runner.enqueue("risk-assessment", `${m[1]} ${String(hint).slice(0, 2000)}`.trim());
});
route("GET", /^\/api\/assessments\/(RA-\d{4}-\d{3,})\/risks$/, (req, url, m) => ra.risks(m[1]));
route("POST", /^\/api\/assessments\/(RA-\d{4}-\d{3,})\/approve$/, async (req, url, m) => { const { approvals } = await readBody(req); return ra.approve(m[1], approvals || {}); });
route("POST", /^\/api\/assessments\/(RA-\d{4}-\d{3,})\/export$/, async (req, url, m) => {
  const { mode, dryRun = true, force = false } = await readBody(req);
  if (runner.busy && !dryRun) throw Object.assign(new Error("Es läuft gerade ein Job – bitte warten"), { status: 409 });
  return ra.exportRun(m[1], { mode, dryRun: dryRun !== false, force: force === true });
});
route("POST", /^\/api\/sources\/extract$/, () => ra.extractSources());
route("GET", /^\/api\/register\/inspect$/, () => ra.inspectRegister());

const server = http.createServer(async (req, res) => {
  try {
    if (!ALLOWED_HOSTS.has(req.headers.host || "")) return send(res, 421, { error: "Host nicht erlaubt" });
    const url = new URL(req.url, `http://${req.headers.host}`);
    const p = url.pathname;

    if (p.startsWith("/api/")) {
      // Token im Header (nie in der URL) – blockiert auch CSRF, da Custom-Header einen Preflight erzwingen
      if (!tokenOk(req.headers["x-cockpit-token"])) return send(res, 401, { error: "Token fehlt oder falsch – Dashboard über den Link aus dem Terminal öffnen" });
      for (const r of routes) {
        const m = p.match(r.re);
        if (m && r.method === req.method) return send(res, 200, await r.fn(req, url, m));
      }
      return send(res, 404, { error: "Unbekannter Endpunkt" });
    }

    if (req.method !== "GET") return send(res, 405, { error: "Methode nicht erlaubt" });
    const file = path.join(PUBLIC, p === "/" ? "index.html" : path.normalize(p).replace(/^([/\\])+/, ""));
    if (!file.startsWith(PUBLIC + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return send(res, 404, "Nicht gefunden", "text/plain");
    return send(res, 200, fs.readFileSync(file, "utf8"), MIME[path.extname(file)] || "text/plain");
  } catch (e) {
    const status = e.status || (/außerhalb|Ungültig|Unbekannt|zu lang|fehlt|nicht gefunden|setzen/.test(e.message) ? 400 : e.code === "ENOENT" ? 404 : 500);
    return send(res, status, { error: e.message, details: e.details || undefined });
  }
});

server.listen(PORT, HOST, () => {
  const link = `http://localhost:${PORT}/#t=${TOKEN.toString()}`;
  console.log(`Security Cockpit läuft.\n  Öffnen:  ${link}\n  Vault:   ${config.cockpitDir}`);
  register.get(true).then((r) => console.log(r.configured ? (r.error ? `  Register: FEHLER – ${r.error}` : `  Register: ${r.open} offene Risiken aus ${r.file}`) : "  Register: nicht konfiguriert (riskRegister.path)"));
  if (process.env.COCKPIT_OPEN === "1") {
    // Windows-Browser aus der WSL öffnen (Token im Fragment → wird nicht an Server/Proxy gesendet)
    import("node:child_process").then(({ spawn }) => spawn("cmd.exe", ["/c", "start", "", link.replace(/&/g, "^&")], { stdio: "ignore", detached: true }).on("error", () => {}).unref());
  }
});
