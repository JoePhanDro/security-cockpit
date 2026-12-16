// Firewall-Regel-Prüfer: deterministische Checks gegen methodik/firewall-policy.json.
// Eingabe: Markdown-Tabelle (aus einer Change-Notiz), CSV/TSV oder JSON-Liste.
import fs from "node:fs";
import path from "node:path";
import { ROOT } from "./config.mjs";

const pad = (n) => String(n).padStart(2, "0");
const localDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const localStamp = (d) => `${localDate(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}`;

export const SEVERITIES = ["kritisch", "hoch", "mittel", "niedrig", "info"];
const SEV_RANK = Object.fromEntries(SEVERITIES.map((s, i) => [s, i]));

export function loadPolicy(file = path.join(ROOT, "methodik", "firewall-policy.json")) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

// ---------------------------------------------------------------- Parsing
const COLS = {
  id: /^(#|nr|id|regel)$/i,
  source: /^(quelle|source|src|von)$/i,
  destination: /^(ziel|destination|dst|dest|nach)$/i,
  service: /^(port\/?proto(koll)?|port|ports|dienst|service|protokoll)$/i,
  direction: /^(richtung|direction)$/i,
  justification: /^(begründung|begruendung|justification|zweck|grund)$/i,
  expiry: /^(laufzeit|ablauf|gültig bis|gueltig bis|expiry|valid until|bis)$/i,
  owner: /^(owner|verantwortlich|besitzer)$/i,
};

function mapHeader(cells) {
  return cells.map((c) => Object.keys(COLS).find((k) => COLS[k].test(c.trim())) || null);
}

/** Regeln aus Markdown-Tabelle(n) – nimmt die erste Tabelle mit Quelle/Ziel-Spalten. */
export function parseRules(text) {
  const t = String(text).trim();
  if (t.startsWith("[")) return JSON.parse(t).map((r, i) => ({ id: String(r.id ?? i + 1), ...r }));
  const lines = t.split(/\r?\n/);
  // Markdown
  for (let i = 0; i < lines.length - 1; i++) {
    if (!/^\s*\|/.test(lines[i]) || !/^\s*\|?\s*:?-{2,}/.test(lines[i + 1])) continue;
    const head = mapHeader(splitMd(lines[i]));
    if (!head.includes("source") || !head.includes("destination")) continue;
    const rules = [];
    for (let j = i + 2; j < lines.length && /^\s*\|/.test(lines[j]); j++) {
      const cells = splitMd(lines[j]);
      if (cells.every((c) => !c.trim())) continue;
      const r = { id: String(rules.length + 1) };
      head.forEach((k, idx) => { if (k && cells[idx] != null) r[k] = cells[idx].replace(/<br\s*\/?>/gi, ", ").trim(); });
      rules.push(r);
    }
    return rules;
  }
  // CSV/TSV (Semikolon, Komma oder Tab)
  const sep = [";", "\t", ","].find((s) => lines[0].includes(s));
  if (sep) {
    const head = mapHeader(lines[0].split(sep));
    if (head.includes("source") && head.includes("destination")) {
      return lines.slice(1).filter((l) => l.trim()).map((l, n) => {
        const cells = l.split(sep);
        const r = { id: String(n + 1) };
        head.forEach((k, idx) => { if (k && cells[idx] != null) r[k] = cells[idx].trim(); });
        return r;
      });
    }
  }
  return [];
}

function splitMd(line) {
  return line.trim().replace(/^\|/, "").replace(/\|$/, "").split(/(?<!\\)\|/).map((c) => c.replace(/\\\|/g, "|").trim());
}

const splitList = (s) => String(s ?? "").split(/[,;\n]+|\s+und\s+/).map((x) => x.trim()).filter(Boolean);

function ipToInt(ip) { return ip.split(".").reduce((a, o) => (a * 256) + Number(o), 0); }
function isIpv4(s) { return /^(\d{1,3}\.){3}\d{1,3}$/.test(s) && s.split(".").every((o) => Number(o) <= 255); }

/** Adresse → {kind: internet|cidr|ip|range|named|invalid, prefix, internal} */
export function parseAddress(raw, policy) {
  const s = String(raw).trim();
  const low = s.toLowerCase();
  if (policy.internetAliases.map((a) => a.toLowerCase()).includes(low)) return { raw: s, kind: "internet", prefix: 0, internal: false };
  const inNet = (ip) => policy.internalNets.some((n) => { const [b, p] = n.split("/"); const mask = p === "0" ? 0 : (~0 << (32 - Number(p))) >>> 0; return ((ipToInt(ip) & mask) >>> 0) === ((ipToInt(b) & mask) >>> 0); });
  let m = s.match(/^(\d+\.\d+\.\d+\.\d+)\/(\d{1,2})$/);
  if (m) {
    if (!isIpv4(m[1]) || Number(m[2]) > 32) return { raw: s, kind: "invalid" };
    return { raw: s, kind: Number(m[2]) === 0 ? "internet" : "cidr", prefix: Number(m[2]), internal: inNet(m[1]) };
  }
  if (isIpv4(s)) return { raw: s, kind: "ip", prefix: 32, internal: inNet(s) };
  m = s.match(/^(\d+\.\d+\.\d+\.\d+)\s*-\s*(\d+\.\d+\.\d+\.\d+)$/);
  if (m && isIpv4(m[1]) && isIpv4(m[2])) {
    const size = ipToInt(m[2]) - ipToInt(m[1]) + 1;
    if (size < 1) return { raw: s, kind: "invalid" };
    return { raw: s, kind: "range", prefix: 32 - Math.ceil(Math.log2(size)), internal: inNet(m[1]) && inNet(m[2]) };
  }
  if (/^[0-9a-f:]+\/\d{1,3}$/i.test(s) && s.includes(":")) return { raw: s, kind: "cidr6", prefix: Number(s.split("/")[1]), internal: false };
  if (/^\d/.test(s) && /[\d.]/.test(s) && !/[a-z]/i.test(s.replace(/\/\d+$/, ""))) return { raw: s, kind: "invalid" };
  if (/^[A-Za-z0-9_.\-:]+$/.test(s)) return { raw: s, kind: "named" };
  return { raw: s, kind: "invalid" };
}

/** Dienst → [{proto, from, to}] ; "any" → proto any, 0-65535 */
export function parseService(raw) {
  const s = String(raw ?? "").trim().toLowerCase();
  if (!s) return { error: "leer" };
  if (/^(any|alle|\*|ip)$/.test(s)) return { items: [{ proto: "any", from: 0, to: 65535 }] };
  const items = [];
  for (const part of s.split(/[,;]+/).map((x) => x.trim()).filter(Boolean)) {
    if (/^icmp/.test(part)) { items.push({ proto: "icmp", from: 0, to: 0 }); continue; }
    let proto = (part.match(/\b(tcp|udp|any)\b/) || [])[1] || null;
    const portPart = part.replace(/\b(tcp|udp|any)\b/g, "").replace(/[/\s]+/g, " ").trim();
    if (!portPart || portPart === "any") { items.push({ proto: proto || "any", from: 0, to: 65535 }); continue; }
    for (const p of portPart.split(/\s+/)) {
      const m = p.match(/^(\d{1,5})(?:-(\d{1,5}))?$/);
      if (!m) return { error: `Port „${p}“ nicht lesbar` };
      const from = Number(m[1]), to = Number(m[2] ?? m[1]);
      if (from > to || to > 65535) return { error: `Portbereich „${p}“ ungültig` };
      items.push({ proto: proto || "tcp", from, to, protoAssumed: !proto });
    }
  }
  return { items };
}

function parseExpiry(raw, today = new Date()) {
  const s = String(raw ?? "").trim();
  if (!s || /^(-|–|n\/a)$/i.test(s)) return { kind: "missing" };
  if (/unbefristet|dauerhaft|permanent|unbegrenzt/i.test(s)) return { kind: "unlimited" };
  let m = s.match(/(\d{4})-(\d{2})-(\d{2})/);
  if (m) return { kind: "date", date: new Date(`${m[1]}-${m[2]}-${m[3]}T00:00:00`) };
  m = s.match(/(\d{1,2})\.(\d{1,2})\.(\d{4})/);
  if (m) return { kind: "date", date: new Date(`${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}T00:00:00`) };
  m = s.match(/(\d+)\s*(tag|tage|woche|wochen|monat|monate|jahr|jahre|day|days|week|weeks|month|months|year|years)\b/i);
  if (m) {
    const n = Number(m[1]); const u = m[2].toLowerCase();
    const days = /^(tag|day)/.test(u) ? n : /^(woche|week)/.test(u) ? n * 7 : /^(monat|month)/.test(u) ? n * 30 : n * 365;
    return { kind: "date", date: new Date(today.getTime() + days * 864e5), relative: true };
  }
  return { kind: "invalid" };
}

// ---------------------------------------------------------------- Checks
export function lintRules(rules, policy, { today = new Date() } = {}) {
  const findings = [];
  const add = (rule, check, severity, msg, fix) => findings.push({ rule: rule.id, check, severity, msg, fix });
  const portMatches = (svc, entry) => svc.items?.some((it) => (it.proto === "any" || it.proto === entry.proto) && it.from <= (entry.to ?? entry.port) && it.to >= entry.port);
  const seen = new Map();

  for (const r of rules) {
    const src = splitList(r.source).map((a) => parseAddress(a, policy));
    const dst = splitList(r.destination).map((a) => parseAddress(a, policy));
    const svc = parseService(r.service);
    const fromInternet = src.some((a) => a.kind === "internet" || (["cidr", "ip", "range"].includes(a.kind) && !a.internal));
    const srcAny = src.some((a) => a.kind === "internet");
    const dstAny = dst.some((a) => a.kind === "internet");

    if (!src.length) add(r, "FW012", "hoch", "Quelle fehlt", "Quelle als IP/CIDR oder Objektname angeben");
    if (!dst.length) add(r, "FW012", "hoch", "Ziel fehlt", "Ziel als IP/CIDR oder Objektname angeben");
    for (const a of [...src, ...dst]) if (a.kind === "invalid") add(r, "FW012", "hoch", `Adresse „${a.raw}“ ist nicht gültig`, "Schreibweise prüfen (z. B. 10.1.2.0/24, 10.1.2.5, Objektname)");
    if (svc.error) add(r, "FW012", "hoch", `Dienst nicht lesbar: ${svc.error}`, "z. B. „443/tcp“, „tcp 8443“, „53/udp, 53/tcp“");

    const anyService = svc.items?.some((it) => it.proto === "any" || (it.from === 0 && it.to === 65535));
    if (anyService) add(r, "FW001", fromInternet ? "kritisch" : "hoch", "Dienst „any“ – alle Ports/Protokolle freigegeben", "Konkrete Ports/Protokolle angeben");
    if (srcAny && !dstAny) {
      const admin = policy.adminPorts.filter((e) => portMatches(svc, e));
      if (admin.length) add(r, "FW002", "kritisch", `Administrativer Zugang aus dem Internet: ${admin.map((e) => e.name).join(", ")}`, "Nur über VPN/Bastion/PAM; Quelle auf bekannte Adressen begrenzen");
      else if (!anyService) add(r, "FW002", "mittel", "Quelle „any/Internet“ – Veröffentlichung eines Dienstes", "Über DMZ/Reverse Proxy/WAF veröffentlichen; Begründung dokumentieren");
    } else if (fromInternet && !srcAny) {
      const admin = policy.adminPorts.filter((e) => portMatches(svc, e));
      if (admin.length) add(r, "FW002", "hoch", `Administrativer Zugang von externer Adresse: ${admin.map((e) => e.name).join(", ")}`, "Externe Admin-Zugänge vermeiden – VPN/Bastion nutzen");
    }
    if (dstAny) add(r, "FW003", srcAny ? "kritisch" : "hoch", "Ziel „any“", "Ziel auf konkrete Systeme/Netze begrenzen");

    for (const a of src.concat(dst)) {
      if (!["cidr", "range"].includes(a.kind)) continue;
      if (a.internal && a.prefix < policy.maxPrefixInternal) add(r, "FW004", "mittel", `Internes Netz „${a.raw}“ größer als /${policy.maxPrefixInternal}`, "Auf benötigte Hosts/Subnetze einschränken");
      if (!a.internal && a.prefix < policy.maxPrefixExternal) add(r, "FW004", "hoch", `Externes Netz „${a.raw}“ größer als /${policy.maxPrefixExternal}`, "Externe Gegenstellen als einzelne Adressen/kleine Netze angeben");
    }
    for (const e of policy.insecure) {
      if (!anyService && portMatches(svc, e)) {
        const sev = fromInternet && SEV_RANK[e.severity] > SEV_RANK.hoch ? "hoch" : fromInternet && e.severity === "hoch" ? "kritisch" : e.severity;
        add(r, "FW005", sev, `Unsicheres/riskantes Protokoll: ${e.name}`, "Verschlüsselte Alternative nutzen (z. B. SFTP, HTTPS, LDAPS, SNMPv3) oder Zugriff eng begrenzen");
      }
    }
    for (const it of svc.items || []) {
      if (it.proto !== "any" && it.to - it.from + 1 > policy.maxPortRange && !(it.from === 0 && it.to === 65535)) add(r, "FW006", "mittel", `Portbereich ${it.from}-${it.to} (${it.to - it.from + 1} Ports)`, "Bereich auf benötigte Ports reduzieren");
      if (it.protoAssumed) add(r, "FW012", "info", `Protokoll für Port ${it.from}${it.to !== it.from ? "-" + it.to : ""} nicht angegeben – tcp angenommen`, "Protokoll explizit angeben (tcp/udp)");
    }
    for (const a of src.concat(dst)) if (a.kind === "named") add(r, "FW010", "info", `Objekt „${a.raw}“ kann nicht automatisch bewertet werden`, "Inhalt des Objekts im Firewall-Management prüfen");

    if (policy.requireExpiry) {
      const ex = parseExpiry(r.expiry, today);
      if (ex.kind === "missing") add(r, "FW007", "mittel", "Keine Laufzeit/kein Ablaufdatum", "Ablaufdatum festlegen (max. " + policy.maxExpiryDays + " Tage)");
      else if (ex.kind === "invalid") add(r, "FW007", "mittel", `Laufzeit „${r.expiry}“ nicht lesbar`, "Datum (YYYY-MM-DD / TT.MM.JJJJ) oder Dauer (z. B. 6 Monate)");
      else if (ex.kind === "unlimited") add(r, "FW007", "mittel", "Unbefristete Regel", `Befristen und regelmäßig rezertifizieren (max. ${policy.maxExpiryDays} Tage)`);
      else if (ex.date < today) add(r, "FW007", "hoch", `Ablaufdatum liegt in der Vergangenheit (${localDate(ex.date)})`, "Datum korrigieren oder Regel entfernen");
      else if ((ex.date - today) / 864e5 > policy.maxExpiryDays) add(r, "FW007", "niedrig", `Laufzeit über ${policy.maxExpiryDays} Tage`, "Kürzer befristen oder Rezertifizierung einplanen");
    }
    if (policy.requireOwner && !String(r.owner ?? "").trim()) add(r, "FW008", "mittel", "Kein Owner angegeben", "Fachlich verantwortliche Person/Rolle eintragen");
    if (policy.requireJustification && String(r.justification ?? "").trim().length < (policy.minJustificationLength || 1)) add(r, "FW009", "mittel", "Begründung fehlt oder ist zu knapp", "Geschäftlichen Zweck und Kommunikationsbeziehung beschreiben");

    const key = [r.source, r.destination, r.service].map((x) => String(x ?? "").toLowerCase().replace(/\s+/g, "")).join("|");
    if (seen.has(key)) add(r, "FW011", "niedrig", `Doppelt zu Regel ${seen.get(key)}`, "Regeln zusammenführen");
    else seen.set(key, r.id);
  }
  findings.sort((a, b) => SEV_RANK[a.severity] - SEV_RANK[b.severity] || String(a.rule).localeCompare(String(b.rule), "de", { numeric: true }));
  const counts = Object.fromEntries(SEVERITIES.map((s) => [s, findings.filter((f) => f.severity === s).length]));
  const verdict = !rules.length ? "keine Regeln" : counts.kritisch || findings.some((f) => f.check === "FW012" && f.severity === "hoch") ? "blockiert" : counts.hoch || counts.mittel ? "mit Auflagen" : "ok";
  return { rules: rules.length, verdict, counts, findings };
}

/** Ergebnis als Markdown-Abschnitt (zwischen Markern, damit er ersetzt werden kann). */
export function toMarkdown(result, at = new Date()) {
  const head = `<!-- fw-lint:start -->\n## Prüfung (automatisch, ${localStamp(at)})\n\n` +
    `**Ergebnis: ${result.verdict}** · ${result.rules} Regel(n) · ` + SEVERITIES.filter((s) => result.counts[s]).map((s) => `${result.counts[s]} ${s}`).join(" · ") + "\n";
  const table = result.findings.length
    ? "\n| Regel | Prüfung | Schwere | Befund | Empfehlung |\n|---|---|---|---|---|\n" + result.findings.map((f) => `| ${f.rule} | ${f.check} | ${f.severity} | ${f.msg.replace(/\|/g, "/")} | ${f.fix.replace(/\|/g, "/")} |`).join("\n") + "\n"
    : "\nKeine Befunde.\n";
  return `${head}${table}\n_Regeln: methodik/firewall-policy.json_\n<!-- fw-lint:end -->`;
}

export function writeIntoNote(text, md) {
  if (/<!-- fw-lint:start -->[\s\S]*?<!-- fw-lint:end -->/.test(text)) return text.replace(/<!-- fw-lint:start -->[\s\S]*?<!-- fw-lint:end -->/, md);
  const anchor = text.search(/^## Rückfragen/m);
  return anchor >= 0 ? `${text.slice(0, anchor)}${md}\n\n${text.slice(anchor)}` : `${text.trimEnd()}\n\n${md}\n`;
}
