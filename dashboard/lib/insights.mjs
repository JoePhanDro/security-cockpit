// "Jetzt wichtig": regelbasierte Priorisierung über alle Quellen (kein LLM).
const H = 3600_000;

function parseDetected(raw) {
  if (!raw) return null;
  const s = String(raw).trim();
  const hasTime = /\d{1,2}:\d{2}/.test(s);
  const d = new Date(hasTime ? s.replace(" ", "T") : `${s.slice(0, 10)}T00:00:00`);
  return Number.isNaN(d.getTime()) ? null : { at: d, hasTime };
}

/** Meldefristen (Orientierung, keine Rechtsberatung): NIS2 24 h Frühwarnung / 72 h Meldung, DSGVO 72 h. */
export function reportingClocks(incident, now = new Date()) {
  const rep = String(incident.reporting || "none").toLowerCase();
  if (rep === "none" || rep === "nein" || incident.status === "closed") return [];
  const det = parseDetected(incident.detectedRaw || incident.detected);
  if (!det) return [{ label: "Meldepflicht prüfen", remainingH: null, note: "Erkennungszeitpunkt fehlt" }];
  const clocks = [];
  if (rep.includes("nis2") || rep === "prüfen" || rep === "pruefen") clocks.push(["NIS2 Frühwarnung", 24], ["NIS2 Meldung", 72]);
  if (rep.includes("dsgvo") || rep === "prüfen" || rep === "pruefen") clocks.push(["DSGVO Meldung", 72]);
  return clocks.map(([label, h]) => ({
    label, deadline: new Date(det.at.getTime() + h * H).toISOString(),
    remainingH: Math.round(((det.at.getTime() + h * H) - now.getTime()) / H * 10) / 10,
    note: det.hasTime ? null : "Uhrzeit fehlt – ab 00:00 gerechnet",
  }));
}

export function nowImportant({ overview, register, posture }) {
  const items = [];
  const add = (sev, text, action = null, detail = null) => items.push({ sev, text, action, detail });
  const now = new Date();

  for (const inc of overview.incidents || []) {
    for (const c of reportingClocks(inc, now)) {
      if (c.remainingH == null) add("high", `${inc.id || ""} ${c.label}`, { type: "note", path: inc.path }, c.note);
      else if (c.remainingH < 0) add("crit", `${inc.id || ""}: ${c.label} seit ${Math.abs(c.remainingH)} h überschritten`, { type: "note", path: inc.path }, c.note);
      else if (c.remainingH <= 24) add(c.remainingH <= 8 ? "crit" : "high", `${inc.id || ""}: ${c.label} in ${c.remainingH} h`, { type: "note", path: inc.path }, c.note);
    }
    if (["critical", "high"].includes(inc.severity)) add(inc.severity === "critical" ? "crit" : "high", `Incident ${inc.id || ""} (${inc.severity}, ${inc.status || "offen"}): ${inc.title}`, { type: "note", path: inc.path });
  }

  const d = overview.deadlines;
  if (d.overdue.length) add("high", `${d.overdue.length} überfällige Frist(en) – älteste: ${d.overdue[0].text}`, { type: "scroll", target: "#deadlinesCard" });
  if (d.dueToday.length) add("med", `${d.dueToday.length} Frist(en) heute`, { type: "scroll", target: "#deadlinesCard" });

  for (const ex of overview.exceptions || []) {
    if (!ex.validUntil || ["expired", "revoked", "closed"].includes(ex.status)) continue;
    const days = Math.floor((Date.parse(ex.validUntil) - Date.parse(d.today)) / 864e5);
    if (days < 0) add("high", `Ausnahme ${ex.id || ex.title} ist seit ${-days} Tag(en) abgelaufen, aber noch „${ex.status}“`, { type: "note", path: ex.path });
    else if (days <= 14) add("med", `Ausnahme ${ex.id || ex.title} läuft in ${days} Tag(en) ab`, { type: "note", path: ex.path });
  }

  if (register?.configured && !register.error) {
    const crit = register.risks.filter((r) => r.residual_level === "kritisch");
    if (crit.length) add("high", `${crit.length} Risiko(s) mit kritischem Restrisiko im Register: ${crit.slice(0, 3).map((r) => r.id).join(", ")}`, { type: "scroll", target: "#risksCard" });
    if (register.hygiene.reviewOverdue) add("med", `${register.hygiene.reviewOverdue} Register-Review(s) überfällig`, { type: "scroll", target: "#risksCard" });
    if (register.hygiene.noOwner) add("med", `${register.hygiene.noOwner} Register-Risiko(s) ohne Owner`, { type: "scroll", target: "#risksCard" });
  } else if (register?.error) add("med", `Risikoregister nicht lesbar: ${register.error}`, { type: "scroll", target: "#risksCard" });

  for (const a of overview.assessments || []) {
    if (a.approved > a.exported) add("med", `${a.id}: ${a.approved - a.exported} freigegebene Risiken noch nicht exportiert`, { type: "scroll", target: "#raCard" });
    if (a.due && a.due < d.today && !["exportiert", "freigegeben"].includes(a.status)) add("high", `${a.id} ist überfällig (${a.due})`, { type: "scroll", target: "#raCard" });
  }

  for (const c of overview.cloudChecks || []) if (c.last && !c.last.error && c.last.count > 0 && ["kritisch", "hoch"].includes(c.severity)) add(c.severity === "kritisch" ? "high" : "med", `Cloud-Check „${c.title}“: ${c.last.count} Treffer`, { type: "cloudcheck", id: c.id });
  if (posture?.delta?.high > 0) add("med", `Defender for Cloud: ${posture.delta.high} neue High-Empfehlung(en) seit dem letzten Snapshot`, { type: "scroll", target: "#postureCard" });
  if (overview.lint?.errors) add("med", `${overview.lint.errors} Formatfehler in Notizen (Schema-Prüfung)`, { type: "lint" });
  if ((overview.counts?.inbox || 0) > 10) add("med", `Inbox hat ${overview.counts.inbox} Einträge – /triage`, { type: "job", command: "triage" });

  const order = { crit: 0, high: 1, med: 2 };
  return items.sort((a, b) => order[a.sev] - order[b.sev]).slice(0, 8);
}
