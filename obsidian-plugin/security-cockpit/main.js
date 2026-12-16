/* Security Cockpit – Obsidian-Plugin (ohne Build-Schritt).
 * Spricht die lokale Cockpit-API an (http://127.0.0.1:<port>, Token aus ~/security-cockpit/.cockpit-token).
 * requestUrl umgeht CORS; der Token verlässt den Rechner nicht (nur localhost).
 */
const { Plugin, PluginSettingTab, Setting, Modal, Notice, SuggestModal, requestUrl, MarkdownRenderer, normalizePath } = require("obsidian");

const DEFAULTS = { url: "http://127.0.0.1:3000", token: "", cockpitFolder: "Cockpit" };

class CockpitPlugin extends Plugin {
  async onload() {
    this.settings = Object.assign({}, DEFAULTS, await this.loadData());
    this.addSettingTab(new CockpitSettings(this.app, this));

    this.addRibbonIcon("shield", "Security Cockpit öffnen", () => this.openDashboard());
    this.addCommand({ id: "open-dashboard", name: "Dashboard öffnen", callback: () => this.openDashboard() });
    this.addCommand({ id: "ask", name: "Frag den Vault", callback: () => new AskModal(this, null).open() });
    this.addCommand({
      id: "ask-note", name: "Frag den Vault zur aktuellen Notiz",
      checkCallback: (checking) => { const f = this.app.workspace.getActiveFile(); if (!f) return false; if (!checking) new AskModal(this, f.path).open(); return true; },
    });
    this.addCommand({
      id: "run-on-note", name: "Cockpit-Command auf aktuelle Notiz anwenden",
      checkCallback: (checking) => { const f = this.app.workspace.getActiveFile(); if (!f) return false; if (!checking) this.pickCommand(f.path); return true; },
    });
    this.addCommand({ id: "capture", name: "Quick Capture (Inbox)", callback: () => new CaptureModal(this).open() });
  }

  async saveSettings() { await this.saveData(this.settings); }

  openDashboard() {
    window.open(`${this.settings.url.replace(/\/$/, "")}/#t=${encodeURIComponent(this.settings.token)}`);
  }

  async api(path, method = "GET", body) {
    if (!this.settings.token) throw new Error("Kein Token gesetzt (Einstellungen → Security Cockpit)");
    const res = await requestUrl({
      url: this.settings.url.replace(/\/$/, "") + path, method, throw: false,
      headers: { "X-Cockpit-Token": this.settings.token, "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    });
    let json = {};
    try { json = res.json; } catch (e) { /* leer */ }
    if (res.status >= 400) throw new Error((json && json.error) || `HTTP ${res.status}`);
    return json;
  }

  /** Vault-Pfad → Pfad relativ zum Cockpit-Ordner (wenn darin), sonst vault-relativ. */
  relPath(vaultPath) {
    const pre = this.settings.cockpitFolder.replace(/\/$/, "") + "/";
    return vaultPath.startsWith(pre) ? vaultPath.slice(pre.length) : vaultPath;
  }

  async waitJob(id, onProgress) {
    const until = Date.now() + 25 * 60_000;
    while (Date.now() < until) {
      const j = await this.api(`/api/jobs/${id}`);
      if (!["running", "queued"].includes(j.status)) return j;
      if (onProgress) onProgress(j);
      await new Promise((r) => setTimeout(r, 2000));
    }
    throw new Error("Zeitüberschreitung");
  }

  async pickCommand(notePath) {
    let cmds;
    try { cmds = await this.api("/api/commands"); } catch (e) { new Notice(`Cockpit: ${e.message}`); return; }
    new CommandSuggest(this, cmds, notePath).open();
  }

  async runCommand(cmd, notePath, extra) {
    const arg = `"vault/${notePath}"${extra ? " " + extra : ""}`;
    try {
      const job = await this.api("/api/jobs", "POST", { command: cmd.name, args: arg });
      new Notice(`Cockpit: /${cmd.name} gestartet${job.position ? ` (Warteschlange ${job.position})` : ""}`);
      const done = await this.waitJob(job.id);
      const files = (done.files || []).map((f) => f.path).join(", ");
      new Notice(`Cockpit: /${cmd.name} ${done.status}${files ? ` – geändert: ${files}` : ""}`, 10000);
    } catch (e) { new Notice(`Cockpit: ${e.message}`, 8000); }
  }
}

class AskModal extends Modal {
  constructor(plugin, notePath) { super(plugin.app); this.plugin = plugin; this.notePath = notePath; this.history = []; }
  onOpen() {
    const { contentEl } = this;
    contentEl.addClass("cockpit-modal");
    contentEl.createEl("h3", { text: this.notePath ? `Frag den Vault – ${this.notePath}` : "Frag den Vault" });
    contentEl.createEl("div", { cls: "cockpit-status", text: "Nur lesend. Strg+Enter zum Senden." });
    const ta = contentEl.createEl("textarea", { attr: { placeholder: "Frage …" } });
    const bar = contentEl.createDiv({ cls: "cockpit-bar" });
    const btn = bar.createEl("button", { text: "Fragen", cls: "mod-cta" });
    const status = contentEl.createDiv({ cls: "cockpit-status" });
    const out = contentEl.createDiv({ cls: "cockpit-answer" });
    out.hide();
    const actions = contentEl.createDiv({ cls: "cockpit-bar" });
    const ask = async () => {
      const q = ta.value.trim();
      if (!q) return;
      btn.disabled = true;
      status.setText("denkt nach …");
      try {
        const context = this.notePath ? this.plugin.relPath(this.notePath) : null;
        const job = await this.plugin.api("/api/ask", "POST", { question: q, context, history: this.history });
        const res = await this.plugin.waitJob(job.id, () => status.setText(`läuft … ${Math.round((Date.now() - job.queuedAt) / 1000)} s`));
        this.history.push({ q, a: res.output });
        out.show();
        out.empty();
        const md = `**${q}**\n\n${res.output}`;
        if (MarkdownRenderer.render) await MarkdownRenderer.render(this.app, md, out, this.notePath || "", this.plugin);
        else await MarkdownRenderer.renderMarkdown(md, out, this.notePath || "", this.plugin);
        status.setText(res.status === "done" ? "Folgefragen möglich." : `Status: ${res.status}`);
        actions.empty();
        actions.createEl("button", { text: "Als Notiz speichern" }).onclick = async () => {
          const ts = window.moment().format("YYYY-MM-DD-HHmm");
          const p = normalizePath(`${this.plugin.settings.cockpitFolder}/00-Inbox/${ts}-frage.md`);
          await this.app.vault.create(p, `---\ntype: note\ncapture_kind: ask\ncreated: ${ts.slice(0, 10)}\n---\n**Frage:** ${q}\n\n${res.output}\n`);
          new Notice(`Gespeichert: ${p}`);
        };
        ta.value = "";
      } catch (e) { status.setText(`Fehler: ${e.message}`); }
      btn.disabled = false;
    };
    btn.onclick = ask;
    ta.addEventListener("keydown", (e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) ask(); });
    ta.focus();
  }
  onClose() { this.contentEl.empty(); }
}

class CommandSuggest extends SuggestModal {
  constructor(plugin, cmds, notePath) { super(plugin.app); this.plugin = plugin; this.cmds = cmds; this.notePath = notePath; this.setPlaceholder(`Command für ${notePath} …`); }
  getSuggestions(q) { q = q.toLowerCase(); return this.cmds.filter((c) => (c.name + " " + c.description).toLowerCase().includes(q)); }
  renderSuggestion(c, el) { el.createEl("div", { text: `/${c.name}` }); el.createEl("small", { text: c.description }); }
  onChooseSuggestion(c) { this.plugin.runCommand(c, this.notePath); }
}

class CaptureModal extends Modal {
  constructor(plugin) { super(plugin.app); this.plugin = plugin; }
  onOpen() {
    const { contentEl } = this;
    contentEl.addClass("cockpit-modal");
    contentEl.createEl("h3", { text: "Quick Capture" });
    const ta = contentEl.createEl("textarea", { attr: { placeholder: "Idee, To-do, Beobachtung … (Strg+Enter)" } });
    const go = async () => {
      if (!ta.value.trim()) return;
      try { const r = await this.plugin.api("/api/capture", "POST", { text: ta.value, kind: "note" }); new Notice(`Inbox: ${r.path}`); this.close(); }
      catch (e) { new Notice(`Cockpit: ${e.message}`); }
    };
    ta.addEventListener("keydown", (e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) go(); });
    contentEl.createDiv({ cls: "cockpit-bar" }).createEl("button", { text: "Erfassen", cls: "mod-cta" }).onclick = go;
    ta.focus();
  }
  onClose() { this.contentEl.empty(); }
}

class CockpitSettings extends PluginSettingTab {
  constructor(app, plugin) { super(app, plugin); this.plugin = plugin; }
  display() {
    const { containerEl } = this;
    containerEl.empty();
    new Setting(containerEl).setName("Cockpit-URL").setDesc("Lokale Adresse des Dashboards (WSL-Port wird nach Windows durchgereicht).")
      .addText((t) => t.setValue(this.plugin.settings.url).onChange(async (v) => { this.plugin.settings.url = v.trim(); await this.plugin.saveSettings(); }));
    new Setting(containerEl).setName("Token").setDesc("Inhalt von ~/security-cockpit/.cockpit-token (gilt nur lokal). Hinweis: wird in .obsidian/plugins/…/data.json gespeichert.")
      .addText((t) => { t.inputEl.type = "password"; t.setValue(this.plugin.settings.token).onChange(async (v) => { this.plugin.settings.token = v.trim(); await this.plugin.saveSettings(); }); });
    new Setting(containerEl).setName("Cockpit-Ordner").setDesc("Ordner im Vault, den das Cockpit verwaltet.")
      .addText((t) => t.setValue(this.plugin.settings.cockpitFolder).onChange(async (v) => { this.plugin.settings.cockpitFolder = v.trim() || "Cockpit"; await this.plugin.saveSettings(); }));
    new Setting(containerEl).setName("Verbindung testen").addButton((b) => b.setButtonText("Testen").onClick(async () => {
      try { const c = await this.plugin.api("/api/config"); new Notice(`Cockpit erreichbar (Ordner: ${c.cockpitFolder})`); }
      catch (e) { new Notice(`Fehler: ${e.message}`); }
    }));
  }
}

module.exports = CockpitPlugin;
