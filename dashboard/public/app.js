// Security Cockpit – Frontend (ohne Framework, Daten nie per innerHTML)
const $ = (s) => document.querySelector(s);
const state = { overview: null, config: {}, commands: [], kqlFilter: "", pollTimer: null, tables: null, riskView: "residual" };

// ---------- Token (kommt als #t=… aus dem Terminal-Link, bleibt lokal gespeichert) ----------
(function initToken() {
  const m = location.hash.match(/t=([0-9a-f]{20,})/);
  if (m) {
    try { localStorage.setItem("cockpitToken", m[1]); } catch { /* ignorieren */ }
    history.replaceState(null, "", location.pathname);
  }
})();
const token = () => { try { return localStorage.getItem("cockpitToken") || ""; } catch { return ""; } };

function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "value") el.value = v;
    else if (k === "checked") el.checked = !!v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const c of children.flat()) if (c != null && c !== false) el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return el;
}

async function api(path, opts = {}) {
  const res = await fetch(path, { ...opts, headers: { "Content-Type": "application/json", "X-Cockpit-Token": token(), ...(opts.headers || {}) } });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) showBanner("Kein gültiges Zugriffstoken. Bitte das Dashboard über den Link aus dem Terminal öffnen (./scripts/start.sh).");
  if (!res.ok) throw Object.assign(new Error(data.error || res.statusText), { details: data.details });
  return data;
}
const post = (path, body = {}) => api(path, { method: "POST", body: JSON.stringify(body) });

function showBanner(text) {
  if ($("#banner")) return;
  document.body.insertBefore(h("div", { id: "banner", class: "notice err banner" }, text), $(".kpis"));
}

/** Zwei-Klick-Bestätigung statt Browser-Dialog. */
function confirmButton(label, confirmLabel, action, cls = "") {
  let armed = false, timer;
  const b = h("button", { class: cls }, label);
  b.onclick = async () => {
    if (!armed) {
      armed = true; b.textContent = confirmLabel; b.classList.add("confirm");
      timer = setTimeout(() => { armed = false; b.textContent = label; b.classList.remove("confirm"); }, 5000);
      return;
    }
    clearTimeout(timer); b.disabled = true;
    try { await action(); } finally { b.disabled = false; armed = false; b.textContent = label; b.classList.remove("confirm"); }
  };
  return b;
}

const levelOf = (score) => (score == null ? null : score >= 20 ? "kritisch" : score >= 10 ? "hoch" : score >= 5 ? "mittel" : "niedrig");
const fmtDate = (d) => (d ? new Date(String(d).slice(0, 10) + "T00:00:00").toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit" }) : "–");
const obsidianUrl = (rel) => state.config.obsidianVaultName
  ? `obsidian://open?vault=${encodeURIComponent(state.config.obsidianVaultName)}&file=${encodeURIComponent(`${state.config.cockpitFolder}/${rel.replace(/\.md$/, "")}`)}`
  : null;

// ---------- Drawer ----------
function openDrawer(title, nodes, { obsidian = null } = {}) {
  $("#drawerTitle").textContent = title;
  $("#drawerBody").replaceChildren(...[].concat(nodes).filter((n) => n != null && n !== false));
  const link = $("#drawerObsidian");
  link.hidden = !obsidian;
  if (obsidian) link.href = obsidian;
  $("#drawer").hidden = false;
}
function closeDrawer() {
  $("#drawer").hidden = true;
  clearInterval(state.pollTimer);
}
const pre = (text, cls = "") => h("pre", { class: cls }, text);
const notice = (text, cls = "") => h("div", { class: `notice ${cls}` }, text);

async function openNote(rel) {
  try {
    const n = await api(`/api/note?path=${encodeURIComponent(rel)}`);
    openDrawer(rel, [h("div", { class: "bar" }, h("button", { class: "mini ghost", onclick: () => openAsk("", rel) }, "Frag zu dieser Notiz")), pre(n.content)], { obsidian: obsidianUrl(rel) });
  } catch (e) { openDrawer(rel, notice(`Fehler: ${e.message}`, "err")); }
}
function noteItem(rel, title, right = [], extra = null) {
  return h("div", { class: "item", onclick: () => openNote(rel), title: rel }, h("span", { class: "t" }, title), ...right, extra);
}

// ---------- Übersicht ----------
function scrollTo(sel) { $(sel)?.scrollIntoView({ behavior: "smooth", block: "center" }); }

function runAction(a) {
  if (!a) return;
  if (a.type === "note") openNote(a.path);
  else if (a.type === "scroll") scrollTo(a.target);
  else if (a.type === "job") runCommand(a.command, a.args || "");
  else if (a.type === "register") openRegisterRisk(a.id);
  else if (a.type === "lint") openLint();
  else if (a.type === "cloudcheck") openCloudCheck(a.id);
}

function renderNow(items) {
  const sevLabel = { crit: "kritisch", high: "hoch", med: "mittel" };
  $("#now").replaceChildren(...(items.length
    ? items.map((i) => h("div", { class: `now-item sev-${i.sev}`, onclick: () => runAction(i.action) },
        h("span", { class: `pill now-${i.sev}` }, sevLabel[i.sev]), h("span", { class: "t" }, i.text), i.detail ? h("span", { class: "s" }, i.detail) : null))
    : [h("div", { class: "hint" }, "Nichts Dringendes. ✔")]));
}

function registerRiskCount(o) {
  const reg = o.register;
  if (reg?.configured && !reg.error) return reg.risks.filter((r) => ["hoch", "kritisch"].includes(r.residual_level)).length;
  return o.risks.filter((r) => (r.score || 0) >= 10).length;
}

function renderKpis(o) {
  const d = o.deadlines;
  const hiRisks = registerRiskCount(o);
  const openRa = (o.assessments || []).filter((a) => a.status !== "exportiert").length;
  const kpi = (v, l, cls = "", target = null) => h("div", { class: `kpi ${cls} ${target ? "clickable" : ""}`, onclick: target ? () => scrollTo(target) : null },
    h("div", { class: "v" }, v), h("div", { class: "l" }, l));
  $("#kpis").replaceChildren(
    kpi(d.overdue.length, "Überfällig", d.overdue.length ? "alert" : "", "#deadlinesCard"),
    kpi(d.dueToday.length + d.next7.length, "Fällig ≤ 7 Tage", d.dueToday.length ? "warn" : "", "#deadlinesCard"),
    kpi(o.incidents.length, "Offene Incidents", o.incidents.some((i) => ["critical", "high"].includes(i.severity)) ? "alert" : "", "#incidentsCard"),
    kpi(hiRisks, o.register?.configured ? "Restrisiko hoch/krit." : "Risiken hoch/kritisch", hiRisks ? "warn" : "", "#risksCard"),
    kpi(openRa, "Offene Assessments", "", "#raCard"),
    kpi(o.counts.inbox, "Inbox", o.counts.inbox > 10 ? "warn" : "", "#inboxCard"),
  );
}

function deadlineItem(i) {
  const right = [h("span", { class: "s" }, `${i.kind} · ${fmtDate(i.date)}`)];
  if (i.register) return h("div", { class: "item", onclick: () => openRegisterRisk(i.register) }, h("span", { class: "t" }, i.text), ...right);
  const item = noteItem(i.path, i.text, right);
  if (i.kind === "Task" && Number.isInteger(i.line)) {
    const box = h("input", { type: "checkbox", title: "erledigt", onclick: async (e) => {
      e.stopPropagation();
      box.disabled = true;
      try { await post("/api/task/toggle", { path: i.path, line: i.line, text: i.text, done: true }); loadOverview(true); }
      catch (err) { box.checked = false; box.disabled = false; item.title = err.message; item.classList.add("issue-error"); }
    } });
    item.prepend(box);
  }
  return item;
}

function renderDeadlines(d) {
  const groups = [["Überfällig", d.overdue, "overdue"], ["Heute", d.dueToday, ""], ["Nächste 7 Tage", d.next7, ""], ["Bis 30 Tage", d.next30, ""]];
  const nodes = [];
  for (const [label, list, cls] of groups) {
    if (!list.length) continue;
    nodes.push(h("div", { class: `group-label ${cls}` }, `${label} (${list.length})`));
    for (const i of list.slice(0, 25)) nodes.push(deadlineItem(i));
  }
  $("#deadlines").replaceChildren(...(nodes.length ? nodes : [h("div", { class: "hint" }, "Keine Fristen in den nächsten 30 Tagen")]));
}

function renderIncidents(list) {
  const clockChip = (c) => c.remainingH == null ? h("span", { class: "chip warn", title: c.note || "" }, c.label)
    : h("span", { class: `chip ${c.remainingH < 0 || c.remainingH <= 8 ? "crit" : c.remainingH <= 24 ? "warn" : ""}`, title: `${new Date(c.deadline).toLocaleString("de-DE")}${c.note ? " · " + c.note : ""}` },
      `${c.label}: ${c.remainingH < 0 ? "überschritten" : c.remainingH + " h"}`);
  $("#incidents").replaceChildren(...(list.length ? list.map((i) => h("div", {},
    noteItem(i.path, `${i.id || ""} ${i.title}`, [
      h("span", { class: `pill sev-${i.severity}` }, i.severity),
      h("span", { class: "s" }, i.status || ""),
    ], h("span", {},
      h("button", { class: "mini ghost act", title: "IOCs extrahieren & passende KQL (ohne LLM)", onclick: (e) => { e.stopPropagation(); openIocs(i.path); } }, "IOCs"),
      h("button", { class: "mini ghost act", title: "/incident-enrich", onclick: (e) => { e.stopPropagation(); runCommand("incident-enrich", i.id || i.path); } }, "anreichern"))),
    (i.clocks || []).length ? h("div", { class: "chips clocks" }, i.clocks.map(clockChip)) : null))
    : [h("div", { class: "hint" }, "Keine offenen Incidents")]));
}

// ---------- Risiken: führendes Excel-Register (Fallback: Vault-Notizen) ----------
function heatmap(counts, title) {
  const cells = [];
  for (let l = 5; l >= 1; l--) {
    cells.push(h("div", { class: "axis" }, l));
    for (let c = 1; c <= 5; c++) {
      const n = counts[`${l}-${c}`] || 0;
      cells.push(h("div", { class: `cell hm-${levelOf(l * c)} ${n ? "" : "empty"}`, title: `${title}: Wahrscheinlichkeit ${l} × Auswirkung ${c} = ${l * c}` }, n || "·"));
    }
  }
  cells.push(h("div"));
  for (let c = 1; c <= 5; c++) cells.push(h("div", { class: "axis" }, c));
  return cells;
}

function levelBars(byLevel) {
  const order = ["kritisch", "hoch", "mittel", "niedrig", "unbewertet"];
  const max = Math.max(1, ...Object.values(byLevel));
  return h("div", { class: "levelbars" }, order.filter((l) => byLevel[l]).map((l) =>
    h("div", { class: "lb-row" }, h("span", { class: "lb-l" }, l), h("span", { class: `lb-bar hm-${l === "unbewertet" ? "none" : l}`, "data-w": Math.round((byLevel[l] / max) * 100) }), h("span", { class: "lb-n" }, byLevel[l]))));
}

function renderRisks(o) {
  const reg = o.register;
  const head = $("#riskSource");
  if (reg?.configured && !reg.error) {
    const residual = state.riskView !== "inherent";
    const L = residual ? "residual_likelihood" : "likelihood", K = residual ? "residual_consequence" : "consequence";
    const S = residual ? "residual_score" : "score", LV = residual ? "residual_level" : "level";
    const counts = {};
    let matrixable = 0;
    for (const r of reg.risks) {
      const l = Math.round(r[L] || 0), c = Math.round(r[K] || 0);
      if (l >= 1 && l <= 5 && c >= 1 && c <= 5) { counts[`${l}-${c}`] = (counts[`${l}-${c}`] || 0) + 1; matrixable++; }
    }
    head.replaceChildren(
      h("span", { class: "hint" }, `Excel · ${reg.open} offen · eingelesen ${reg.loadedAt ? new Date(reg.loadedAt).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" }) : "–"}`),
      h("span", { class: "seg" },
        h("button", { class: `mini ${residual ? "" : "ghost"}`, onclick: () => { state.riskView = "residual"; renderRisks(o); } }, "Restrisiko"),
        h("button", { class: `mini ${residual ? "ghost" : ""}`, onclick: () => { state.riskView = "inherent"; renderRisks(o); } }, "inhärent")),
      h("button", { class: "mini ghost", title: "Register neu einlesen", onclick: () => loadOverview(true) }, "↻"));
    const hy = reg.hygiene;
    $("#riskHygiene").replaceChildren(...[
      hy.reviewOverdue ? h("span", { class: "chip warn" }, `${hy.reviewOverdue} Review überfällig`) : null,
      hy.noOwner ? h("span", { class: "chip warn" }, `${hy.noOwner} ohne Owner`) : null,
      hy.noResidual ? h("span", { class: "chip warn" }, `${hy.noResidual} ohne Restrisiko`) : null,
      reg.risks.some((r) => r.residual_computed) ? h("span", { class: "chip", title: "Formelwert fehlte – aus Wahrscheinlichkeit × Auswirkung berechnet (Datei einmal in Excel öffnen und speichern)" }, "* berechnet") : null,
      ...(reg.warnings || []).map((w) => h("span", { class: "chip warn", title: w.msg }, "Mapping-Hinweis"))].filter(Boolean));
    // Matrix, wenn genug Einzelwerte vorhanden; sonst Verteilung nach Niveau
    if (matrixable >= Math.max(1, reg.risks.length / 2)) $("#heatmap").replaceChildren(...heatmap(counts, residual ? "Restrisiko" : "inhärent"));
    else $("#heatmap").replaceChildren(levelBars(residual ? reg.residualByLevel : reg.inherentByLevel));
    $("#heatmap").classList.toggle("bars", matrixable < Math.max(1, reg.risks.length / 2));
    for (const b of document.querySelectorAll(".lb-bar")) b.style.setProperty("--w", `${b.dataset.w}%`);
    const sorted = [...reg.risks].sort((a, b) => (b[S] ?? -1) - (a[S] ?? -1));
    $("#riskList").replaceChildren(...(sorted.length ? sorted.slice(0, 15).map((r) => h("div", { class: "item", onclick: () => openRegisterRisk(r.id), title: r.description || "" },
      h("span", { class: "t" }, `${r.id} ${r.title}`),
      h("span", { class: `pill lvl-${r[LV] || "niedrig"}` }, `${r[S] ?? r[LV] ?? "?"}${residual && r.residual_computed ? "*" : ""}`),
      h("span", { class: "s" }, r.treatment || r.status || ""))) : [h("div", { class: "hint" }, "Keine offenen Risiken im Register")]));
    return;
  }
  // Fallback: Notizen in 60-Risks
  head.replaceChildren(h("span", { class: `hint ${reg?.error ? "issue-error" : ""}` }, reg?.error ? `Register: ${reg.error}` : reg?.configured ? "" : "Vault-Notizen (Register nicht konfiguriert)"));
  $("#riskHygiene").replaceChildren();
  const counts = {};
  for (const r of o.risks) if (r.likelihood && r.consequence) counts[`${r.likelihood}-${r.consequence}`] = (counts[`${r.likelihood}-${r.consequence}`] || 0) + 1;
  $("#heatmap").classList.remove("bars");
  $("#heatmap").replaceChildren(...heatmap(counts, "Notizen"));
  $("#riskList").replaceChildren(...(o.risks.length ? o.risks.slice(0, 12).map((r) => noteItem(r.path, `${r.id || ""} ${r.title}`, [
    h("span", { class: `pill lvl-${levelOf(r.score) || "niedrig"}` }, r.score ?? "?"),
    h("span", { class: "s" }, r.treatment || r.status || ""),
  ])) : [h("div", { class: "hint" }, "Noch keine Risiken")]));
}

function openRegisterRisk(id) {
  const r = state.overview?.register?.risks?.find((x) => x.id === id);
  if (!r) return openDrawer(id, notice("Risiko nicht (mehr) im Register gefunden", "err"));
  const row = (k, v) => (v == null || v === "" ? null : h("tr", {}, h("th", {}, k), h("td", {}, String(v))));
  const related = (state.overview.systems || []).filter((s) => s.registerIds.includes(id) || (r.system && s.name.toLowerCase() === r.system.toLowerCase()));
  openDrawer(`Register: ${r.id}`, [
    h("div", { class: "kv" }, `Excel-Zeile ${r.row} · ${state.overview.register.file}`),
    h("table", { class: "props" }, h("tbody", {},
      row("Titel", r.title), row("Beschreibung", r.description), row("System", r.system), row("Owner", r.owner), row("Status", r.status),
      row("Inhärent", `${r.likelihood ?? "?"} × ${r.consequence ?? "?"} = ${r.score ?? "?"} (${r.level || "–"})`),
      row("Restrisiko", `${r.residual_likelihood ?? "?"} × ${r.residual_consequence ?? "?"} = ${r.residual_score ?? "?"}${r.residual_computed ? " (berechnet)" : ""} (${r.residual_level || "–"})`),
      row("Behandlung", r.treatment), row("Nächster Review", r.review_date), row("Quelle", r.source))),
    related.length ? h("div", {}, h("div", { class: "kv" }, "Systeme"), ...related.map((s) => noteItem(s.path, s.title))) : null,
    h("div", { class: "bar" },
      h("button", { class: "ghost", onclick: () => runCommand("risk-review", r.id) }, "Review vorbereiten (/risk-review)"),
      h("button", { class: "ghost", onclick: () => openAsk(`Was im Vault betrifft Register-Risiko ${r.id} („${r.title}“)? Gibt es neue Erkenntnisse für eine Neubewertung?`) }, "Frag den Vault")),
  ]);
}

function renderKql(list) {
  const f = state.kqlFilter.toLowerCase();
  const rows = list.filter((k) => !f || JSON.stringify(k).toLowerCase().includes(f));
  const tags = (arr) => arr.map((t) => h("span", { class: "tag" }, t));
  const tableTags = (arr) => arr.map((t) => {
    const miss = state.tables && !state.tables.has(String(t).toLowerCase());
    return h("span", { class: `tag ${miss ? "missing" : ""}`, title: miss ? "keine Daten im Workspace (30 Tage)" : null }, t);
  });
  const table = h("table", {},
    h("thead", {}, h("tr", {}, ["Query", "Produkt", "Tabellen", "MITRE", "Status", ""].map((t) => h("th", {}, t)))),
    h("tbody", {}, rows.map((k) => h("tr", {},
      h("td", {}, h("a", { href: "#", onclick: (e) => { e.preventDefault(); openNote(k.path); } }, k.title)),
      h("td", {}, k.product || ""),
      h("td", {}, tableTags(k.tables)),
      h("td", {}, tags(k.mitre)),
      h("td", {}, k.status || "", k.tested ? h("div", { class: "hint" }, `getestet ${fmtDate(k.tested)}`) : null),
      h("td", { class: "actions" },
        h("button", { class: "mini", title: "Direkt ausführen (ohne LLM)", onclick: () => openKql(k.path) }, "ausführen"),
        h("button", { class: "mini ghost", title: "/kql-run – ausführen und vom LLM auswerten lassen", onclick: () => runCommand("kql-run", `"${k.path}"`) }, "+ auswerten")),
    ))));
  $("#kql").replaceChildren(rows.length ? table : h("div", { class: "hint" }, "Keine Treffer"));
}

function renderSimple(sel, list, map, empty) {
  if (!$(sel)) return;
  $(sel).replaceChildren(...(list.length ? list.map(map) : [h("div", { class: "hint" }, empty)]));
}

function render() {
  const o = state.overview;
  if (!o) return;
  renderNow(o.now || []);
  renderKpis(o);
  renderDeadlines(o.deadlines);
  renderIncidents(o.incidents);
  renderRisks(o);
  renderKql(o.kql);
  renderAssessments(o.assessments || []);
  if (typeof renderPhaseB === "function") renderPhaseB(o);
  loadChanges();
  renderCloudChecks(o.cloudChecks || []);
  if (typeof renderPosture === "function") renderPosture(o.posture);
  if (typeof renderWidgets === "function") renderWidgets();
  renderSimple("#threatModels", o.threatModels, (t) => h("div", { class: "item", onclick: () => openTm(t.path) }, h("span", { class: "t" }, t.system || t.title), h("span", { class: "s" }, `${t.status || ""} v${t.version ?? "?"}`)), "Noch keine Threat Models");
  renderSimple("#inbox", o.inbox, (n) => noteItem(n.path, n.excerpt || n.title, [h("span", { class: "s" }, new Date(n.mtime).toLocaleDateString("de-DE"))]), "Inbox leer");
  renderSimple("#recent", o.recent, (n) => noteItem(n.path, n.title, [h("span", { class: "s" }, n.type || "")]), "–");
}

async function loadOverview(refresh = false) {
  try {
    state.overview = await api(`/api/overview${refresh ? "?refresh=1" : ""}`);
    render();
  } catch (e) {
    $("#kpis").replaceChildren(h("div", { class: "kpi alert" }, h("div", { class: "l" }, `Fehler: ${e.message}`)));
  }
}

async function loadRepos(refresh = false) {
  $("#repos").replaceChildren(h("div", { class: "hint" }, "lädt … (gh)"));
  try {
    const r = await api(`/api/repos${refresh ? "?refresh=1" : ""}`);
    const items = r.repos.map((x) => h("div", { class: "item", title: x.error || x.url || "", onclick: () => x.url && window.open(x.url, "_blank", "noopener") },
      h("span", { class: `dot ${x.ampel}` }),
      h("span", { class: "t" }, x.repo, x.error ? h("span", { class: "hint" }, ` – ${x.error}`) : null),
      h("span", { class: "s" }, `PR ${x.openPRs}${x.prsAwaitingReview ? ` (${x.prsAwaitingReview} Review)` : ""} · Iss ${x.openIssues} · ${x.daysSincePush ?? "?"} T`),
    ));
    if (r.error && !items.length) items.push(h("div", { class: "hint" }, r.error));
    $("#repos").replaceChildren(...(items.length ? items : [h("div", { class: "hint" }, "Keine Repos in 90-Kontext/repos.md")]));
  } catch (e) { $("#repos").replaceChildren(h("div", { class: "hint" }, e.message)); }
}


// ---------- Phase B: Systeme & Ausnahmen ----------
const TYPE_LABEL = { risk: "Risiko-Notizen", threatmodel: "Threat Models", assessment: "Assessments", incident: "Incidents", exception: "Ausnahmen",
  review: "Reviews", adr: "ADRs", change: "Changes", requirements: "Anforderungen", kql: "KQL", project: "Projekte" };

function daysUntil(iso) { return iso ? Math.floor((Date.parse(iso) - Date.parse(state.overview.deadlines.today)) / 864e5) : null; }

function registerRisksFor(sys) {
  const reg = state.overview?.register;
  if (!reg?.risks) return [];
  return reg.risks.filter((r) => sys.registerIds.includes(r.id) || (r.system && [sys.name, sys.title].some((n) => n && n.toLowerCase() === r.system.toLowerCase())));
}

function renderPhaseB(o) {
  const f = ($("#sysFilter")?.value || "").toLowerCase();
  const crit = { kritisch: 0, hoch: 1, mittel: 2, niedrig: 3 };
  const systems = (o.systems || []).filter((s) => !f || JSON.stringify(s).toLowerCase().includes(f))
    .sort((a, b) => (crit[a.criticality] ?? 9) - (crit[b.criticality] ?? 9) || a.title.localeCompare(b.title));
  renderSimple("#systems", systems, (s) => {
    const regRisks = registerRisksFor(s);
    const worst = regRisks.reduce((m, r) => Math.max(m, r.residual_score || 0), 0);
    return h("div", { class: "item", onclick: () => openSystem(s.name) },
      h("span", { class: "t" }, s.title),
      s.criticality ? h("span", { class: `pill lvl-${s.criticality}` }, s.criticality) : null,
      regRisks.length ? h("span", { class: `chip ${levelOf(worst) === "kritisch" || levelOf(worst) === "hoch" ? "warn" : ""}`, title: "Register-Risiken (max. Restrisiko)" }, `${regRisks.length} R · ${worst || "?"}`) : null,
      h("span", { class: "s" }, `${s.linked.length} Notizen`));
  }, "Noch keine System-Steckbriefe – „+ neu“ (/system-new)");

  const exc = [...(o.exceptions || [])].sort((a, b) => (a.validUntil || "9999").localeCompare(b.validUntil || "9999"));
  renderSimple("#exceptions", exc, (x) => {
    const d = daysUntil(x.validUntil);
    const cls = d == null ? "" : d < 0 ? "crit" : d <= 30 ? "warn" : "ok";
    return noteItem(x.path, `${x.id || ""} ${x.title}`, [
      h("span", { class: "s" }, x.status),
      x.validUntil ? h("span", { class: `chip ${cls}`, title: `gültig bis ${x.validUntil}` }, d < 0 ? `abgelaufen (${-d} T)` : `${d} T`) : h("span", { class: "chip warn" }, "kein Ablauf"),
    ]);
  }, "Keine Ausnahmen");
}

function openSystem(name) {
  const s = (state.overview.systems || []).find((x) => x.name === name);
  if (!s) return;
  const row = (k, v) => (v == null || v === "" || (Array.isArray(v) && !v.length) ? null : h("tr", {}, h("th", {}, k), h("td", {}, Array.isArray(v) ? v.join(", ") : typeof v === "object" ? Object.entries(v).map(([a, b]) => `${a.toUpperCase()}: ${b}`).join(" · ") : String(v))));
  const groups = {};
  for (const l of s.linked) (groups[l.type || "sonstige"] ||= []).push(l);
  const regRisks = registerRisksFor(s);
  const posture = typeof systemPosture === "function" ? systemPosture(s) : null;
  openDrawer(`System: ${s.title}`, [
    h("table", { class: "props" }, h("tbody", {},
      row("Owner", s.owner), row("Kritikalität", s.criticality), row("Schutzbedarf", s.protection), row("Hosting", s.hosting),
      row("Azure-Subscriptions", s.azureSubscriptions), row("AWS-Accounts", s.awsAccounts))),
    h("div", { class: "kv" }, `Register-Risiken (${regRisks.length})`),
    regRisks.length ? h("div", { class: "list" }, regRisks.map((r) => h("div", { class: "item", onclick: () => openRegisterRisk(r.id) },
      h("span", { class: "t" }, `${r.id} ${r.title}`), h("span", { class: `pill lvl-${r.residual_level || "niedrig"}` }, `Rest ${r.residual_score ?? r.residual_level ?? "?"}`)))) : notice("Keine Register-Risiken zugeordnet (Spalte „System“ im Register oder register_ids im Steckbrief)."),
    posture,
    ...Object.entries(groups).map(([t, list]) => h("div", {}, h("div", { class: "kv" }, `${TYPE_LABEL[t] || t} (${list.length})`),
      h("div", { class: "list" }, list.map((l) => noteItem(l.path, l.title, [h("span", { class: "s" }, l.status || "")]))))),
    h("div", { class: "bar" },
      h("button", { class: "ghost", onclick: () => runCommand("threatmodel", s.name) }, "Threat Model"),
      h("button", { class: "ghost", onclick: () => runCommand("requirements", s.name) }, "Anforderungen ableiten"),
      h("button", { class: "ghost", onclick: () => runCommand("system-new", s.name) }, "Steckbrief aktualisieren"),
      h("button", { class: "ghost", onclick: () => openAsk(`Gesamtbild zu System ${s.title}: offene Risiken, Ausnahmen, Findings, letzte Incidents – was ist am dringendsten?`, s.path) }, "Frag den Vault")),
  ], { obsidian: obsidianUrl(s.path) });
}


// ---------- Phase C: Frag den Vault ----------
function openAsk(question = "", contextPath = null) {
  const history = [];
  const ctx = h("input", { value: contextPath || "", placeholder: "optional: Kontextnotiz (Pfad relativ zum Cockpit-Ordner)" });
  const input = h("textarea", { rows: 3, placeholder: "Frage an den Vault – z. B. „Welche Ausnahmen betreffen MES und laufen bald ab?“" });
  input.value = question;
  const transcript = h("div", { class: "transcript" });
  const send = h("button", {}, "Fragen");
  const ask = async () => {
    const q = input.value.trim();
    if (!q) return;
    send.disabled = true;
    const turn = h("div", { class: "turn" }, h("div", { class: "q" }, q), h("div", { class: "hint" }, "denkt nach … (nur lesend)"));
    transcript.append(turn);
    try {
      const job = await post("/api/ask", { question: q, context: ctx.value.trim() || null, history });
      const answer = await waitJob(job.id, (j) => turn.lastChild.replaceWith(pre(j.output || "…")));
      history.push({ q, a: answer.output });
      turn.lastChild.replaceWith(pre(answer.status === "done" ? answer.output : `[${answer.status}]\n${answer.output}`));
      turn.append(h("div", { class: "bar" },
        h("button", { class: "mini ghost", onclick: async (e) => {
          try { const r = await post("/api/capture", { text: `Frage: ${q}\n\n${answer.output}`, kind: "note" }); e.target.textContent = `gespeichert: ${r.path}`; } catch (err) { e.target.textContent = err.message; }
        } }, "Als Notiz speichern"),
        h("button", { class: "mini ghost", onclick: async (e) => { try { await navigator.clipboard.writeText(answer.output); e.target.textContent = "kopiert ✔"; } catch { /* */ } } }, "Kopieren")));
      input.value = "";
      input.placeholder = "Folgefrage …";
    } catch (e) { turn.lastChild.replaceWith(notice(e.message, "err")); }
    finally { send.disabled = false; input.focus(); }
  };
  send.onclick = ask;
  input.addEventListener("keydown", (e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) ask(); });
  openDrawer("Frag den Vault", [notice("Nur lesend: Der Agent darf nichts ändern. Antworten enthalten Quellen als [[Links]]."), h("label", {}, "Kontext", ctx), transcript, input, h("div", { class: "bar" }, send, h("span", { class: "hint" }, "Strg+Enter"))]);
  if (question) input.focus();
}

/** Job abwarten (Polling), Zwischenstand an onProgress. */
function waitJob(id, onProgress) {
  return new Promise((resolve) => {
    const t = setInterval(async () => {
      try {
        const j = await api(`/api/jobs/${id}`);
        if (["running", "queued"].includes(j.status)) onProgress?.(j);
        else { clearInterval(t); resolve(j); }
      } catch (e) { clearInterval(t); resolve({ status: "failed", output: e.message }); }
    }, 1500);
  });
}


// ---------- Phase D: Posture ----------
function sparkline(values, { w = 220, hgt = 36, cls = "spark" } = {}) {
  const NS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", `0 0 ${w} ${hgt}`); svg.setAttribute("class", cls);
  const v = values.filter((x) => x != null);
  if (v.length < 2) return svg;
  const min = Math.min(...v), max = Math.max(...v), span = max - min || 1;
  const pts = values.map((x, i) => x == null ? null : `${(i / (values.length - 1)) * (w - 4) + 2},${hgt - 2 - ((x - min) / span) * (hgt - 4)}`).filter(Boolean).join(" ");
  const pl = document.createElementNS(NS, "polyline");
  pl.setAttribute("points", pts); pl.setAttribute("fill", "none"); pl.setAttribute("stroke-width", "1.5");
  svg.append(pl);
  return svg;
}

function scopeLabel(scope) {
  const [env, id] = String(scope).split(":");
  const sys = (state.overview?.systems || []).find((s) => (env === "azure" && s.azureSubscriptions.includes(id)) || (env === "aws" && s.awsAccounts.includes(id)));
  return `${env === "aws" ? "AWS" : env === "azure" ? "Azure" : env} ${id ? id.slice(0, 12) : ""}${sys ? ` · ${sys.title}` : ""}`;
}

function renderPosture(p) {
  const el = $("#posture");
  if (!el) return;
  if (!p || p.enabled === false) return el.replaceChildren(h("div", { class: "hint" }, "Posture-Feed deaktiviert (posture.enabled)."));
  if (!p.latest) return el.replaceChildren(p.error ? notice(p.error, "err") : h("div", { class: "hint" }, p.loading ? "erste Abfrage läuft (az graph query) …" : "Noch kein Snapshot – ↻ klicken."));
  const t = p.latest.totals;
  const d = p.delta;
  const delta = (v, invert = false) => v == null || v === 0 ? "" : ` (${v > 0 ? "+" : ""}${v})`;
  el.replaceChildren(...[
    p.error ? notice(`Letzte Aktualisierung fehlgeschlagen: ${p.error}`, "err") : null,
    h("div", { class: "posture-kpis" },
      h("div", {}, h("div", { class: "v sev-critical" }, `${(t.Critical || 0) + (t.High || 0)}`, h("small", {}, d ? delta(d.high) : "")), h("div", { class: "l" }, "High/Critical")),
      h("div", {}, h("div", { class: "v" }, `${t.Medium || 0}`, h("small", {}, d ? delta(d.medium) : "")), h("div", { class: "l" }, "Medium")),
      h("div", {}, h("div", { class: "v" }, p.latest.secureScoreAvg != null ? `${p.latest.secureScoreAvg} %` : "–", h("small", {}, d?.score ? delta(d.score) : "")), h("div", { class: "l" }, "Secure Score Ø"))),
    p.trend.length > 1 ? h("div", { class: "kv" }, "High/Critical, letzte Snapshots", sparkline(p.trend.map((x) => x.high))) : null,
    h("div", { class: "list" }, [...p.latest.scopes].sort((a, b) => (b.Critical + b.High) - (a.Critical + a.High)).slice(0, 8).map((s) =>
      h("div", { class: "item" }, h("span", { class: "t" }, scopeLabel(s.scope)), h("span", { class: "chip crit" }, `${s.Critical + s.High} H/C`), s.secureScore != null ? h("span", { class: "s" }, `${s.secureScore} %`) : null))),
    p.latest.top?.length ? h("details", {}, h("summary", { class: "kv" }, "Top High/Critical-Empfehlungen"),
      h("div", { class: "list" }, p.latest.top.map((x) => h("div", { class: "item" }, h("span", { class: "t" }, x.name), h("span", { class: "s" }, `${x.sev} · ${x.resources}`))))) : null,
    h("div", { class: "hint" }, `Stand ${new Date(p.latest.at).toLocaleString("de-DE")}${p.loading ? " · aktualisiere …" : ""}`)].filter(Boolean));
}

function systemPosture(s) {
  const p = state.overview?.posture;
  if (!p?.latest) return null;
  const scopes = p.latest.scopes.filter((x) => s.azureSubscriptions.some((id) => x.scope === `azure:${id}`) || s.awsAccounts.some((id) => x.scope === `aws:${id}`));
  if (!scopes.length) return (s.azureSubscriptions.length || s.awsAccounts.length) ? notice("Keine Posture-Daten für die hinterlegten Subscriptions/Accounts.") : null;
  return h("div", {}, h("div", { class: "kv" }, "Cloud-Posture (Defender for Cloud)"),
    h("div", { class: "list" }, scopes.map((x) => h("div", { class: "item" }, h("span", { class: "t" }, scopeLabel(x.scope)),
      h("span", { class: "chip crit" }, `${x.Critical} C · ${x.High} H`), h("span", { class: "s" }, `${x.Medium} M${x.secureScore != null ? ` · ${x.secureScore} %` : ""}`)))));
}


// ---------- Phase E: deklarative Widgets ----------
function widgetBody(spec, result) {
  if (spec.type === "counter") return h("div", { class: "w-counter" }, result.value);
  if (spec.type === "bars") {
    const max = Math.max(1, ...result.groups.map((g) => g.n));
    const node = h("div", { class: "levelbars" }, result.groups.map((g) => h("div", { class: "lb-row" }, h("span", { class: "lb-l" }, g.label), h("span", { class: `lb-bar hm-${["niedrig", "mittel", "hoch", "kritisch"].includes(g.label) ? g.label : "none"}`, "data-w": Math.round((g.n / max) * 100) }), h("span", { class: "lb-n" }, g.n))));
    queueMicrotask(() => node.querySelectorAll(".lb-bar").forEach((b) => b.style.setProperty("--w", `${b.dataset.w}%`)));
    return node;
  }
  const open = (r) => (r.path ? openNote(r.path) : r.registerId ? openRegisterRisk(r.registerId) : null);
  if (!result.rows.length) return h("div", { class: "hint" }, "keine Einträge");
  if (spec.type === "list") return h("div", { class: "list" }, result.rows.map((r) => h("div", { class: "item", onclick: () => open(r) }, h("span", { class: "t" }, String(r.cells[0])), r.cells.slice(1).map((c) => h("span", { class: "s" }, String(c))))));
  return h("div", { class: "table-wrap" }, h("table", {}, h("thead", {}, h("tr", {}, result.columns.map((c) => h("th", {}, c)))),
    h("tbody", {}, result.rows.map((r) => h("tr", { class: r.path || r.registerId ? "clickable" : "", onclick: () => open(r) }, r.cells.map((c) => h("td", {}, String(c))))))));
}

function widgetCard(spec, result, errors, actions) {
  return h("div", { class: "card widget" },
    h("h2", {}, spec?.title || "(ohne Titel)", result?.total > (result?.rows?.length || 0) ? h("span", { class: "hint" }, ` ${result.rows.length}/${result.total}`) : null, h("span", { class: "spacer" }), ...actions),
    errors?.length ? notice(errors.join(" · "), "err") : widgetBody(spec, result));
}

async function renderWidgets() {
  let data;
  try { data = await api("/api/widgets"); } catch (e) { return $("#widgets").replaceChildren(notice(e.message, "err")); }
  $("#widgets").replaceChildren(...(data.widgets.length ? data.widgets.map((w) => widgetCard(w.spec, w.result, w.errors, [
    confirmButton("✕", "entfernen?", async () => { await post("/api/widgets/remove", { id: w.spec.id }); renderWidgets(); }, "mini ghost"),
  ])) : [h("div", { class: "hint" }, "Noch keine Widgets.")]));
  $("#widgetProposals").replaceChildren(...data.proposals.map((p) => h("div", { class: "proposal" },
    h("div", { class: "kv" }, `Vorschlag ${p.file}${p.errors.length ? " – ungültig" : " – Vorschau"}`),
    widgetCard(p.spec || {}, p.preview, p.errors, [
      p.errors.length ? null : h("button", { class: "mini", onclick: async () => { await post("/api/widgets/accept", { file: p.file }); renderWidgets(); } }, "Übernehmen"),
      h("button", { class: "mini ghost", onclick: async () => { await post("/api/widgets/reject", { file: p.file }); renderWidgets(); } }, "Verwerfen"),
    ]))));
}

async function proposeWidget() {
  const text = $("#widgetText").value.trim();
  if (!text) return;
  try {
    const job = await post("/api/widgets/propose", { text });
    $("#widgetText").value = "";
    $("#widgetProposals").prepend(h("div", { class: "hint" }, "Vorschlag wird erstellt …"));
    await waitJob(job.id);
    renderWidgets();
  } catch (e) { $("#widgetProposals").prepend(notice(e.message, "err")); }
}


async function openLint() {
  let r;
  try { r = await api("/api/lint"); } catch (e) { return openDrawer("Schema-Prüfung", notice(e.message, "err")); }
  const byPath = {};
  for (const i of r.issues) (byPath[i.path] ||= []).push(i);
  openDrawer("Schema-Prüfung der Notizen", [
    notice(`${r.checked} Notizen · ${r.errors} Fehler · ${r.warnings} Warnungen. Regeln: dashboard/lib/schema.mjs`, r.errors ? "err" : "ok"),
    ...Object.entries(byPath).sort((a, b) => b[1].filter((i) => i.level === "error").length - a[1].filter((i) => i.level === "error").length).map(([p, list]) =>
      h("div", {}, noteItem(p, p, []), h("ul", { class: "files" }, list.map((i) => h("li", { class: `issue-${i.level}` }, `${i.level === "error" ? "✘" : "⚠"} ${i.msg}`))))),
  ]);
}


// ---------- IOCs (deterministisch) ----------
async function openIocs(rel, includePrivate = false) {
  let r;
  try { r = await api(`/api/incidents/iocs?path=${encodeURIComponent(rel)}${includePrivate ? "&private=1" : ""}`); }
  catch (e) { return openDrawer("IOCs", notice(e.message, "err")); }
  const boxes = [];
  const rows = r.iocs.map((i) => {
    const box = h("input", { type: "checkbox", checked: !i.inFrontmatter && i.type !== "mitre", disabled: i.inFrontmatter || i.type === "mitre" || null });
    if (!i.inFrontmatter && i.type !== "mitre") boxes.push([box, `${i.type === "email" ? "user" : i.type}:${i.value}`]);
    return h("tr", {}, h("td", {}, box), h("td", {}, i.type), h("td", { class: "mono" }, i.defanged), h("td", {}, i.inFrontmatter ? "im Frontmatter" : "neu im Text", i.note ? ` · ${i.note}` : ""));
  });
  const msg = h("div");
  const save = h("button", {}, "Ausgewählte ins Frontmatter");
  save.onclick = async () => {
    const values = boxes.filter(([b]) => b.checked).map(([, v]) => v);
    if (!values.length) return;
    try { const w = await post("/api/incidents/iocs", { path: rel, values }); msg.replaceChildren(notice(`${w.added} IOC(s) übernommen`, "ok")); setTimeout(() => openIocs(rel, includePrivate), 800); }
    catch (e) { msg.replaceChildren(notice(e.message, "err")); }
  };
  openDrawer(`IOCs – ${r.id || rel}`, [
    notice("Deterministisch extrahiert (Regex), normalisiert und defangt. Interne IPs sind standardmäßig ausgeblendet."),
    h("div", { class: "bar" }, h("label", { class: "inline" }, h("input", { type: "checkbox", checked: includePrivate, onchange: (e) => openIocs(rel, e.target.checked) }), " interne IPs zeigen")),
    r.iocs.length ? h("div", { class: "table-wrap" }, h("table", {}, h("thead", {}, h("tr", {}, ["", "Typ", "Wert (defanged)", "Status"].map((t) => h("th", {}, t)))), h("tbody", {}, rows))) : notice("Keine IOCs gefunden"),
    boxes.length ? h("div", { class: "bar" }, save, msg) : null,
    h("div", { class: "kv" }, `Passende KQL-Queries (${r.suggestions.length})`),
    r.suggestions.length ? h("div", { class: "list" }, r.suggestions.map((s) => h("div", { class: "item" },
      h("span", { class: "t" }, s.title), h("span", { class: "s" }, s.matchedTypes.join(", ")),
      h("button", { class: "mini", disabled: !s.complete || null, title: s.complete ? "mit befüllten Parametern öffnen" : "kein passender let-Parameter", onclick: () => openKql(s.path, s.overrides) }, "ausführen")))) : notice("Keine Query in der Library passt zu diesen IOC-Typen – ggf. /kql-new"),
  ], { obsidian: obsidianUrl(rel) });
}


// ---------- Firewall-Prüfer ----------
const VERDICT_CLS = { blockiert: "crit", "mit Auflagen": "warn", ok: "ok", "keine Regeln": "" };

async function loadChanges() {
  let list;
  try { list = await api("/api/changes"); } catch (e) { return $("#changes")?.replaceChildren(notice(e.message, "err")); }
  renderSimple("#changes", list, (c) => h("div", { class: "item", onclick: () => openFwCheck(c.path) },
    h("span", { class: "t" }, c.title),
    h("span", { class: "s" }, c.status || ""),
    c.check?.error ? h("span", { class: "chip warn" }, "Fehler") : c.check?.rules ? h("span", { class: `chip ${VERDICT_CLS[c.check.verdict]}` }, `${c.check.verdict} · ${c.check.rules} R`) : h("span", { class: "chip" }, "keine Regeltabelle")),
    "Noch keine Changes – „+ neu“ (/fw-change)");
}

function fwResult(r) {
  const sev = ["kritisch", "hoch", "mittel", "niedrig", "info"];
  return [
    h("div", { class: "bar" }, h("span", { class: `chip ${VERDICT_CLS[r.verdict]}` }, `Ergebnis: ${r.verdict}`), h("span", { class: "kv" }, `${r.rules} Regel(n) · ` + sev.filter((s) => r.counts[s]).map((s) => `${r.counts[s]} ${s}`).join(" · "))),
    r.parsed?.length ? h("details", {}, h("summary", { class: "kv" }, "Erkannte Regeln"), h("div", { class: "table-wrap" }, h("table", {},
      h("thead", {}, h("tr", {}, ["#", "Quelle", "Ziel", "Dienst", "Laufzeit", "Owner"].map((t) => h("th", {}, t)))),
      h("tbody", {}, r.parsed.map((x) => h("tr", {}, [x.id, x.source, x.destination, x.service, x.expiry, x.owner].map((v) => h("td", { class: "mono" }, v ?? "")))))))) : null,
    r.findings.length ? h("div", { class: "table-wrap" }, h("table", {},
      h("thead", {}, h("tr", {}, ["Regel", "Prüfung", "Schwere", "Befund", "Empfehlung"].map((t) => h("th", {}, t)))),
      h("tbody", {}, r.findings.map((f) => h("tr", {}, h("td", {}, f.rule), h("td", { class: "mono" }, f.check), h("td", {}, h("span", { class: `pill lvl-${f.severity === "info" ? "niedrig" : f.severity}` }, f.severity)), h("td", {}, f.msg), h("td", { class: "hint" }, f.fix)))))) : notice("Keine Befunde", "ok"),
  ];
}

async function openFwCheck(rel) {
  let r;
  try { r = await api(`/api/changes/fw-lint?path=${encodeURIComponent(rel)}`); } catch (e) { return openDrawer(rel, notice(e.message, "err")); }
  const msg = h("div");
  openDrawer(`Firewall-Prüfung – ${rel.split("/").pop()}`, [
    notice("Deterministische Prüfung gegen methodik/firewall-policy.json – Any-Regeln, Admin-Zugänge aus dem Internet, Netzgrößen, unsichere Protokolle, Portbereiche, Laufzeit, Owner, Begründung, Dubletten."),
    !r.rules ? notice("Keine Regeltabelle gefunden. Erwartet wird eine Tabelle mit den Spalten Quelle | Ziel | Port/Proto | … (Vorlage change.md).", "err") : null,
    ...fwResult(r),
    h("div", { class: "bar" },
      h("button", { onclick: async () => { try { await post("/api/changes/fw-lint", { path: rel }); msg.replaceChildren(notice("Abschnitt „Prüfung (automatisch)“ in die Notiz geschrieben", "ok")); loadChanges(); } catch (e) { msg.replaceChildren(notice(e.message, "err")); } } }, "Prüfung in Notiz schreiben"),
      h("button", { class: "ghost", onclick: () => runCommand("fw-change", `"vault/${state.config.cockpitFolder}/${rel}" Rückfragen und ServiceNow-Text auf Basis der automatischen Prüfung ergänzen`) }, "Ticket-Text erstellen (/fw-change)"), msg),
  ], { obsidian: obsidianUrl(rel) });
}

function openFwPaste() {
  const ta = h("textarea", { rows: 8, placeholder: "Regeln als Markdown-Tabelle oder CSV (Semikolon) einfügen, Kopfzeile z. B.:\nQuelle;Ziel;Port/Proto;Begründung;Laufzeit;Owner\n10.1.2.0/24;10.9.0.5;443/tcp;Zugriff Fachanwendung auf API;2027-06-30;Team X" });
  const out = h("div");
  const run = h("button", {}, "Prüfen");
  run.onclick = async () => { try { out.replaceChildren(...fwResult(await post("/api/changes/fw-lint", { text: ta.value }))); } catch (e) { out.replaceChildren(notice(e.message, "err")); } };
  openDrawer("Firewall-Regeln prüfen (ohne Notiz)", [notice("Nichts wird gespeichert – reine Prüfung."), ta, h("div", { class: "bar" }, run), out]);
  ta.focus();
}


// ---------- Threat Models & MITRE (deterministisch) ----------
async function openTm(rel) {
  let r;
  try { r = await api(`/api/tm/check?path=${encodeURIComponent(rel)}`); } catch (e) { return openDrawer(rel, notice(e.message, "err")); }
  const msg = h("div");
  const s = r.stats;
  openDrawer(`Threat Model – ${r.system || rel}`, [
    notice(`${s.elements} Elemente · ${s.flows} Datenflüsse (${s.boundaryFlows} über Trust Boundaries) · ${s.threats} Threats · ${s.controls} Controls`, r.errors ? "err" : "ok"),
    r.issues.length ? h("ul", { class: "files" }, r.issues.map((i) => h("li", { class: `issue-${i.level}` }, `${i.level === "error" ? "✘" : "⚠"} ${i.where}: ${i.msg}`))) : notice("Keine Befunde in Struktur, Referenzen und Bewertung", "ok"),
    r.riskCandidates.length ? h("div", {}, h("div", { class: "kv" }, `Risiko-Kandidaten (L×K ≥ 10 ohne Control): ${r.riskCandidates.length}`),
      h("div", { class: "list" }, r.riskCandidates.map((c) => h("div", { class: "item" }, h("span", { class: "t" }, `${c.id}: ${c.scenario}`), h("span", { class: `pill lvl-${c.level}` }, c.score),
        h("button", { class: "mini ghost", onclick: () => runCommand("risk-new", `Aus Threat Model ${r.system}, ${c.id}: ${c.scenario}`) }, "/risk-new"))))) : null,
    h("div", { class: "bar" },
      h("button", { disabled: r.errors ? true : null, title: r.errors ? "erst Fehler beheben" : "", onclick: async () => {
        try { const x = await post("/api/tm/export", { path: rel }); msg.replaceChildren(notice(`Export geschrieben: ${x.written} (${x.threats} Threats, ${x.controls} Controls) – Import in Precogly`, "ok")); }
        catch (e) { msg.replaceChildren(notice(e.message, "err")); }
      } }, "CycloneDX für Precogly exportieren"),
      h("button", { class: "ghost", onclick: () => openMitre() }, "MITRE-Abdeckung"), msg),
  ], { obsidian: obsidianUrl(rel) });
}

async function openMitre() {
  let r;
  try { r = await api("/api/mitre-coverage"); } catch (e) { return openDrawer("MITRE-Abdeckung", notice(e.message, "err")); }
  const cls = { lücke: "crit", teilweise: "warn", entwurf: "warn", abgedeckt: "ok" };
  openDrawer("MITRE-Abdeckung (Threat Models × KQL-Library)", [
    notice(`${r.techniques} Techniken · ${r.covered} abgedeckt (getestet/produktiv) · ${r.draft} nur Entwurf · ${r.partial} teilweise (nur Haupttechnik) · ${r.gaps} Lücken`, r.gaps ? "err" : "ok"),
    r.rows.length ? h("div", { class: "table-wrap tall" }, h("table", {},
      h("thead", {}, h("tr", {}, ["Technik", "Abdeckung", "Threats", "Queries", ""].map((t) => h("th", {}, t)))),
      h("tbody", {}, r.rows.map((x) => h("tr", {},
        h("td", { class: "mono" }, x.technique),
        h("td", {}, h("span", { class: `chip ${cls[x.coverage]}` }, x.coverage)),
        h("td", {}, x.threats.map((t) => `${t.system}/${t.threat}${t.score ? ` (${t.score})` : ""}`).join(", ")),
        h("td", {}, [...x.queries, ...x.parentQueries].map((q) => h("div", {}, h("a", { href: "#", onclick: (e) => { e.preventDefault(); openNote(q.path); } }, q.title), h("span", { class: "hint" }, ` ${q.status}`)))),
        h("td", {}, x.coverage !== "abgedeckt" ? h("button", { class: "mini ghost", onclick: () => runCommand("kql-new", `Detection für MITRE ${x.technique} (Threats: ${x.threats.map((t) => `${t.system}/${t.threat}`).join(", ")})`) }, "/kql-new") : null)))))) : notice("Noch keine MITRE-Techniken in Threat Models (Spalte MITRE in der Threats-Tabelle)."),
  ]);
}


// ---------- Mindeststandard ----------
async function openMs() {
  let r;
  try { r = await api("/api/ms"); } catch (e) { return openDrawer("Mindeststandard", notice(e.message, "err")); }
  const msg = h("div");
  const build = h("button", { class: r.index ? "ghost" : "" }, r.index ? "Index neu bauen" : "Index bauen");
  build.onclick = async () => { build.disabled = true; try { const x = await post("/api/ms/build"); msg.replaceChildren(notice(`${x.count} Anforderungen indiziert`, "ok")); setTimeout(openMs, 600); } catch (e) { msg.replaceChildren(notice(e.message, "err")); } build.disabled = false; };
  const insp = h("button", { class: "ghost" }, "Muster prüfen");
  insp.onclick = async () => { try { const x = await api("/api/ms/inspect"); msg.replaceChildren(pre(JSON.stringify(x, null, 2))); } catch (e) { msg.replaceChildren(notice(e.message, "err")); } };
  if (!r.index) return openDrawer("Mindeststandard", [notice("Noch kein Index. Mindeststandard nach methodik/quellen/ legen → „Quellen extrahieren“ → „Index bauen“. Muster in methodik/mindeststandard.json."), h("div", { class: "bar" }, build, insp), msg]);
  const q = h("input", { type: "search", placeholder: "Suchen: ID oder Stichworte …" });
  const results = h("div", { class: "list" });
  q.oninput = async () => { if (q.value.trim().length < 2) return results.replaceChildren(); const x = await api(`/api/ms?q=${encodeURIComponent(q.value)}`); results.replaceChildren(...x.results.map((y) => h("div", { class: "item", title: y.text }, h("span", { class: "mono" }, y.id), h("span", { class: "t" }, y.title), h("span", { class: "s" }, `${y.level || "–"} · S. ${y.page ?? "?"}`)))); };
  const cv = r.coverage;
  const stCls = { erfüllt: "ok", ausnahme: "warn", geplant: "", offen: "crit", "n/a": "" };
  openDrawer("Mindeststandard", [
    notice(`${r.index.count} Anforderungen · ${Object.entries(r.index.byLevel).map(([k, v]) => `${v} ${k}`).join(" · ")} · Stand ${new Date(r.index.builtAt).toLocaleString("de-DE")}`, "ok"),
    h("div", { class: "bar" }, build, insp), msg, q, results,
    h("div", { class: "kv" }, `Referenzen im Vault: ${r.references.total} geprüft, ${r.references.unknown.length} unbekannt`),
    r.references.unknown.length ? h("ul", { class: "files" }, r.references.unknown.map((u) => h("li", { class: "issue-error" }, `✘ ${u.where}: „${u.ref}“ (${u.kind})`))) : null,
    h("div", { class: "kv" }, `Abdeckung je Projekt (${cv.projects.length} Anforderungslisten)`),
    cv.rows.length ? h("div", { class: "table-wrap tall" }, h("table", {},
      h("thead", {}, h("tr", {}, h("th", {}, "Ref"), h("th", {}, "Anforderung"), cv.projects.map((p) => h("th", {}, p.name)))),
      h("tbody", {}, cv.rows.map((x) => h("tr", {}, h("td", { class: "mono" }, x.id, x.known ? null : h("span", { class: "issue-warn", title: "nicht im Index" }, " ⚠")), h("td", {}, x.title || ""),
        cv.projects.map((p) => h("td", {}, x.cells[p.name] ? h("span", { class: `chip ${stCls[x.cells[p.name]] || ""}` }, x.cells[p.name]) : "")))))))
      : notice("Noch keine Anforderungslisten (/requirements <projekt>)."),
  ]);
}


// ---------- Cloud-Checks ----------
function renderCloudChecks(list) {
  const sevCls = { kritisch: "kritisch", hoch: "hoch", mittel: "mittel", niedrig: "niedrig", info: "niedrig" };
  renderSimple("#cloudChecks", [...list].sort((a, b) => ["kritisch", "hoch", "mittel", "niedrig", "info"].indexOf(a.severity) - ["kritisch", "hoch", "mittel", "niedrig", "info"].indexOf(b.severity)), (c) =>
    h("div", { class: "item", onclick: () => openCloudCheck(c.id), title: c.description },
      h("span", { class: `pill lvl-${sevCls[c.severity]}` }, c.severity),
      h("span", { class: "t" }, c.title),
      c.errors.length ? h("span", { class: "chip crit" }, "ungültig") : c.last ? (c.last.error ? h("span", { class: "chip crit", title: c.last.error }, "Fehler") : h("span", { class: `chip ${c.last.count ? (["kritisch", "hoch"].includes(c.severity) ? "crit" : "warn") : "ok"}` }, `${c.last.count}`)) : h("span", { class: "chip" }, "–"),
      h("button", { class: "mini ghost act", onclick: (e) => { e.stopPropagation(); runCloudCheck(c.id, e.target); } }, "▶")), "Keine Checks in cloud-checks/");
}

async function runCloudCheck(id, btn) {
  if (btn) { btn.disabled = true; btn.textContent = "…"; }
  try { await post("/api/cloud-checks/run", { id }); } catch (e) { openDrawer("Cloud-Check", notice(e.message, "err")); }
  if (btn) { btn.disabled = false; btn.textContent = id === "all" ? "alle ausführen" : "▶"; }
  await loadOverview(true);
  if (id !== "all") openCloudCheck(id);
}

async function openCloudCheck(id) {
  let c;
  try { c = await api(`/api/cloud-checks/${id}`); } catch (e) { return openDrawer(id, notice(e.message, "err")); }
  const rows = c.last?.rows || [];
  const cols = Object.keys(rows[0] || {});
  const cell = (k, v) => (k === "subscriptionId" ? scopeLabel(`azure:${v}`) : k === "account" ? scopeLabel(`aws:${v}`) : v == null ? "" : typeof v === "object" ? JSON.stringify(v) : String(v));
  openDrawer(`Cloud-Check: ${c.title}`, [
    notice(`${c.description} Empfehlung: ${c.remediation}`),
    c.errors.length ? notice(`Check ungültig: ${c.errors.join("; ")}`, "err") : null,
    h("div", { class: "bar" }, h("button", { onclick: () => runCloudCheck(id) }, "Jetzt ausführen"), h("span", { class: "kv" }, c.last ? `Letzter Lauf ${new Date(c.last.at).toLocaleString("de-DE")} · ${c.last.error ? "Fehler" : `${c.last.count} Treffer${c.last.truncated ? " (gekürzt)" : ""}`}` : "noch nicht ausgeführt")),
    c.last?.error ? notice(c.last.error, "err") : null,
    rows.length ? h("div", { class: "table-wrap tall" }, h("table", {}, h("thead", {}, h("tr", {}, cols.map((k) => h("th", {}, k)))), h("tbody", {}, rows.slice(0, 300).map((r) => h("tr", {}, cols.map((k) => h("td", { class: "mono" }, cell(k, r[k])))))))) : c.last && !c.last.error ? notice("Keine Treffer", "ok") : null,
    h("details", {}, h("summary", { class: "kv" }, `Query (cloud-checks/${c.file})`), pre(c.query)),
  ], { obsidian: c.last && !c.last.error ? obsidianUrl(`80-Cloud/checks/${id}.md`) : null });
}



const fmtTok = (n) => (n == null ? "–" : n >= 1e6 ? `${(n / 1e6).toFixed(2)} Mio.` : n >= 1e4 ? `${Math.round(n / 1000)}k` : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n));
const fmtCost = (c) => (c ? `${c.amount.toFixed(2)} ${c.currency}${c.source === "preise" ? "*" : ""}` : "–");

// ---------- Diagnose ----------
async function openDoctor(full = false) {
  openDrawer("Diagnose", notice(full ? "Prüfe inkl. az-Anmeldung, Resource Graph und Sentinel … (bis ~1 Minute)" : "Prüfe …"));
  let r;
  try { r = await api(`/api/doctor${full ? "" : "?quick=1"}`); } catch (e) { return openDrawer("Diagnose", notice(e.message, "err")); }
  const cls = { ok: "ok", warn: "warn", fail: "crit", skip: "" };
  const label = { ok: "ok", warn: "Hinweis", fail: "Fehler", skip: "–" };
  const groups = [...new Set(r.checks.map((c) => c.group))];
  openDrawer("Diagnose", [
    notice(`${r.summary.ok} ok · ${r.summary.warn} Hinweise · ${r.summary.fail} Fehler${full ? "" : " · Cloud-Anmeldung nicht geprüft"}`, r.summary.fail ? "err" : r.summary.warn ? "" : "ok"),
    ...groups.map((g) => h("div", {}, h("h4", {}, g), ...r.checks.filter((c) => c.group === g).map((c) =>
      h("div", { class: "item static" }, h("span", { class: `chip ${cls[c.status]}` }, label[c.status]), h("span", { class: "t" }, h("b", {}, c.name), c.detail ? ` – ${c.detail}` : "",
        c.fix && c.status !== "ok" ? h("div", { class: "kv mono" }, `→ ${c.fix}`) : null))))),
    full ? null : h("div", { class: "bar" }, h("button", { onclick: () => openDoctor(true) }, "Vollständig prüfen (az, Sentinel, gh)")),
  ]);
}

// ---------- Retro-Kennzahlen ----------
async function openRetro() {
  let s;
  try { s = await api("/api/retro-stats?days=14"); } catch (e) { return openDrawer("Kennzahlen", notice(e.message, "err")); }
  openDrawer("Cockpit-Kennzahlen (14 Tage)", [
    h("div", { class: "kpis drawer-kpis" }, [["Jobs", s.total], ["Erfolg", `${s.successPct} %`], ["Rückgängig", `${s.revertPct} %`], ["Nacharbeit", s.rework ?? "–"], ["Tokens 14 T.", fmtTok(s.usage?.total?.tokens)], ["Tokens heute", fmtTok(s.usage?.today?.tokens)]].map(([k, v]) => h("div", { class: "kpi" }, h("div", { class: "v" }, String(v)), h("div", { class: "l" }, k)))),
    s.commands.length ? h("div", { class: "table-wrap" }, h("table", {},
      h("thead", {}, h("tr", {}, ["Command", "Läufe", "Erfolg", "Rückg.", "Nacharb.", "Lint", "Median s"].map((x) => h("th", {}, x)))),
      h("tbody", {}, s.commands.map((c) => h("tr", { class: c.flag ? "warnrow" : "" }, h("td", {}, `/${c.command}${c.flag ? " ⚠" : ""}`), h("td", {}, String(c.runs)), h("td", {}, `${c.successPct} %`), h("td", {}, String(c.reverted)), h("td", {}, String(c.rework)), h("td", {}, String(c.lintErrors)), h("td", {}, String(c.medianSec ?? "–"))))))) : notice("Noch keine Jobs im Zeitraum"),
    s.usage?.runs ? h("div", {}, h("h4", {}, "Tokenverbrauch je Command"), h("div", { class: "table-wrap" }, h("table", {},
      h("thead", {}, h("tr", {}, ["Command", "Aufrufe", "Tokens", "Median/Aufruf", "Output", "Cache", "Kosten"].map((x) => h("th", {}, x)))),
      h("tbody", {}, s.usage.commands.map((c) => h("tr", {}, h("td", {}, c.command === "ra-map" ? "ra-map (Vorab)" : `/${c.command}`), h("td", {}, String(c.runs)), h("td", {}, fmtTok(c.total)), h("td", {}, fmtTok(c.median)), h("td", {}, fmtTok(c.usage.output)), h("td", {}, `${c.cacheShare} %`), h("td", {}, fmtCost(c.cost)))))))) : notice("Noch keine Token-Messwerte – opencode muss `run --format json` unterstützen (Diagnose prüft das)."),
    s.repeatedArgs.length ? h("div", {}, h("h4", {}, "Wiederkehrende Argumente"), h("ul", {}, s.repeatedArgs.map((r) => h("li", {}, `/${r.command} „${r.args}“ × ${r.n}`)))) : null,
    h("div", { class: "bar" }, h("button", { onclick: () => runCommand("cockpit-retro", "") }, "/cockpit-retro starten")),
  ]);
}

// ---------- Commands & Jobs ----------
const GROUPS = [
  ["Tag & Vault", ["daily", "deadlines", "triage", "tidy", "weekly"]],
  ["Risiko", ["risk-new", "risk-review", "risk-assessment", "ra-mapping"]],
  ["Incident", ["incident-new", "incident-enrich", "incident-timeline", "incident-report"]],
  ["Threat Modeling", ["threatmodel", "tm-import"]],
  ["Detection / KQL", ["kql-new", "kql-find", "kql-run"]],
  ["Systeme & Anforderungen", ["system-new", "requirements", "gate-review", "exception-new"]],
  ["Architektur & Cloud", ["review", "adr", "fw-change", "cloud-check"]],
  ["GitHub", ["repo-status"]],
  ["Berichte & Cockpit", ["report-monthly", "cockpit-retro"]],
];
async function loadCommands() {
  state.commands = await api("/api/commands");
  const known = new Set(GROUPS.flatMap(([, l]) => l));
  const groups = [...GROUPS, ["Weitere", state.commands.map((c) => c.name).filter((n) => !known.has(n))]];
  $("#cmdSelect").replaceChildren(...groups.filter(([, l]) => l.length).map(([label, names]) =>
    h("optgroup", { label }, names.filter((n) => state.commands.some((c) => c.name === n)).map((n) => h("option", { value: n }, `/${n}`)))));
  updateCmdDesc();
}
function updateCmdDesc() {
  const c = state.commands.find((x) => x.name === $("#cmdSelect").value);
  $("#cmdDesc").textContent = c ? `${c.description}${c.agent ? `  ·  Agent: ${c.agent}` : ""}` : "";
}
function prefill(name) {
  $("#cmdSelect").value = name;
  updateCmdDesc();
  $("#cmdArgs").focus();
  $("#actionsCard").scrollIntoView({ behavior: "smooth", block: "center" });
}
async function runCommand(name, args = "") {
  try {
    const job = await post("/api/jobs", { command: name, args });
    showJob(job.id);
    loadJobs();
  } catch (e) { openDrawer(`/${name}`, notice(`Fehler: ${e.message}`, "err")); }
}

function colorDiff(text) {
  const out = h("pre", { class: "diff" });
  for (const line of text.split("\n")) {
    const cls = line.startsWith("+") && !line.startsWith("+++") ? "diff-add" : line.startsWith("-") && !line.startsWith("---") ? "diff-del" : line.startsWith("@@") ? "diff-hunk" : "";
    out.append(h("span", { class: cls }, line + "\n"));
  }
  return out;
}

function showJob(id) {
  clearInterval(state.pollTimer);
  let lastStatus = null, diffNode = null;
  const tick = async () => {
    let j;
    try { j = await api(`/api/jobs/${id}`); } catch { clearInterval(state.pollTimer); return; }
    const kv = (k, v) => h("span", { class: "kv" }, `${k}: `, h("b", {}, v));
    const bar = h("div", { class: "bar" },
      kv("Status", j.status + (j.position ? ` (Position ${j.position})` : "") + (j.exitCode != null ? ` · Exit ${j.exitCode}` : "")),
      kv("Agent", j.agent || "–"),
      j.reservedId ? kv("ID", j.reservedId) : null,
      j.tokens != null ? h("span", { class: "kv", title: j.usage ? `Input ${j.usage.input} · Output ${j.usage.output} · Reasoning ${j.usage.reasoning} · Cache gelesen ${j.usage.cacheRead} · Cache geschrieben ${j.usage.cacheWrite} · ${j.usage.tools} Werkzeugaufrufe` : "" }, "Tokens: ", h("b", {}, fmtTok(j.tokens))) : null,
      j.resumeOf ? kv("Fortsetzung", "ja") : null);
    const actions = h("div", { class: "bar" });
    if (["running", "queued"].includes(j.status)) actions.append(h("button", { class: "ghost", onclick: async () => { await post(`/api/jobs/${id}/cancel`); tick(); } }, "Abbrechen"));
    if (j.files?.length) {
      actions.append(h("button", { class: "ghost", onclick: async () => {
        try { const d = await api(`/api/jobs/${id}/diff`); diffNode.replaceChildren(d.patch ? colorDiff(d.patch) : notice("Keine Änderungen")); }
        catch (e) { diffNode.replaceChildren(notice(e.message, "err")); }
      } }, "Änderungen anzeigen"));
      if (!j.revertedBy) actions.append(confirmButton("Rückgängig", "Wirklich rückgängig?", async () => {
        try { await post(`/api/jobs/${id}/revert`); loadOverview(true); tick(); }
        catch (e) { diffNode.replaceChildren(notice(e.message, "err")); }
      }, "ghost"));
    }
    if (j.resumable) actions.append(h("button", { title: "Im Cockpit in derselben opencode-Session weitermachen – bereits Erledigtes wird nicht wiederholt", onclick: async (e) => {
      e.target.disabled = true;
      try { const nj = await post(`/api/jobs/${id}/resume`); loadJobs(); showJob(nj.id); }
      catch (err) { e.target.disabled = false; diffNode.replaceChildren(notice(err.message, "err")); }
    } }, "Fortsetzen"));
    if (j.resumedBy) actions.append(h("button", { class: "ghost", onclick: () => showJob(j.resumedBy) }, "→ Fortsetzung"));
    if (!["running", "queued"].includes(j.status)) {
      actions.append(h("button", { class: "ghost", title: j.handoff, onclick: async (e) => {
        const cmd = `cd ~/security-cockpit && ${j.handoff}`;
        try { await navigator.clipboard.writeText(cmd); e.target.textContent = "Befehl kopiert ✔"; } catch { e.target.textContent = cmd; }
      } }, "Im Terminal fortsetzen"));
      if (j.logPath) actions.append(h("button", { class: "ghost", onclick: () => openNote(j.logPath) }, "Job-Log"));
    }
    const nodes = [pre(`/${j.command} ${j.args || ""}`), bar, actions];
    if (j.gitNote) nodes.push(notice(j.gitNote));
    if (j.revertedBy) nodes.push(notice(`Rückgängig gemacht (${j.revertedBy.slice(0, 8)})`, "ok"));
    if (j.files?.length) nodes.push(h("div", {}, h("div", { class: "kv" }, `Geänderte Dateien (${j.files.length})`), h("ul", { class: "files" }, j.files.map((f) => h("li", {}, `${f.status}  ${f.path}`)))));
    if (j.lint && !j.lint.error) nodes.push(j.lint.issues.length
      ? h("div", { class: `notice ${j.lint.errors ? "err" : ""}` }, h("b", {}, `Schema-Prüfung: ${j.lint.errors} Fehler, ${j.lint.warnings} Warnungen`), h("ul", { class: "files" }, j.lint.issues.map((i) => h("li", { class: `issue-${i.level}` }, `${i.level === "error" ? "✘" : "⚠"} ${i.path}: ${i.msg}`))))
      : notice(`Schema-Prüfung: ${j.lint.checked} geänderte Notiz(en) ohne Befund`, "ok"));
    if (/^#+\s*(Offene Entscheidungen|Rückfragen)/m.test((j.output || "").slice(-4000)) && j.status !== "running") nodes.push(notice("Der Agent hat offene Entscheidungen/Rückfragen ausgegeben – siehe Ende der Ausgabe. Zum Klären: „Im Terminal fortsetzen“."));
    diffNode = diffNode || h("div");
    nodes.push(pre(j.output || (j.status === "queued" ? "… wartet in der Warteschlange" : "… läuft")), diffNode);
    openDrawer(`Job /${j.command}`, nodes);
    const body = $("#drawerBody");
    if (j.status === "running") body.scrollTop = body.scrollHeight;
    if (!["running", "queued"].includes(j.status)) { clearInterval(state.pollTimer); if (lastStatus !== j.status) { loadJobs(); loadOverview(true); } }
    lastStatus = j.status;
  };
  tick();
  state.pollTimer = setInterval(tick, 1500);
}

async function loadJobs() {
  const jobs = await api("/api/jobs").catch(() => []);
  renderSimple("#jobs", jobs.slice(0, 10), (j) => h("div", { class: "item", onclick: () => showJob(j.id) },
    h("span", { class: "t mono" }, `/${j.command} ${j.args || ""}`),
    j.files?.length ? h("span", { class: "s" }, `${j.files.length} Dat.`) : null,
    j.tokens != null ? h("span", { class: "s", title: "Tokens" }, fmtTok(j.tokens)) : null,
    h("span", { class: `s status-${j.status}` }, j.revertedBy ? "rückgängig" : j.status),
    h("span", { class: "s" }, new Date(j.queuedAt).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" }))), "Noch keine Jobs");
}

// ---------- KQL direkt ----------
async function openKql(rel, presets = {}) {
  let note;
  try { note = await api(`/api/kql?path=${encodeURIComponent(rel)}`); }
  catch (e) { return openDrawer(rel, notice(e.message, "err")); }
  const inputs = {};
  const engine = h("select", {}, h("option", { value: "loganalytics" }, "Log Analytics / Sentinel (az)"),
    state.config.huntingEnabled ? h("option", { value: "hunting" }, "Advanced Hunting (Graph)") : null);
  engine.value = note.engine;
  if (!state.config.huntingEnabled) engine.disabled = true;
  const timespan = h("input", { value: "P7D", placeholder: "P7D / PT12H" });
  const params = h("div", { class: "params" }, note.params.map((p) => {
    inputs[p.name] = h("input", { value: presets[p.name] ?? p.value, class: presets[p.name] != null ? "preset" : null });
    return h("label", {}, `${p.name}${p.comment ? ` – ${p.comment}` : ""}`, inputs[p.name]);
  }));
  const result = h("div");
  const run = h("button", {}, "Ausführen");
  run.onclick = async () => {
    run.disabled = true;
    result.replaceChildren(notice("läuft …"));
    const overrides = Object.fromEntries(Object.entries(inputs).map(([k, el]) => [k, el.value]));
    try {
      const r = await post("/api/kql/run", { path: rel, overrides, engine: engine.value, timespan: timespan.value.trim() });
      result.replaceChildren(...renderKqlResult(r));
    } catch (e) { result.replaceChildren(notice(e.message, "err")); }
    finally { run.disabled = false; }
  };
  const last = note.lastRun ? notice(`Zuletzt: ${new Date(note.lastRun.at).toLocaleString("de-DE")} · ${note.lastRun.error ? "Fehler: " + note.lastRun.error : note.lastRun.rows + " Zeilen"}`) : null;
  const missing = state.tables ? (state.overview?.kql.find((k) => k.path === rel)?.tables || []).filter((t) => !state.tables.has(t.toLowerCase())) : [];
  openDrawer(`KQL: ${note.title}`, [
    h("div", { class: "bar" }, h("label", {}, "Engine", engine), h("label", {}, "Zeitraum (ISO 8601)", timespan)),
    missing.length ? notice(`Im Workspace ohne Daten (30 Tage): ${missing.join(", ")} – die Query liefert vermutlich nichts oder schlägt fehl. Defender-XDR-Tabellen sind nur da, wenn sie über den Defender-XDR-Connector nach Sentinel gestreamt werden.`, "err") : null,
    note.params.length ? h("div", {}, h("div", { class: "kv" }, "Parameter"), params) : notice("Keine let-Parameter erkannt"),
    h("div", { class: "bar" }, run, h("button", { class: "ghost", onclick: () => runCommand("kql-run", `"${rel}"`) }, "Ausführen + vom LLM auswerten")),
    last, pre(note.query), result,
  ], { obsidian: obsidianUrl(rel) });
}

function renderKqlResult(r) {
  const cols = r.columns.slice(0, 20);
  const cell = (v) => (v == null ? "" : typeof v === "object" ? JSON.stringify(v) : String(v)).slice(0, 300);
  const md = () => `| ${cols.join(" | ")} |\n|${cols.map(() => "---").join("|")}|\n` + r.rows.slice(0, 50).map((row) => `| ${cols.map((c) => cell(row[c]).replace(/\|/g, "\\|").replace(/\n/g, " ")).join(" | ")} |`).join("\n");
  return [
    h("div", { class: "bar" },
      h("span", { class: "kv" }, h("b", {}, `${r.total} Zeilen`), ` · ${r.engine} · ${r.timespan} · ${r.ms} ms${r.truncated ? " · gekürzt" : ""}`),
      h("button", { class: "mini ghost", onclick: async (e) => { try { await navigator.clipboard.writeText(md()); e.target.textContent = "kopiert ✔"; } catch { /* */ } } }, "Als Markdown kopieren")),
    r.total ? h("div", { class: "table-wrap" }, h("table", {}, h("thead", {}, h("tr", {}, cols.map((c) => h("th", {}, c)))),
      h("tbody", {}, r.rows.slice(0, 500).map((row) => h("tr", {}, cols.map((c) => h("td", { class: "mono" }, cell(row[c])))))))) : notice("Keine Treffer", "ok"),
  ];
}

async function checkTables(btn) {
  btn.disabled = true;
  $("#kqlTablesMsg").textContent = "frage Workspace ab …";
  try {
    const r = await api("/api/kql/tables?refresh=1");
    state.tables = new Set(r.tables.map((t) => t.name.toLowerCase()));
    const used = [...new Set((state.overview?.kql || []).flatMap((k) => k.tables))];
    const missing = used.filter((t) => !state.tables.has(t.toLowerCase()));
    $("#kqlTablesMsg").textContent = `${r.tables.length} Tabellen mit Daten im Workspace.${missing.length ? ` In der Library verwendet, aber ohne Daten: ${missing.join(", ")}` : " Alle in der Library verwendeten Tabellen haben Daten."}`;
    renderKql(state.overview?.kql || []);
  } catch (e) { $("#kqlTablesMsg").textContent = `Fehler: ${e.message}`; }
  btn.disabled = false;
}

// ---------- Risk Assessments ----------
function renderAssessments(list) {
  if (!list.length) return $("#assessments").replaceChildren(h("div", { class: "hint" }, "Noch keine Assessments. Titel eingeben → „Anlegen“ → Dateien in den input-Ordner legen."));
  const chip = (text, cls = "") => h("span", { class: `chip ${cls}` }, text);
  $("#assessments").replaceChildren(h("table", {},
    h("thead", {}, h("tr", {}, ["Assessment", "Status", "Fortschritt", ""].map((t) => h("th", {}, t)))),
    h("tbody", {}, list.map((a) => h("tr", {},
      h("td", {}, h("a", { href: "#", onclick: (e) => { e.preventDefault(); openNote(`${a.folder}/assessment.md`); } }, `${a.id} ${a.title}`), h("div", { class: "hint mono" }, `${a.folder}/input/`)),
      h("td", {}, a.status, a.error ? h("div", { class: "issue-error" }, a.error) : null),
      h("td", {}, h("div", { class: "chips" },
        chip(`${a.inputFiles} Eingänge`, a.inputFiles ? "ok" : "warn"),
        chip(a.extractCurrent ? "extrahiert" : "nicht extrahiert", a.extractCurrent ? "ok" : "warn"),
        a.risks ? chip(`${a.risks} Risiken`, "ok") : chip("nicht bewertet"),
        a.risks ? chip(`${a.approved} freigegeben`, a.approved ? "ok" : "warn") : null,
        a.exported ? chip(`${a.exported} exportiert`, "ok") : null,
        a.riskError ? chip("risks.json fehlerhaft", "warn") : null)),
      h("td", { class: "actions" },
        h("button", { class: "mini ghost", disabled: !a.inputFiles || null, onclick: (e) => raExtract(a.id, e.target) }, "Extrahieren"),
        h("button", { class: "mini ghost", disabled: !a.extractCurrent || null, onclick: () => raRun(a.id) }, a.risks ? "Neu bewerten" : "Bewerten"),
        h("button", { class: "mini", disabled: !a.risks || null, onclick: () => raReview(a.id) }, "Freigabe & Export"),
        a.hasReport ? h("button", { class: "mini ghost", onclick: () => openNote(`${a.folder}/report.md`) }, "Bericht") : null),
    )))));
}

async function raCreate() {
  const title = $("#raTitle").value.trim();
  if (!title) return;
  try {
    const a = await post("/api/assessments", { title });
    $("#raTitle").value = "";
    $("#raMsg").textContent = `✔ ${a.id} angelegt – Dateien ablegen in: ${state.config.cockpitFolder}/${a.folder}/input/`;
    loadOverview(true);
  } catch (e) { $("#raMsg").textContent = `Fehler: ${e.message}`; }
}
async function raExtract(id, btn) {
  btn.disabled = true; btn.textContent = "extrahiert …";
  try {
    const r = await post(`/api/assessments/${id}/extract`);
    $("#raMsg").textContent = `${id}: ${r.processed.length} extrahiert, ${r.skipped.length} unverändert${r.errors.length ? `, ${r.errors.length} Fehler: ${r.errors.map((x) => `${x.file} (${x.error})`).join("; ")}` : ""}${(r.warnings || []).length ? ` · Hinweise: ${r.warnings.map((x) => `${x.file}: ${x.msg}`).join("; ")}` : ""}`;
  } catch (e) { $("#raMsg").textContent = `Fehler: ${e.message}`; }
  loadOverview(true);
}
async function raRun(id) {
  try { const job = await post(`/api/assessments/${id}/run`, {}); showJob(job.id); loadJobs(); }
  catch (e) { $("#raMsg").textContent = `Fehler: ${e.message}`; }
}

async function raReview(id) {
  let res;
  try { res = await api(`/api/assessments/${id}/risks`); } catch (e) { return openDrawer(id, notice(e.message, "err")); }
  const data = res.data;
  const issuesBy = {};
  for (const i of res.issues) (issuesBy[i.key] ||= []).push(i);
  const boxes = {};
  const rows = data.risks.map((r) => {
    const exported = !!r.export;
    boxes[r.key] = h("input", { type: "checkbox", checked: r.approved === true, disabled: exported || null });
    const lvl = levelOf(r.likelihood * r.consequence);
    return h("tr", { class: `risk-row ${exported ? "exported" : ""}` },
      h("td", {}, boxes[r.key]),
      h("td", { class: "mono" }, r.key),
      h("td", {}, h("b", {}, r.title), h("div", { class: "hint" }, r.scenario || ""),
        (issuesBy[r.key] || []).map((i) => h("div", { class: `issue-${i.level}` }, `${i.level === "error" ? "✘" : "⚠"} ${i.msg}`)),
        (r.sources || []).length ? h("div", { class: "hint mono" }, (r.sources || []).map((s) => `${s.file} ${s.location || ""}`).join(" · ")) : null),
      h("td", {}, h("span", { class: `pill lvl-${lvl}` }, `${r.likelihood}×${r.consequence}=${r.likelihood * r.consequence}`)),
      h("td", {}, r.treatment || "", r.residual_score ? h("div", { class: "hint" }, `Rest ${r.residual_score}`) : null),
      h("td", {}, (r.minimum_standard || []).join(", ")),
      h("td", {}, exported ? `→ ${r.export.register_id || r.export.mode}` : r.owner || ""));
  });
  const msg = h("div");
  const save = h("button", {}, "Freigabe speichern");
  save.onclick = async () => {
    const approvals = Object.fromEntries(Object.entries(boxes).map(([k, b]) => [k, b.checked]));
    try { const r = await post(`/api/assessments/${id}/approve`, { approvals }); msg.replaceChildren(notice(`${r.changed} Änderung(en) gespeichert`, "ok")); loadOverview(true); }
    catch (e) { msg.replaceChildren(notice(e.message, "err")); }
  };
  const mode = h("select", {}, h("option", { value: "staging" }, "Staging-Datei (Register bleibt unverändert)"), h("option", { value: "append" }, "Direkt ins Register anhängen"));
  const preview = h("div");
  const doExport = async (dryRun, force = false) => {
    try {
      await save.onclick();
      const r = await post(`/api/assessments/${id}/export`, { mode: mode.value, dryRun, force });
      preview.replaceChildren(...renderExport(r, dryRun));
      if (!dryRun) loadOverview(true);
    } catch (e) {
      const w = e.details?.warnings || [];
      preview.replaceChildren(notice(e.message, "err"), ...w.map((x) => notice(x.msg, "err")),
        w.some((x) => x.code === "drawings") && mode.value === "append" ? confirmButton("Trotzdem anhängen (Diagramme gehen verloren!)", "Wirklich? Backup wird angelegt", () => doExport(false, true), "ghost") : null);
    }
  };
  openDrawer(`${id} – Freigabe & Export`, [
    notice("Nur angehakte Risiken ohne Fehler werden exportiert. Bereits exportierte Risiken sind gesperrt."),
    h("div", { class: "table-wrap tall" }, h("table", {},
      h("thead", {}, h("tr", {}, ["✓", "Key", "Risiko", "L×K", "Behandlung", "Mindeststd.", "Owner/Export"].map((t) => h("th", {}, t)))),
      h("tbody", {}, rows))),
    h("div", { class: "bar" }, save, msg),
    h("div", { class: "bar" }, h("label", {}, "Export-Modus", mode),
      h("button", { class: "ghost", onclick: () => doExport(true) }, "Vorschau"),
      confirmButton("Exportieren", "Jetzt schreiben?", () => doExport(false))),
    preview,
  ], { obsidian: (() => { const a = (state.overview?.assessments || []).find((x) => x.id === id); return a ? obsidianUrl(`${a.folder}/assessment.md`) : null; })() });
}

function renderExport(r, dryRun) {
  const nodes = [];
  if (r.msg) nodes.push(notice(r.msg));
  for (const w of r.warnings || []) nodes.push(notice(w.msg, w.code === "locked" || w.code === "drawings" ? "err" : ""));
  if (r.blocked?.length) nodes.push(notice(`Wegen Fehlern nicht exportiert: ${r.blocked.join(", ")}`, "err"));
  for (const s of r.skipped || []) nodes.push(notice(`${s.key}: ${s.reason}`));
  if (r.rows?.length) {
    const cols = Object.keys(r.rows[0].values);
    const fmt = (v) => (v == null ? "" : String(v)).slice(0, 120);
    nodes.push(h("div", { class: "kv" }, dryRun ? `Vorschau: ${r.rows.length} Zeile(n) ab Zeile ${r.startRow} in „${r.sheet}“ (${r.mode})` : `✔ ${r.rows.length} Zeile(n) geschrieben → ${r.written}${r.backup ? ` · Backup: ${r.backup}` : ""}`));
    nodes.push(h("div", { class: "table-wrap" }, h("table", {}, h("thead", {}, h("tr", {}, h("th", {}, "Zeile"), cols.map((c) => h("th", {}, c)))),
      h("tbody", {}, r.rows.map((x) => h("tr", {}, h("td", {}, x.row), cols.map((c) => h("td", {}, fmt(x.values[c])))))))));
  }
  return nodes;
}

async function raSources(btn) {
  btn.disabled = true;
  try { const r = await post("/api/sources/extract"); $("#raMsg").textContent = `Quellen: ${r.processed.length} extrahiert, ${r.skipped.length} unverändert${r.errors.length ? `, Fehler: ${r.errors.map((x) => x.file).join(", ")}` : ""}`; }
  catch (e) { $("#raMsg").textContent = `Fehler: ${e.message}`; }
  btn.disabled = false;
}
async function raInspect() {
  try {
    const r = await api("/api/register/inspect");
    openDrawer("Excel-Register", [
      ...r.warnings.map((w) => notice(w.msg, "err")),
      ...r.sheets.map((s) => {
        const info = h("div", { class: "kv" }, h("b", {}, s.sheet), ` · Kopfzeile vermutlich ${s.headerRowGuess} · ${s.rows} Zeilen${s.tables.length ? ` · Tabellen: ${s.tables.join(", ")}` : ""}`);
        const head = h("thead", {}, h("tr", {}, ["Spalte", "Kopf", "Beispiele", "Auswahlliste"].map((t) => h("th", {}, t))));
        const body = h("tbody", {}, s.headers.map((c) => h("tr", {},
          h("td", { class: "mono" }, c.column), h("td", {}, c.header), h("td", {}, c.samples.join(" · ")), h("td", { class: "mono" }, c.validation.join(" ")))));
        return h("div", {}, info, h("div", { class: "table-wrap" }, h("table", {}, head, body)));
      }),
      h("div", { class: "bar" }, h("button", { onclick: () => runCommand("ra-mapping", "") }, "Mapping mit /ra-mapping erstellen")),
    ]);
  } catch (e) { openDrawer("Excel-Register", notice(e.message, "err")); }
}

// ---------- Suche & Capture ----------
let searchTimer;
async function doSearch(q) {
  const box = $("#searchResults");
  if (!q.trim()) { box.hidden = true; return; }
  const res = await api(`/api/search?q=${encodeURIComponent(q)}`).catch(() => []);
  const vaultUrl = (p) => state.config.obsidianVaultName ? `obsidian://open?vault=${encodeURIComponent(state.config.obsidianVaultName)}&file=${encodeURIComponent(p.replace(/\.md$/, ""))}` : null;
  const item = (r) => {
    const right = [h("span", { class: "s" }, r.type || r.vaultPath.split("/")[0])];
    const sub = h("div", { class: "kv snip" }, `${r.heading ? `${r.heading} · ` : ""}${r.excerpt || ""}`);
    if (r.path) return noteItem(r.path, r.title, right, sub);
    const url = vaultUrl(r.vaultPath);
    return h("div", { class: "item", title: r.vaultPath, onclick: () => url && (location.href = url) }, h("span", { class: "t" }, `${r.title} ↗`), ...right, sub);
  };
  box.replaceChildren(...(res.length ? res.map(item) : [h("div", { class: "item" }, h("span", { class: "s" }, "Keine Treffer"))]));
  box.hidden = false;
}
async function capture() {
  const text = $("#captureText").value;
  if (!text.trim()) return;
  try {
    const r = await post("/api/capture", { text, kind: $("#captureKind").value });
    $("#captureText").value = "";
    $("#captureMsg").textContent = `✔ gespeichert: ${r.path}`;
    loadOverview(true);
  } catch (e) { $("#captureMsg").textContent = `Fehler: ${e.message}`; }
}

// ---------- Init ----------
function bind() {
  $("#refresh").onclick = () => { loadOverview(true); loadJobs(); };
  $("#drawerClose").onclick = closeDrawer;
  $("#captureBtn").onclick = capture;
  $("#captureText").addEventListener("keydown", (e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) capture(); });
  $("#cmdSelect").onchange = updateCmdDesc;
  $("#cmdRun").onclick = () => runCommand($("#cmdSelect").value, $("#cmdArgs").value);
  $("#reposRefresh").onclick = () => loadRepos(true);
  $("#raCreate").onclick = raCreate;
  $("#askBtn").onclick = () => openAsk();
  $("#fwPaste").onclick = openFwPaste;
  $("#mitreBtn").onclick = openMitre;
  $("#msBtn").onclick = openMs;
  $("#retroBtn").onclick = openRetro;
  $("#doctorBtn").onclick = () => openDoctor(false);
  $("#ccRunAll").onclick = (e) => runCloudCheck("all", e.target);
  $("#widgetPropose").onclick = proposeWidget;
  $("#widgetText").addEventListener("keydown", (e) => { if (e.key === "Enter") proposeWidget(); });
  $("#postureRefresh").onclick = async (e) => {
    e.target.disabled = true; $("#posture").prepend(h("div", { class: "hint" }, "az graph query läuft …"));
    try { await post("/api/posture/refresh"); } catch (err) { $("#posture").prepend(notice(err.message, "err")); }
    e.target.disabled = false; loadOverview();
  };
  $("#raTitle").addEventListener("keydown", (e) => { if (e.key === "Enter") raCreate(); });
  $("#raSources").onclick = (e) => raSources(e.target);
  $("#raInspect").onclick = raInspect;
  $("#kqlTables").onclick = (e) => checkTables(e.target);
  $("#sysFilter").oninput = () => state.overview && renderPhaseB(state.overview);
  $("#kqlFilter").oninput = (e) => { state.kqlFilter = e.target.value; renderKql(state.overview?.kql || []); };
  $("#search").oninput = (e) => { clearTimeout(searchTimer); searchTimer = setTimeout(() => doSearch(e.target.value), 200); };
  document.addEventListener("click", (e) => {
    const run = e.target.closest("[data-run]");
    if (run) runCommand(run.dataset.run);
    const pf = e.target.closest("[data-prefill]");
    if (pf) prefill(pf.dataset.prefill);
    if (!e.target.closest(".search")) $("#searchResults").hidden = true;
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { closeDrawer(); $("#searchResults").hidden = true; }
    if (e.key === "/" && !["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement.tagName)) { e.preventDefault(); $("#search").focus(); }
  });
  const clock = () => { $("#clock").textContent = new Date().toLocaleString("de-DE", { weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }); };
  clock(); setInterval(clock, 30_000);
}

(async function init() {
  bind();
  state.config = await api("/api/config").catch(() => ({}));
  await Promise.all([loadOverview(), loadCommands().catch(() => {}), loadJobs()]);
  loadRepos();
  setInterval(() => loadOverview(), 60_000);
})();
