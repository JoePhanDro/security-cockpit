#!/usr/bin/env node
// CLI für Skripte, cron und opencode:
//   node dashboard/cli.mjs deadlines [--summary|--json]
//   node dashboard/cli.mjs kql <datei.md|datei.kql|-> [--timespan P7D] [--set name=wert …] [--json]
//   node dashboard/cli.mjs kql-tables          (Tabellen mit Daten im Workspace, letzte 30 Tage)
//   node dashboard/cli.mjs register [--json]   (führendes Excel-Risikoregister, nur lesend)
//   node dashboard/cli.mjs posture [--refresh] (Defender-for-Cloud-Posture via az graph query)
//   node dashboard/cli.mjs report-data [--month YYYY-MM]   (Kennzahlen für den Monatsbericht)
//   node dashboard/cli.mjs widget-fields | widget-check     (Felder für Widgets / Vorschläge validieren)
//   node dashboard/cli.mjs lint [datei …] [--json]          (Notizen gegen Schema prüfen; Exit 1 bei Fehlern)
//   node dashboard/cli.mjs iocs <datei|-> [--json] [--write] [--private]   (IOCs extrahieren/defangen; --write: ins Incident-Frontmatter)
//   node dashboard/cli.mjs kql-suggest <incident.md>         (passende KQL-Queries mit befüllten Parametern)
//   node dashboard/cli.mjs fw-lint <change.md|regeln.csv|-> [--json] [--write] [--policy datei]   (Firewall-Regeln prüfen)
//   node dashboard/cli.mjs tm-check <TM.md> [--json] · tm-export <TM.md> [--out f] [--force] · mitre-coverage [--json]
//   node dashboard/cli.mjs ms-index [--inspect] · ms-find <text|ID> · ms-check · ms-coverage [--json]   (Mindeststandard)
//   node dashboard/cli.mjs doctor [--quick] [--json]                        (Umgebungsdiagnose mit Abhilfen)
//   node dashboard/cli.mjs ra-prepare|ra-map <RA-…>, ra-chunk <RA-…> <ausschnitt-id>  (RA Map-Reduce mit Cache)
//   node dashboard/cli.mjs search "<begriffe>" [-k 8] [--type risk] [--path …] [--json]   (BM25-Index über den Vault)
//   node dashboard/cli.mjs retro-stats [--days 14] [--json]                (Kennzahlen aus Job-Logs + Git)
//   node dashboard/cli.mjs cloud-check list | run <id|all> | show <id>   (feste Resource-Graph-Checks, nur lesend)
//   node dashboard/cli.mjs new <typ> --title "…" [--id ID] [--name kurz] [--set feld=wert …]   (Notiz-Gerüst aus Vorlage)
import fs from "node:fs";
import { loadConfig } from "./lib/config.mjs";
import { Vault, parseNote } from "./lib/vault.mjs";
import { KqlEngine, extractQuery, applyParams, toMarkdown } from "./lib/kql.mjs";

const argv = process.argv.slice(2);
const cmd = argv.shift();
if (cmd === "doctor") {
  // Diagnose muss auch ohne gültige Konfiguration laufen
  const { diagnose, toText } = await import("./lib/doctor.mjs");
  let cfg = null, configError = null;
  try { cfg = loadConfig(); } catch (e) { configError = e.message; }
  const r = await diagnose(cfg, { quick: argv.includes("--quick"), configError });
  console.log(argv.includes("--json") ? JSON.stringify(r, null, 2) : toText(r));
  process.exit(r.ok ? 0 : 1);
}
const config = loadConfig();

function opt(name) {
  const i = argv.indexOf(name);
  if (i === -1) return null;
  const v = argv[i + 1];
  argv.splice(i, 2);
  return v;
}

if (cmd === "deadlines") {
  const d = new Vault(config).deadlines();
  const flag = argv[0];
  if (flag === "--json") console.log(JSON.stringify(d, null, 2));
  else if (flag === "--summary") {
    const n = d.overdue.length + d.dueToday.length;
    if (n) console.log(`${d.overdue.length} überfällig, ${d.dueToday.length} heute fällig\n${[...d.overdue, ...d.dueToday].slice(0, 3).map((i) => `• ${i.text}`).join("\n")}`);
  } else {
    for (const [label, list] of [["Überfällig", d.overdue], ["Heute", d.dueToday], ["7 Tage", d.next7], ["30 Tage", d.next30]]) {
      console.log(`\n## ${label} (${list.length})`);
      for (const i of list) console.log(`${i.date}  ${i.kind.padEnd(6)} ${i.text}  [${i.path}]`);
    }
  }
} else if (cmd === "report-data") {
  const { reportData } = await import("./lib/report.mjs");
  console.log(JSON.stringify(await reportData(config, opt("--month")), null, 2));
} else if (cmd === "posture") {
  const { Posture } = await import("./lib/posture.mjs");
  const p = new Posture(config);
  try { if (argv.includes("--refresh")) await p.fetch(); console.log(JSON.stringify(await p.summary(), null, 2)); }
  catch (e) { console.error(`Fehler: ${e.message}`); process.exit(1); }
} else if (cmd === "widget-fields") {
  const { Widgets } = await import("./lib/widgets.mjs");
  const { RiskRegister } = await import("./lib/register.mjs");
  const { Posture } = await import("./lib/posture.mjs");
  const ctx = { notes: new Vault(config).scan(true), register: await new RiskRegister(config).get(), posture: await new Posture(config).summary().catch(() => null) };
  console.log(JSON.stringify(new Widgets(config).fields(ctx), null, 2));
} else if (cmd === "widget-check") {
  const { Widgets } = await import("./lib/widgets.mjs");
  const ps = new Widgets(config).proposals();
  for (const p of ps) console.log(`${p.file}: ${p.errors.length ? "UNGÜLTIG – " + p.errors.join("; ") : "ok"}`);
  if (ps.some((p) => p.errors.length)) process.exit(1);
} else if (cmd === "new") {
  const { scaffold, parseSetValue } = await import("./lib/scaffold.mjs");
  const type = argv.shift();
  const title = opt("--title"), id = opt("--id"), name = opt("--name");
  const set = {};
  let kv;
  while ((kv = opt("--set"))) { const i = kv.indexOf("="); if (i > 0) set[kv.slice(0, i)] = parseSetValue(kv.slice(i + 1)); }
  try { console.log(JSON.stringify(scaffold(config.cockpitDir, type, { title, id, name, set }))); }
  catch (e) { console.error(`Fehler: ${e.message}`); process.exit(e.exists ? 3 : 1); }
} else if (cmd === "iocs" || cmd === "kql-suggest") {
  const { extractIocs, toFrontmatter } = await import("./lib/ioc.mjs");
  const { incidentIocs, writeIocs } = await import("./lib/incidents.mjs");
  const src = argv.find((a) => !a.startsWith("--"));
  if (!src) { console.error("Datei oder - angeben"); process.exit(2); }
  const vault = new Vault(config);
  const rel = src === "-" ? null : src.replace(/^vault\//, "").replace(new RegExp(`^${config.cockpitFolder}/`), "");
  if (rel && /^55-Incidents\//.test(rel)) {
    const r = incidentIocs(vault, rel, { includePrivate: argv.includes("--private") });
    if (cmd === "iocs" && argv.includes("--write")) {
      const w = writeIocs(vault, rel, toFrontmatter(r.iocs.filter((i) => !i.inFrontmatter)));
      console.log(JSON.stringify(w, null, 2));
    } else if (cmd === "kql-suggest" || argv.includes("--json")) console.log(JSON.stringify(cmd === "kql-suggest" ? r.suggestions : r.iocs, null, 2));
    else for (const i of r.iocs) console.log(`${i.inFrontmatter ? "✔" : "+"} ${i.type.padEnd(7)} ${i.defanged}${i.note ? `  (${i.note})` : ""}`);
  } else {
    const text = src === "-" ? fs.readFileSync(0, "utf8") : fs.readFileSync(src, "utf8");
    const list = extractIocs(text, { includePrivate: argv.includes("--private") });
    if (argv.includes("--json")) console.log(JSON.stringify(list, null, 2));
    else for (const i of list) console.log(`${i.type.padEnd(7)} ${i.defanged}${i.note ? `  (${i.note})` : ""}`);
  }
} else if (cmd === "fw-lint") {
  const { loadPolicy, parseRules, lintRules, toMarkdown, writeIntoNote } = await import("./lib/firewall.mjs");
  const src = argv.find((a) => !a.startsWith("--"));
  if (!src) { console.error("Change-Notiz, CSV oder - angeben"); process.exit(2); }
  const text = src === "-" ? fs.readFileSync(0, "utf8") : fs.readFileSync(src, "utf8");
  const policyFile = opt("--policy");
  const r = lintRules(parseRules(text), policyFile ? loadPolicy(policyFile) : loadPolicy());
  if (argv.includes("--write") && src !== "-") { fs.writeFileSync(src, writeIntoNote(text, toMarkdown(r))); console.error(`Prüfung in ${src} geschrieben`); }
  if (argv.includes("--json")) console.log(JSON.stringify(r, null, 2));
  else console.log(toMarkdown(r).replace(/<!--.*?-->\n?/g, ""));
  process.exit(r.verdict === "blockiert" ? 1 : 0);
} else if (cmd === "tm-check" || cmd === "tm-export") {
  const { parseThreatModel, checkThreatModel, toTmBom } = await import("./lib/threatmodel.mjs");
  const src = argv.find((a) => !a.startsWith("--"));
  if (!src) { console.error("TM-Notiz angeben"); process.exit(2); }
  const m = parseThreatModel(fs.readFileSync(src, "utf8"));
  const c = checkThreatModel(m);
  if (cmd === "tm-check") {
    if (argv.includes("--json")) console.log(JSON.stringify(c, null, 2));
    else {
      for (const i of c.issues) console.log(`${i.level === "error" ? "✘" : "⚠"} ${i.where}: ${i.msg}`);
      console.log(`\n${c.stats.elements} Elemente · ${c.stats.flows} Flüsse (${c.stats.boundaryFlows} über TB) · ${c.stats.threats} Threats · ${c.stats.controls} Controls · ${c.errors} Fehler · ${c.warnings} Warnungen`);
      if (c.riskCandidates.length) console.log(`Risiko-Kandidaten (L×K ≥ 10 ohne Control): ${c.riskCandidates.map((r) => `${r.id} (${r.score})`).join(", ")}`);
    }
    process.exit(c.errors ? 1 : 0);
  }
  if (c.errors && !argv.includes("--force")) { console.error(`Export abgebrochen: ${c.errors} Fehler im Threat Model (tm-check)`); process.exit(1); }
  const { bom, problems } = toTmBom(m);
  if (problems.length) { console.error(`TM-BOM ungültig:\n${problems.join("\n")}`); process.exit(1); }
  const out = opt("--out") || src.replace(/\.md$/, ".cdx.json");
  fs.writeFileSync(out, JSON.stringify(bom, null, 2));
  console.log(JSON.stringify({ written: out, threats: bom.threats.length, controls: bom.controls.length }));
} else if (cmd === "mitre-coverage") {
  const { parseThreatModel, mitreCoverage } = await import("./lib/threatmodel.mjs");
  const vault = new Vault(config);
  const notes = vault.scan(true);
  const models = notes.filter((n) => n.type === "threatmodel").map((n) => ({ path: n.path, ...parseThreatModel(vault.read(n.path)) }));
  const r = mitreCoverage(models, notes.filter((n) => n.type === "kql"));
  if (argv.includes("--json")) console.log(JSON.stringify(r, null, 2));
  else {
    console.log(`${r.techniques} Techniken aus Threat Models · ${r.covered} abgedeckt · ${r.draft} nur Entwurf · ${r.partial} teilweise (Haupttechnik) · ${r.gaps} Lücken\n`);
    console.log("| Technik | Abdeckung | Threats | Queries |\n|---|---|---|---|");
    for (const x of r.rows) console.log(`| ${x.technique} | ${x.coverage} | ${x.threats.map((t) => `${t.system}/${t.threat}`).join(", ")} | ${[...x.queries, ...x.parentQueries].map((q) => `${q.title} (${q.status})`).join(", ")} |`);
  }
} else if (cmd?.startsWith("ms-")) {
  const ms = await import("./lib/mindeststandard.mjs");
  const json = argv.includes("--json");
  if (cmd === "ms-index") {
    if (argv.includes("--inspect")) console.log(JSON.stringify(ms.inspect(), null, 2));
    else { const i = ms.buildIndex(); console.log(`${i.count} Anforderungen indiziert aus ${i.sources.join(", ")} · ${Object.entries(i.byLevel).map(([k, v]) => `${v} ${k}`).join(" · ")}`); }
  } else {
    const idx = ms.loadIndex();
    if (!idx) { console.error("Kein Index – erst: node dashboard/cli.mjs ms-index"); process.exit(1); }
    if (cmd === "ms-find") {
      const r = ms.findRequirements(idx, argv.filter((a) => !a.startsWith("--")).join(" "));
      if (json) console.log(JSON.stringify(r, null, 2));
      else for (const x of r) console.log(`${x.id} [${x.level || "–"}] ${x.title}  (S. ${x.page ?? "?"})\n   ${x.text.slice(0, 200)}`);
    } else if (cmd === "ms-check") {
      const r = ms.checkReferences(idx, config.cockpitDir, new Vault(config).scan(true));
      if (json) console.log(JSON.stringify(r, null, 2));
      else { for (const u of r.unknown) console.log(`✘ ${u.where}: „${u.ref}“ (${u.kind}) nicht im Index`); console.log(`${r.total} Referenzen geprüft · ${r.unknown.length} unbekannt`); }
      process.exit(r.unknown.length ? 1 : 0);
    } else if (cmd === "ms-coverage") {
      const r = ms.coverage(idx, config.cockpitDir, new Vault(config).scan(true));
      if (json) console.log(JSON.stringify(r, null, 2));
      else {
        console.log(`| Ref | Anforderung | ${r.projects.map((p) => p.name).join(" | ")} |\n|---|---|${r.projects.map(() => "---").join("|")}|`);
        for (const x of r.rows) console.log(`| ${x.id}${x.known ? "" : " ⚠"} | ${x.title || ""} | ${r.projects.map((p) => x.cells[p.name] || "").join(" | ")} |`);
      }
    } else { console.error(`Unbekannt: ${cmd}`); process.exit(2); }
  }
} else if (cmd === "ra-prepare" || cmd === "ra-chunk" || cmd === "ra-map") {
  const ram = await import("./lib/ramap.mjs");
  const id = argv[0];
  if (!/^RA-\d{4}-\d{3,}$/.test(id || "")) { console.error(`${cmd} <RA-YYYY-NNN>${cmd === "ra-chunk" ? " <ausschnitt-id>" : ""}`); process.exit(2); }
  if (cmd === "ra-chunk") {
    const c = ram.chunkById(config, id, argv[1]);
    if (!c) { console.error(`Ausschnitt ${argv[1]} nicht gefunden – IDs stehen in _extract/_feststellungen.md bzw. ra-prepare`); process.exit(1); }
    console.log(`# ${c.source} · ${c.id}${c.pages ? ` (${c.pages})` : ""}\n\n${c.text}`);
  } else if (cmd === "ra-prepare") {
    const p = ram.planAssessment(config, id);
    const rows = p.docs.map((d) => ({ source: d.source, chars: d.chars, mode: d.verbatim ? "Wortlaut" : `${d.chunks.length} Ausschnitte, ${d.chunks.filter((c) => c.cached).length} im Cache`, chunks: d.chunks.map(({ text, ...c }) => c) }));
    const todo = p.docs.reduce((a, d) => a + d.chunks.filter((c) => !c.cached).length, 0);
    if (argv.includes("--json")) console.log(JSON.stringify({ docs: rows, todo, fullTokens: ram.estTokens(p.fullChars) }, null, 2));
    else {
      for (const r of rows) console.log(`${r.source}  (${r.chars} Zeichen ≈ ${ram.estTokens(r.chars)} Tokens) → ${r.mode}`);
      console.log(`\nVolltext gesamt ≈ ${ram.estTokens(p.fullChars)} Tokens · noch zu kartieren: ${todo} Ausschnitt(e)`);
    }
  } else {
    const { Runner } = await import("./lib/runner.mjs");
    const r = await ram.mapAssessment(new Runner(config), config, id, { log: (t) => console.log(t) });
    console.log(`\n${r.rel}: ${r.mapped} neu, ${r.cached} aus Cache, ${r.failed} fehlgeschlagen · Volltext ≈ ${r.fullTokens}, Feststellungen ≈ ${r.findingTokens} Tokens`);
    process.exit(r.failed ? 1 : 0);
  }
} else if (cmd === "search") {
  const { VaultSearch, formatHits } = await import("./lib/search.mjs");
  const vs = new VaultSearch(config);
  if (argv.includes("--rebuild")) { try { fs.unlinkSync(vs.file); } catch { /* */ } }
  if (argv.includes("--info")) { console.log(JSON.stringify(vs.info(), null, 2)); process.exit(0); }
  const k = Number(flag("-k")) || 8;
  const type = flag("--type");
  const prefix = flag("--path");
  const json = argv.includes("--json");
  const q = argv.filter((x) => !x.startsWith("--")).join(" ");
  if (!q) { console.error('search "<suchbegriffe>" [-k 8] [--type risk] [--path Cockpit/60-Risks] [--json] [--rebuild] [--info]'); process.exit(2); }
  const hits = vs.search(q, { k, type, prefix });
  console.log(json ? JSON.stringify(hits, null, 2) : hits.length ? formatHits(hits) : "Keine Treffer.");
} else if (cmd === "retro-stats") {
  const { retroStats, toMarkdown } = await import("./lib/retro.mjs");
  const i = argv.indexOf("--days");
  const days = i >= 0 ? Math.max(1, Number(argv[i + 1]) || 14) : 14;
  const s = await retroStats(config, { days });
  console.log(argv.includes("--json") ? JSON.stringify(s, null, 2) : toMarkdown(s));
} else if (cmd === "cloud-check") {
  const { CloudChecks } = await import("./lib/cloudchecks.mjs");
  const cc = new CloudChecks(config);
  const sub = argv.shift();
  if (sub === "list" || !sub) {
    for (const c of cc.list()) console.log(`${c.errors.length ? "✘" : " "} ${c.id.padEnd(28)} ${c.severity.padEnd(8)} ${c.title}${c.last ? `  [zuletzt: ${c.last.error ? "Fehler" : c.last.count + " Treffer"}, ${c.last.at.slice(0, 10)}]` : ""}`);
  } else if (sub === "run") {
    const id = argv.find((a) => !a.startsWith("--")) || "all";
    const r = await cc.run(id);
    for (const x of r) console.log(`${x.error ? "✘" : "✔"} ${x.id}: ${x.error || `${x.count} Treffer`}`);
    console.log(`\nErgebnisse: vault/${config.cockpitFolder}/80-Cloud/checks/<id>.md`);
    process.exit(r.some((x) => x.error) ? 1 : 0);
  } else if (sub === "show") {
    const r = cc.result(argv[0]);
    console.log(argv.includes("--json") ? JSON.stringify(r, null, 2) : `${r.title} (${r.severity})\n${r.description}\nEmpfehlung: ${r.remediation}\n\n${r.query}\n\nLetzter Lauf: ${r.last ? `${r.last.at} · ${r.last.error || r.last.count + " Treffer"}` : "–"}`);
  } else { console.error("cloud-check list | run <id|all> | show <id> [--json]"); process.exit(2); }
} else if (cmd === "lint") {
  const { lintVault } = await import("./lib/schema.mjs");
  const files = argv.filter((a) => !a.startsWith("--")).map((f) => f.replace(/^vault\//, "").replace(new RegExp(`^${config.cockpitFolder}/`), ""));
  const { indexIds } = await import("./lib/mindeststandard.mjs");
  const r = lintVault(new Vault(config).scan(true), { only: files.length ? files : null, msIds: indexIds() });
  if (argv.includes("--json")) console.log(JSON.stringify(r, null, 2));
  else {
    for (const i of r.issues) console.log(`${i.level === "error" ? "✘" : "⚠"} ${i.path}: ${i.msg}`);
    console.log(`\n${r.checked} Notizen geprüft · ${r.errors} Fehler · ${r.warnings} Warnungen`);
  }
  process.exit(r.errors ? 1 : 0);
} else if (cmd === "register") {
  const { RiskRegister } = await import("./lib/register.mjs");
  const r = await new RiskRegister(config).get(true);
  if (!r.configured || r.error) { console.error(r.error || "riskRegister.path nicht gesetzt"); process.exit(1); }
  if (argv.includes("--json")) console.log(JSON.stringify(r.risks, null, 2));
  else {
    console.log(`_${r.open} offene Risiken · ${r.file} · Blatt ${r.sheet}_\n`);
    console.log("| ID | Titel | System | L×K | Niveau | Rest | Restniveau | Behandlung | Owner | Review |\n|---|---|---|---|---|---|---|---|---|---|");
    for (const x of r.risks) console.log(`| ${x.id} | ${(x.title || "").replace(/\|/g, "/")} | ${x.system || ""} | ${x.likelihood ?? "?"}×${x.consequence ?? "?"} | ${x.level || ""} | ${x.residual_score ?? ""}${x.residual_computed ? "*" : ""} | ${x.residual_level || ""} | ${x.treatment || ""} | ${x.owner || ""} | ${x.review_date || ""} |`);
    if (r.risks.some((x) => x.residual_computed)) console.log("\n\* berechnet aus Wahrscheinlichkeit × Auswirkung (Formelwert fehlte)");
  }
} else if (cmd === "kql-tables") {
  try {
    const r = await new KqlEngine(config).tables(true);
    console.log("| Tabelle | MB (30 T) | zuletzt |\n|---|---|---|\n" + r.tables.map((t) => `| ${t.name} | ${t.mb} | ${String(t.lastSeen).slice(0, 10)} |`).join("\n"));
  } catch (e) { console.error(`Fehler: ${e.message}`); process.exit(1); }
} else if (cmd === "kql") {
  const engine = opt("--engine");
  const timespan = opt("--timespan");
  const overrides = {};
  let s;
  while ((s = opt("--set"))) { const i = s.indexOf("="); if (i > 0) overrides[s.slice(0, i)] = s.slice(i + 1); }
  const json = argv.includes("--json");
  const src = argv.find((a) => !a.startsWith("--"));
  if (!src) { console.error("Query-Datei angeben"); process.exit(2); }
  const text = src === "-" ? fs.readFileSync(0, "utf8") : fs.readFileSync(src, "utf8");
  const { fm } = parseNote(text);
  const k = new KqlEngine(config);
  const query = applyParams(extractQuery(text), overrides);
  try {
    const r = await k.execute({ query, engine: engine || k.engineFor(fm), timespan });
    if (json) console.log(JSON.stringify(r, null, 2));
    else console.log(`_${r.total} Zeilen · ${r.engine} · ${r.timespan} · ${r.ms} ms_\n\n${toMarkdown(r, 50)}`);
  } catch (e) {
    console.error(`Fehler: ${e.message}`);
    process.exit(1);
  }
} else {
  console.log("Verwendung:\n  node dashboard/cli.mjs deadlines [--summary|--json]\n  node dashboard/cli.mjs kql <datei|-> [--engine hunting|loganalytics] [--timespan P7D] [--set name=wert] [--json]");
  process.exit(cmd ? 1 : 0);
}
