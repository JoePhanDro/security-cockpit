// Posture-Feed aus Defender for Cloud über Azure Resource Graph (az graph query, nur lesend).
// Snapshots je Tag unter Cockpit/80-Cloud/posture/YYYY-MM-DD.json → Trend und Delta ohne erneute Abfrage.
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";

const Q_SCORE = `securityresources
| where type == 'microsoft.security/securescores'
| extend pct = todouble(properties.score.percentage), cur = todouble(properties.score.current), mx = todouble(properties.score.max)
| project subscriptionId, pct, cur, mx`;

// AWS/GCP-Ressourcen aus den Defender-Connectoren: Account-ID aus den resourceDetails (ARN) extrahieren
const Q_COUNTS = `securityresources
| where type == 'microsoft.security/assessments'
| where tostring(properties.status.code) == 'Unhealthy'
| extend sev = tostring(properties.metadata.severity), env = tostring(properties.resourceDetails.Source)
| extend scope = case(env =~ 'Aws', strcat('aws:', extract(@'(\\d{12})', 1, tostring(properties.resourceDetails))),
                      env =~ 'Gcp', 'gcp', strcat('azure:', subscriptionId))
| summarize n = count() by scope, sev`;

const Q_TOP = `securityresources
| where type == 'microsoft.security/assessments'
| where tostring(properties.status.code) == 'Unhealthy'
| extend sev = tostring(properties.metadata.severity)
| where sev in ('High', 'Critical')
| summarize resources = count() by name = tostring(properties.displayName), sev
| top 15 by resources desc`;

function az(args, timeoutMs = 180_000) {
  return new Promise((resolve, reject) => {
    const child = spawn("az", args, { stdio: ["ignore", "pipe", "pipe"] });
    let out = "", err = "";
    const t = setTimeout(() => { child.kill("SIGTERM"); reject(new Error("az graph query: Zeitüberschreitung")); }, timeoutMs);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (e) => { clearTimeout(t); reject(new Error(`az: ${e.message}`)); });
    child.on("close", (code) => {
      clearTimeout(t);
      if (code !== 0) {
        if (/graph.*not in|extension/i.test(err)) return reject(new Error("az kennt 'graph query' nicht – 'az extension add --name resource-graph'"));
        if (/az login|AADSTS|expired/i.test(err)) return reject(new Error("az-Anmeldung abgelaufen – im Terminal 'az login'"));
        return reject(new Error(err.trim().slice(0, 500) || `Exit ${code}`));
      }
      try { const j = JSON.parse(out || "[]"); resolve(Array.isArray(j) ? j : j.data || []); }
      catch (e) { reject(new Error(`Antwort nicht lesbar: ${e.message}`)); }
    });
  });
}

export const graph = (q) => az(["graph", "query", "-q", q.replace(/\n/g, " "), "--first", "1000", "-o", "json"]);
const SEVS = ["Critical", "High", "Medium", "Low"];

export class Posture {
  constructor(config) {
    this.config = config;
    this.p = config.posture || {};
    this.dir = path.join(config.cockpitDir, "80-Cloud", "posture");
    this.running = null;
    this.lastError = null;
  }

  get enabled() { return this.p.enabled !== false; }

  snapshots() {
    try { return fs.readdirSync(this.dir).filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort(); } catch { return []; }
  }

  load(file) {
    try { return JSON.parse(fs.readFileSync(path.join(this.dir, file), "utf8")); } catch { return null; }
  }

  async fetch() {
    if (this.running) return this.running;
    this.running = (async () => {
      try {
        const [scores, counts, top] = await Promise.all([graph(Q_SCORE), graph(Q_COUNTS), graph(Q_TOP)]);
        const scopes = {};
        for (const r of counts) {
          const s = (scopes[r.scope] ||= { scope: r.scope, Critical: 0, High: 0, Medium: 0, Low: 0 });
          if (SEVS.includes(r.sev)) s[r.sev] += Number(r.n) || 0;
        }
        for (const sc of scores) {
          const s = (scopes[`azure:${sc.subscriptionId}`] ||= { scope: `azure:${sc.subscriptionId}`, Critical: 0, High: 0, Medium: 0, Low: 0 });
          s.secureScore = sc.pct != null ? Math.round(sc.pct * 1000) / 10 : null;
        }
        const totals = Object.fromEntries(SEVS.map((k) => [k, Object.values(scopes).reduce((a, s) => a + (s[k] || 0), 0)]));
        const withScore = Object.values(scopes).filter((s) => s.secureScore != null);
        const snap = {
          at: new Date().toISOString(), totals, scopes: Object.values(scopes),
          secureScoreAvg: withScore.length ? Math.round(withScore.reduce((a, s) => a + s.secureScore, 0) / withScore.length * 10) / 10 : null,
          top: top.map((t) => ({ name: t.name, sev: t.sev, resources: Number(t.resources) || 0 })),
        };
        fs.mkdirSync(this.dir, { recursive: true });
        const d = new Date();
        const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
        fs.writeFileSync(path.join(this.dir, `${day}.json`), JSON.stringify(snap, null, 1));
        this.lastError = null;
        return snap;
      } catch (e) {
        this.lastError = e.message;
        throw e;
      } finally {
        this.running = null;
      }
    })();
    return this.running;
  }

  /** Auto-Refresh, wenn der letzte Snapshot älter als refreshHours ist (im Hintergrund). */
  maybeRefresh() {
    if (!this.enabled) return;
    const files = this.snapshots();
    const last = files.length ? this.load(files[files.length - 1]) : null;
    const age = last ? Date.now() - Date.parse(last.at) : Infinity;
    if (age > (this.p.refreshHours || 12) * 3600_000) this.fetch().catch(() => {});
  }

  async summary() {
    if (!this.enabled) return { enabled: false };
    this.maybeRefresh();
    const files = this.snapshots();
    if (!files.length) return { enabled: true, latest: null, loading: !!this.running, error: this.lastError };
    const latest = this.load(files[files.length - 1]);
    const prev = files.length > 1 ? this.load(files[files.length - 2]) : null;
    const hc = (s) => (s?.totals?.High || 0) + (s?.totals?.Critical || 0);
    const trend = files.slice(-30).map((f) => { const s = this.load(f); return s && { date: f.slice(0, 10), high: hc(s), medium: s.totals.Medium || 0, score: s.secureScoreAvg }; }).filter(Boolean);
    return {
      enabled: true, loading: !!this.running, error: this.lastError, latest,
      previousAt: prev?.at || null,
      delta: prev ? { high: hc(latest) - hc(prev), medium: (latest.totals.Medium || 0) - (prev.totals.Medium || 0), score: latest.secureScoreAvg != null && prev.secureScoreAvg != null ? Math.round((latest.secureScoreAvg - prev.secureScoreAvg) * 10) / 10 : null } : null,
      trend,
    };
  }
}
