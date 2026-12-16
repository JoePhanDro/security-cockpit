// Git-Snapshots des Cockpit-Ordners: vor/nach jedem Job, Diff und Rückgängig.
import { execFile } from "node:child_process";

const IDENT = ["-c", "user.name=Security Cockpit", "-c", "user.email=cockpit@localhost", "-c", "core.quotepath=false"];

export class VaultGit {
  constructor(config) {
    this.root = config.vaultRoot;
    this.scope = config.cockpitFolder; // nur dieser Pfad wird committet
  }

  run(args, { allowFail = false, maxBuffer = 20_000_000 } = {}) {
    return new Promise((resolve, reject) => {
      execFile("git", ["-C", this.root, ...IDENT, ...args], { maxBuffer, timeout: 120_000 }, (err, stdout, stderr) => {
        if (err && !allowFail) return reject(new Error((stderr || err.message).trim()));
        resolve({ ok: !err, stdout: stdout.toString(), stderr: stderr.toString() });
      });
    });
  }

  async available() {
    const r = await this.run(["rev-parse", "--is-inside-work-tree"], { allowFail: true });
    return r.ok && r.stdout.trim() === "true";
  }

  async head() {
    const r = await this.run(["rev-parse", "HEAD"], { allowFail: true });
    return r.ok ? r.stdout.trim() : null;
  }

  /** Committet Änderungen im Cockpit-Ordner (falls vorhanden) und liefert den aktuellen HEAD. */
  async snapshot(message) {
    const st = await this.run(["status", "--porcelain", "--", this.scope]);
    if (st.stdout.trim()) {
      await this.run(["add", "-A", "--", this.scope]);
      await this.run(["commit", "--no-verify", "-q", "-m", message, "--", this.scope]);
    }
    return this.head();
  }

  async diff(from, to, { excludeLogs = true } = {}) {
    if (!to || from === to) return { files: [], stat: "", patch: "" };
    const range = from ? [from, to] : [to + "^!"];
    const spec = excludeLogs ? [this.scope, `:(exclude)${this.scope}/_Logs`] : [this.scope];
    const [ns, stat, patch] = await Promise.all([
      this.run(["diff", "--name-status", ...range, "--", ...spec]),
      this.run(["diff", "--stat", ...range, "--", ...spec]),
      this.run(["diff", "--no-color", ...range, "--", ...spec]),
    ]);
    const files = ns.stdout.trim().split("\n").filter(Boolean).map((l) => {
      const [status, ...p] = l.split("\t");
      return { status, path: p.join(" → ") };
    });
    const MAX = 300_000;
    return { files, stat: stat.stdout, patch: patch.stdout.length > MAX ? patch.stdout.slice(0, MAX) + "\n…(gekürzt)" : patch.stdout };
  }

  /** Macht einen Job-Commit rückgängig (neuer Revert-Commit, nichts wird gelöscht). */
  /** Nachträglich ergänzte Job-Logs in den letzten Cockpit-Commit aufnehmen (hält den Arbeitsbaum sauber für Rückgängig). */
  async amendLogs() {
    await this.run(["add", "--", `${this.scope}/_Logs`], { allowFail: true });
    const r = await this.run(["commit", "--amend", "--no-edit", "--no-verify", "-q"], { allowFail: true });
    return r.ok ? this.head() : null;
  }

  async revert(sha, message) {
    const r = await this.run(["revert", "--no-edit", "--no-commit", sha], { allowFail: true });
    if (!r.ok) {
      await this.run(["revert", "--abort"], { allowFail: true });
      throw new Error(`Rückgängig nicht möglich (Konflikt mit späteren Änderungen?): ${r.stderr.trim()}`);
    }
    // Job-Logs bleiben als Audit-Trail erhalten
    await this.run(["checkout", "HEAD", "--", `${this.scope}/_Logs`], { allowFail: true });
    await this.run(["commit", "--no-verify", "-q", "-m", message]);
    return this.head();
  }
}
