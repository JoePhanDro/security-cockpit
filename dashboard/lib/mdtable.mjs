// Markdown-Tabellen je Abschnitt lesen (für Threat Models, Anforderungen, Changes).

export function splitRow(line) {
  return line.trim().replace(/^\|/, "").replace(/\|$/, "").split(/(?<!\\)\|/).map((c) => c.replace(/\\\|/g, "|").replace(/<br\s*\/?>/gi, ", ").trim());
}

/** Liefert [{heading, headers:[...], rows:[{header: value}]}] in Dokumentreihenfolge. */
export function tablesBySection(text) {
  const lines = String(text).split(/\r?\n/);
  const out = [];
  let heading = "";
  for (let i = 0; i < lines.length; i++) {
    const h = lines[i].match(/^#{1,6}\s+(.*)$/);
    if (h) { heading = h[1].trim(); continue; }
    if (/^\s*\|/.test(lines[i]) && i + 1 < lines.length && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1])) {
      const headers = splitRow(lines[i]);
      const rows = [];
      let j = i + 2;
      for (; j < lines.length && /^\s*\|/.test(lines[j]); j++) {
        const cells = splitRow(lines[j]);
        if (cells.every((c) => !c)) continue;
        rows.push(Object.fromEntries(headers.map((hd, k) => [hd, cells[k] ?? ""])));
      }
      out.push({ heading, headers, rows, line: i + 1 });
      i = j - 1;
    }
  }
  return out;
}

/** Erste Tabelle, deren Abschnitt zum Muster passt. */
export function findTable(tables, headingRe) {
  return tables.find((t) => headingRe.test(t.heading)) || null;
}

/** Spaltenwert über mehrere mögliche Kopfnamen. */
export function col(row, ...names) {
  for (const n of names) {
    const key = Object.keys(row).find((k) => k.toLowerCase().replace(/\s+/g, " ") === n.toLowerCase());
    if (key && row[key] !== "") return row[key];
  }
  return "";
}

export const listOf = (v) => String(v ?? "").split(/[,;]+/).map((x) => x.trim()).filter(Boolean);
