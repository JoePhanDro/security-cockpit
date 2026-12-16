// IOC-Extraktion, Normalisierung, Defang/Refang und KQL-Vorschläge – rein deterministisch.

const FILE_EXT = new Set(["exe", "dll", "sys", "bat", "cmd", "ps1", "psm1", "vbs", "js", "jse", "hta", "lnk", "scr", "msi", "zip", "rar", "7z", "iso", "img",
  "doc", "docx", "docm", "xls", "xlsx", "xlsm", "ppt", "pptx", "pdf", "txt", "csv", "log", "md", "json", "xml", "yaml", "yml", "ini", "cfg", "conf",
  "png", "jpg", "jpeg", "gif", "svg", "html", "htm", "php", "aspx", "jsp", "py", "sh", "kql", "tmp", "bak", "dat", "db", "eml", "msg"]);
const IGNORED_DOMAINS = [/(^|\.)example\.(com|org|net)$/, /(^|\.)localhost$/, /(^|\.)local$/];

/** hxxp, [.], (.), {.}, [:]  → normal */
export function refang(text) {
  return String(text)
    .replace(/hxxp(s?)/gi, "http$1").replace(/\[\s*\.\s*\]|\(\s*\.\s*\)|\{\s*\.\s*\}/g, ".")
    .replace(/\[\s*:\s*\]/g, ":").replace(/\[at\]|\(at\)/gi, "@").replace(/\[\/\]/g, "/");
}

export function defang(type, value) {
  const v = String(value);
  if (type === "url") return v.replace(/^http/i, "hxxp").replace(/\./g, "[.]");
  if (type === "domain" || type === "email" || type === "user") return v.replace(/\./g, "[.]");
  if (type === "ip") return v.includes(":") ? v.replace(/:/g, "[:]") : v.replace(/\.(?=\d+$)/, "[.]");
  return v;
}

function isPrivateIp(ip) {
  const p = ip.split(".").map(Number);
  return p[0] === 10 || p[0] === 127 || (p[0] === 172 && p[1] >= 16 && p[1] <= 31) || (p[0] === 192 && p[1] === 168) || (p[0] === 169 && p[1] === 254) || p[0] === 0 || p[0] >= 224;
}

const RE = {
  url: /\bhttps?:\/\/[^\s<>"'`)\]|]+/gi,
  email: /\b[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,24}\b/gi,
  ipv4: /\b(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\b/g,
  ipv6: /\b(?:[0-9a-f]{1,4}:){7}[0-9a-f]{1,4}\b|\b(?:[0-9a-f]{1,4}:){1,7}:(?:[0-9a-f]{1,4}(?::[0-9a-f]{1,4}){0,6})?\b/gi,
  sha256: /\b[a-f0-9]{64}\b/gi,
  sha1: /\b[a-f0-9]{40}\b/gi,
  md5: /\b[a-f0-9]{32}\b/gi,
  cve: /\bCVE-\d{4}-\d{4,7}\b/gi,
  mitre: /\bT1\d{3}(?:\.\d{3})?\b/g,
  domain: /\b(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}\b/gi,
};

/**
 * IOCs aus Text extrahieren. Ergebnis: [{type, value, defanged, note}]
 * Typen: ip, url, domain, email (= möglicher UPN), sha256, sha1, md5, cve, mitre
 */
export function extractIocs(text, { includePrivate = false } = {}) {
  let t = refang(text);
  const out = new Map();
  const add = (type, value, note = null) => {
    const v = type === "cve" || type === "mitre" ? value.toUpperCase() : type === "url" ? value.replace(/[.,;:]+$/, "") : value.toLowerCase();
    const key = `${type}:${v}`;
    if (!out.has(key)) out.set(key, { type, value: v, defanged: defang(type, v), note });
  };
  // Reihenfolge: Spezifisches zuerst und aus dem Text entfernen, damit Domains/Hashes nicht doppelt zählen
  for (const m of t.match(RE.url) || []) add("url", m);
  t = t.replace(RE.url, " ");
  for (const m of t.match(RE.email) || []) add("email", m);
  t = t.replace(RE.email, " ");
  for (const m of t.match(RE.sha256) || []) add("sha256", m);
  t = t.replace(RE.sha256, " ");
  for (const m of t.match(RE.sha1) || []) add("sha1", m);
  t = t.replace(RE.sha1, " ");
  for (const m of t.match(RE.md5) || []) add("md5", m);
  t = t.replace(RE.md5, " ");
  for (const m of t.match(RE.cve) || []) add("cve", m);
  for (const m of t.match(RE.mitre) || []) add("mitre", m);
  for (const m of t.match(RE.ipv4) || []) {
    const priv = isPrivateIp(m);
    if (!priv || includePrivate) add("ip", m, priv ? "intern" : null);
  }
  t = t.replace(RE.ipv4, " ");
  for (const m of t.match(RE.ipv6) || []) if (m.split(":").filter(Boolean).length >= 3) add("ip", m);
  for (const m of t.match(RE.domain) || []) {
    const d = m.toLowerCase();
    const tld = d.split(".").pop();
    if (FILE_EXT.has(tld) || IGNORED_DOMAINS.some((re) => re.test(d)) || /^\d/.test(tld)) continue;
    add("domain", d);
  }
  // Domains aus URLs/E-Mails ergänzen (für Domain-Queries)
  for (const v of [...out.values()]) {
    if (v.type === "url") { try { add("domain", new URL(v.value).hostname); } catch { /* */ } }
  }
  return [...out.values()].sort((a, b) => a.type.localeCompare(b.type) || a.value.localeCompare(b.value));
}

/** Frontmatter-Format typ:wert (E-Mail-Adressen als user:, wie im Incident-Template). */
export function toFrontmatter(iocs) {
  return iocs.filter((i) => i.type !== "mitre").map((i) => `${i.type === "email" ? "user" : i.type}:${i.value}`);
}

export function parseFrontmatterIocs(list) {
  return [].concat(list || []).map((x) => String(x)).filter((x) => x.includes(":")).map((x) => {
    const i = x.indexOf(":");
    let type = x.slice(0, i).trim().toLowerCase();
    if (type === "user" || type === "upn") type = "email";
    if (type === "hash") type = x.length - i - 1 === 64 ? "sha256" : x.length - i - 1 === 40 ? "sha1" : "md5";
    const value = refang(x.slice(i + 1).trim()).toLowerCase();
    return { type, value, defanged: defang(type, value), note: null };
  });
}

const PARAM_HINTS = [
  { type: "ip", re: /ip|addr/i },
  { type: "domain", re: /domain|url|host(?!name)|fqdn/i },
  { type: "email", re: /user|upn|account|mail|sender|recipient/i },
  { type: "sha256", re: /sha256|hash|file/i },
  { type: "sha1", re: /sha1/i },
  { type: "md5", re: /md5/i },
];
const IOC_TYPE_ALIAS = { ip: "ip", domain: "domain", url: "domain", user: "email", email: "email", sha256: "sha256", sha1: "sha1", md5: "md5", hash: "sha256" };

/**
 * KQL-Vorschläge: passende Library-Queries (über ioc_types / Parameternamen) mit befüllten let-Parametern.
 * kqlNotes: [{path, title, fm, params:[{name,value}]}]
 */
export function suggestKql(iocs, kqlNotes) {
  const byType = {};
  for (const i of iocs) (byType[i.type] ||= []).push(i.value);
  const out = [];
  for (const k of kqlNotes) {
    const wanted = [].concat(k.fm.ioc_types || []).map((t) => IOC_TYPE_ALIAS[String(t).toLowerCase()]).filter(Boolean);
    const overrides = {};
    const used = [];
    for (const p of k.params) {
      const hint = PARAM_HINTS.find((h) => h.re.test(p.name));
      if (!hint || !byType[hint.type]) continue;
      const vals = byType[hint.type];
      const isList = /^dynamic\s*\(/i.test(p.value);
      overrides[p.name] = isList ? `dynamic(${JSON.stringify(vals)})` : JSON.stringify(vals[0]);
      used.push(hint.type);
    }
    const typeMatch = wanted.some((t) => byType[t]);
    if (!used.length && !typeMatch) continue;
    out.push({ path: k.path, title: k.title, overrides, matchedTypes: [...new Set([...used, ...wanted.filter((t) => byType[t])])], complete: used.length > 0 });
  }
  return out.sort((a, b) => Number(b.complete) - Number(a.complete) || b.matchedTypes.length - a.matchedTypes.length);
}
