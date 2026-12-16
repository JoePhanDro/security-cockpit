// Führendes Risikoregister (Excel) lesen – beim Start und bei jeder Dateiänderung (mtime) neu.
import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { ROOT } from "./config.mjs";

const PY = process.env.COCKPIT_PYTHON || "python3";

export class RiskRegister {
  constructor(config) {
    const rr = config.riskRegister || {};
    this.file = rr.path || config.riskAssessment?.registerPath || null;
    this.mapping = path.join(ROOT, rr.mappingPath || "methodik/register-read.json");
    this.data = null;
    this.error = null;
    this.mtime = 0;
    this.loading = null;
  }

  get configured() {
    return !!this.file;
  }

  /** Liefert die gecachten Daten; liest neu, wenn sich Datei oder Mapping geändert haben. */
  async get(force = false) {
    if (!this.configured) return { configured: false };
    let mt = 0;
    try { mt = Math.max(fs.statSync(this.file).mtimeMs, fs.existsSync(this.mapping) ? fs.statSync(this.mapping).mtimeMs : 0); }
    catch (e) { this.error = `Register nicht erreichbar: ${e.message}`; return this.summary(); }
    if (!force && this.data && mt === this.mtime) return this.summary();
    if (!this.loading) {
      this.loading = new Promise((resolve) => {
        execFile(PY, [path.join(ROOT, "scripts", "register_read.py"), "--register", this.file, "--mapping", this.mapping],
          { timeout: 120_000, maxBuffer: 50_000_000 }, (err, stdout, stderr) => {
            let json = null;
            try { json = JSON.parse(stdout.trim().split("\n").pop()); } catch { /* */ }
            if (json && !json.error) { this.data = json; this.error = null; this.mtime = mt; this.loadedAt = new Date().toISOString(); }
            else this.error = json?.error || (stderr || err?.message || "Lesefehler").trim().slice(0, 500);
            this.loading = null;
            resolve();
          });
      });
    }
    await this.loading;
    return this.summary();
  }

  summary() {
    const today = new Date();
    const t = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
    const risks = (this.data?.risks || []).filter((r) => !r.closed);
    const byLevel = (key) => risks.reduce((acc, r) => { const l = r[key] || "unbewertet"; acc[l] = (acc[l] || 0) + 1; return acc; }, {});
    return {
      configured: true,
      file: this.file,
      error: this.error,
      loadedAt: this.loadedAt || null,
      sheet: this.data?.sheet || null,
      warnings: this.data?.warnings || [],
      hasResidualMatrix: !!this.data?.hasResidualMatrix,
      total: this.data?.count || 0,
      open: risks.length,
      residualByLevel: byLevel("residual_level"),
      inherentByLevel: byLevel("level"),
      hygiene: {
        reviewOverdue: risks.filter((r) => r.review_date && r.review_date < t).length,
        noOwner: risks.filter((r) => !r.owner || /^(offen|tbd|-)$/i.test(r.owner)).length,
        noResidual: risks.filter((r) => r.residual_score == null && !r.residual_level).length,
      },
      risks,
    };
  }
}
