// Deterministische Kennzahlen für den Monatsbericht (das LLM formuliert nur).
import fs from "node:fs";
import path from "node:path";
import { Vault, toDateStr } from "./vault.mjs";
import { RiskRegister } from "./register.mjs";
import { Posture } from "./posture.mjs";
import { Assessments } from "./assessments.mjs";

export async function reportData(config, month) {
  const m = month || new Date().toISOString().slice(0, 7);
  if (!/^\d{4}-\d{2}$/.test(m)) throw new Error("Monat im Format YYYY-MM");
  const inMonth = (d) => d && String(d).slice(0, 7) === m;
  const vault = new Vault(config);
  const notes = vault.scan(true);
  const byType = (t) => notes.filter((n) => n.type === t);

  const incidents = byType("incident").map((n) => ({ id: n.fm.id, title: n.title, severity: n.fm.severity, status: n.fm.status, detected: toDateStr(n.fm.detected), reporting: n.fm.reporting, path: n.path }));
  const today = new Date().toISOString().slice(0, 10);
  const in60 = new Date(Date.now() + 60 * 864e5).toISOString().slice(0, 10);
  const exceptions = byType("exception").map((n) => ({ id: n.fm.id, title: n.title, status: n.fm.status, validUntil: toDateStr(n.fm.valid_until), requirement: n.fm.requirement }));
  const reg = await new RiskRegister(config).get(true);

  const post = new Posture(config);
  const snaps = post.snapshots().filter((f) => f.startsWith(m));
  const first = snaps.length ? post.load(snaps[0]) : null, last = snaps.length ? post.load(snaps[snaps.length - 1]) : null;
  const hc = (s) => (s?.totals?.High || 0) + (s?.totals?.Critical || 0);

  let jobs = 0;
  try { jobs = fs.readdirSync(path.join(config.cockpitDir, "_Logs", "jobs")).filter((f) => f.startsWith(m)).length; } catch { /* */ }

  return {
    month: m,
    generatedAt: new Date().toISOString(),
    register: reg.configured && !reg.error ? { open: reg.open, residualByLevel: reg.residualByLevel, hygiene: reg.hygiene,
      reviewsDueThisMonth: reg.risks.filter((r) => inMonth(r.review_date)).map((r) => r.id),
      topResidual: [...reg.risks].sort((a, b) => (b.residual_score ?? -1) - (a.residual_score ?? -1)).slice(0, 5).map((r) => ({ id: r.id, title: r.title, residual: r.residual_score, level: r.residual_level, owner: r.owner })) }
      : { error: reg.error || "nicht konfiguriert" },
    incidents: { inMonth: incidents.filter((i) => inMonth(i.detected)), open: incidents.filter((i) => i.status !== "closed").length },
    assessments: new Assessments(config).list().map((a) => ({ id: a.id, title: a.title, status: a.status, risks: a.risks, approved: a.approved, exported: a.exported })),
    exceptions: { active: exceptions.filter((e) => e.status === "genehmigt").length, expiring60d: exceptions.filter((e) => e.validUntil && e.validUntil >= today && e.validUntil <= in60), expired: exceptions.filter((e) => e.validUntil && e.validUntil < today && !["expired", "revoked"].includes(e.status)) },
    threatModels: byType("threatmodel").map((n) => ({ system: n.fm.system, status: n.fm.status, updated: new Date(n.mtime).toISOString().slice(0, 10) })).filter((t) => inMonth(t.updated)),
    kql: { total: byType("kql").length, byStatus: byType("kql").reduce((a, n) => { a[n.fm.status || "draft"] = (a[n.fm.status || "draft"] || 0) + 1; return a; }, {}) },
    posture: first ? { from: first.at, to: last.at, highCriticalStart: hc(first), highCriticalEnd: hc(last), secureScoreStart: first.secureScoreAvg, secureScoreEnd: last.secureScoreAvg, top: last.top.slice(0, 5) } : null,
    cockpitJobs: jobs,
  };
}
