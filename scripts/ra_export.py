#!/usr/bin/env python3
"""Export freigegebener Risiken (risks.json) in das bestehende Excel-Risikoregister.

Modi:
  --inspect <xlsx>                         Blätter, Kopfzeilen, Beispielwerte, Risiken (Diagramme, Sperre) anzeigen
  --validate --risks risks.json            risks.json prüfen
  --risks R --mapping M --register X [--mode append|staging] [--dry-run] [--backup-dir D] [--staging-dir S] [--force]

Sicherheitsnetz:
  - Es werden nur Risiken mit "approved": true exportiert, die noch keinen Export-Vermerk haben.
  - append: Backup vor dem Schreiben, Abbruch bei offener Datei (~$-Sperrdatei) und bei Diagrammen/Formen
    (openpyxl würde sie verlieren) – außer mit --force.
  - staging: neue Datei mit identischen Spaltenköpfen zum Hineinkopieren; das Register bleibt unangetastet.
Ausgabe: JSON auf stdout.
"""
import argparse
import json
import re
import shutil
import sys
import zipfile
from copy import copy
from datetime import date, datetime
from pathlib import Path

REQUIRED = ["key", "title", "scenario", "likelihood", "consequence", "treatment"]
TREATMENTS = {"modify", "retain", "avoid", "share"}


def level(score):
    if score is None:
        return None
    return "kritisch" if score >= 20 else "hoch" if score >= 10 else "mittel" if score >= 5 else "niedrig"


def out(obj, code=0):
    print(json.dumps(obj, ensure_ascii=False, default=str))
    sys.exit(code)


# ---------------------------------------------------------------- Validierung
def validate(data):
    issues = []
    risks = data.get("risks")
    if not isinstance(risks, list):
        return [{"key": None, "level": "error", "msg": "risks fehlt oder ist keine Liste"}]
    seen = set()
    for i, r in enumerate(risks):
        k = r.get("key") or f"#{i + 1}"
        for f in REQUIRED:
            if r.get(f) in (None, "", []):
                issues.append({"key": k, "level": "error", "msg": f"Pflichtfeld fehlt: {f}"})
        if k in seen:
            issues.append({"key": k, "level": "error", "msg": "key doppelt"})
        seen.add(k)
        for f in ("likelihood", "consequence", "residual_likelihood", "residual_consequence"):
            v = r.get(f)
            if v is not None and (not isinstance(v, int) or not 1 <= v <= 5):
                issues.append({"key": k, "level": "error", "msg": f"{f} muss 1–5 sein"})
        l, c = r.get("likelihood"), r.get("consequence")
        if isinstance(l, int) and isinstance(c, int):
            if r.get("score") not in (None, l * c):
                issues.append({"key": k, "level": "warn", "msg": f"score {r.get('score')} ≠ {l}×{c}"})
            if r.get("level") not in (None, level(l * c)):
                issues.append({"key": k, "level": "warn", "msg": f"level '{r.get('level')}' passt nicht zu Score {l * c}"})
        if r.get("treatment") and r["treatment"] not in TREATMENTS:
            issues.append({"key": k, "level": "error", "msg": "treatment muss modify|retain|avoid|share sein"})
        if not r.get("sources"):
            issues.append({"key": k, "level": "warn", "msg": "keine Quellenangabe (sources)"})
        if r.get("owner") in (None, "", "offen"):
            issues.append({"key": k, "level": "warn", "msg": "Risk Owner offen"})
        if r.get("treatment") == "modify" and not r.get("measures"):
            issues.append({"key": k, "level": "warn", "msg": "modify ohne Maßnahmen"})
    return issues


def normalize(r):
    r = dict(r)
    l, c = r.get("likelihood"), r.get("consequence")
    if isinstance(l, int) and isinstance(c, int):
        r["score"] = l * c
        r["level"] = level(l * c)
    rl, rc = r.get("residual_likelihood"), r.get("residual_consequence")
    if isinstance(rl, int) and isinstance(rc, int):
        r["residual_score"] = rl * rc
        r["residual_level"] = level(rl * rc)
    return r


# ---------------------------------------------------------------- Mapping
def get_path(obj, path):
    cur = obj
    for part in str(path).split("."):
        if isinstance(cur, dict):
            cur = cur.get(part)
        elif isinstance(cur, list) and part.isdigit():
            cur = cur[int(part)] if int(part) < len(cur) else None
        else:
            return None
    return cur


def fmt_list(v, spec):
    if not isinstance(v, list):
        return v
    item_fmt = spec.get("item")
    items = []
    for x in v:
        if isinstance(x, dict):
            items.append(item_fmt.format_map(SafeDict(x)) if item_fmt else "; ".join(f"{a}: {b}" for a, b in x.items() if b))
        else:
            items.append(str(x))
    return spec.get("join", "\n").join(items)


class SafeDict(dict):
    def __missing__(self, key):
        return ""


def resolve(spec, risk, ctx):
    if isinstance(spec, str):
        if spec == "$id":
            return ctx["register_id"]
        if spec == "$today":
            return date.today()
        if spec == "$assessment":
            return ctx["assessment_id"]
        v = get_path(risk, spec)
        return fmt_list(v, {"join": "\n"}) if isinstance(v, list) else v
    if isinstance(spec, dict):
        if "value" in spec:
            return spec["value"]
        if "template" in spec:
            flat = {k: fmt_list(v, spec) if isinstance(v, list) else v for k, v in risk.items()}
            flat.update({"assessment_id": ctx["assessment_id"], "register_id": ctx["register_id"]})
            return spec["template"].format_map(SafeDict(flat))
        v = resolve(spec.get("field", ""), risk, ctx)
        if isinstance(get_path(risk, spec.get("field", "")), list):
            v = fmt_list(get_path(risk, spec["field"]), spec)
        if "map" in spec and v is not None:
            v = spec["map"].get(str(v), v)
        if v in (None, "") and "default" in spec:
            v = spec["default"]
        return v
    return None


def header_map(ws, header_row):
    cols = {}
    for cell in ws[header_row]:
        if cell.value is not None and str(cell.value).strip():
            cols[str(cell.value).strip()] = cell.column
    return cols


def next_register_id(ws, id_col, header_row, id_cfg, used):
    pattern = re.compile(id_cfg.get("pattern", r"^R-(\d+)$"))
    mx = 0
    for row in ws.iter_rows(min_row=header_row + 1, min_col=id_col, max_col=id_col, values_only=True):
        m = pattern.match(str(row[0] or "").strip())
        if m:
            mx = max(mx, int(m.group(1)))
    for u in used:
        m = pattern.match(u)
        if m:
            mx = max(mx, int(m.group(1)))
    return id_cfg.get("format", "R-{n:03d}").format(n=mx + 1, year=date.today().year)


def last_data_row(ws, id_col, header_row):
    last = header_row
    for r in range(header_row + 1, ws.max_row + 1):
        if ws.cell(r, id_col).value not in (None, ""):
            last = r
    return last


# ---------------------------------------------------------------- Inspect
def file_risks(path: Path):
    warnings = []
    lock = path.with_name("~$" + path.name)
    if lock.exists():
        warnings.append({"code": "locked", "msg": f"Datei ist geöffnet ({lock.name} vorhanden) – erst schließen"})
    with zipfile.ZipFile(path) as z:
        names = z.namelist()
    if any(n.startswith(("xl/charts/", "xl/drawings/")) for n in names):
        warnings.append({"code": "drawings", "msg": "Datei enthält Diagramme/Formen/Bilder – openpyxl würde sie beim Speichern verlieren. Staging-Modus verwenden."})
    if any(n.startswith("xl/pivotTables/") for n in names):
        warnings.append({"code": "pivot", "msg": "Pivot-Tabellen vorhanden – nach dem Export in Excel aktualisieren."})
    if any("externalLink" in n for n in names):
        warnings.append({"code": "external", "msg": "Externe Verknüpfungen vorhanden – bitte nach Export prüfen."})
    return warnings


def inspect(path: Path):
    from openpyxl import load_workbook
    wb = load_workbook(path, keep_vba=path.suffix.lower() == ".xlsm")
    sheets = []
    for ws in wb.worksheets:
        guess, best = 1, -1
        for r in range(1, min(ws.max_row, 15) + 1):
            filled = sum(1 for c in ws[r] if isinstance(c.value, str) and c.value.strip())
            if filled > best:
                guess, best = r, filled
        headers = []
        for cell in ws[guess]:
            if cell.value is None:
                continue
            samples = [ws.cell(r, cell.column).value for r in range(guess + 1, min(ws.max_row, guess + 4) + 1)]
            dv = [str(d.formula1) for d in ws.data_validations.dataValidation if cell.coordinate.rstrip("0123456789") in str(d.sqref)]
            headers.append({"column": cell.column_letter, "header": str(cell.value).strip(), "samples": [str(s) for s in samples if s is not None][:3], "validation": dv[:1]})
        sheets.append({"sheet": ws.title, "headerRowGuess": guess, "rows": ws.max_row, "tables": list(ws.tables.keys()), "headers": headers})
    return {"file": str(path), "warnings": file_risks(path), "sheets": sheets}


# ---------------------------------------------------------------- Export
def export(args):
    from openpyxl import Workbook, load_workbook
    data = json.loads(Path(args.risks).read_text("utf-8"))
    mapping = json.loads(Path(args.mapping).read_text("utf-8"))
    register = Path(args.register)
    if not register.exists():
        out({"error": f"Register nicht gefunden: {register}"}, 1)

    issues = [i for i in validate(data) if i["level"] == "error"]
    candidates = [normalize(r) for r in data["risks"] if r.get("approved") is True and not r.get("export")]
    bad = {i["key"] for i in issues}
    blocked = [r["key"] for r in candidates if r["key"] in bad]
    candidates = [r for r in candidates if r["key"] not in bad]
    if not candidates:
        out({"mode": args.mode, "dryRun": args.dry_run, "rows": [], "blocked": blocked, "issues": issues, "msg": "Keine freigegebenen, noch nicht exportierten Risiken ohne Fehler."})

    warnings = file_risks(register)
    if args.mode == "append" and not args.dry_run and not args.force:
        hard = [w for w in warnings if w["code"] in ("locked", "drawings")]
        if hard:
            out({"error": "Export abgebrochen", "warnings": warnings}, 1)

    keep_vba = register.suffix.lower() == ".xlsm"
    wb = load_workbook(register, keep_vba=keep_vba)
    sheet = mapping.get("sheet") or wb.worksheets[0].title
    if sheet not in wb.sheetnames:
        out({"error": f"Blatt '{sheet}' nicht gefunden. Vorhanden: {wb.sheetnames}"}, 1)
    ws = wb[sheet]
    hr = int(mapping.get("headerRow", 1))
    cols = header_map(ws, hr)
    missing = [h for h in mapping["columns"] if h not in cols]
    if missing:
        out({"error": f"Spalten nicht im Register gefunden: {missing}", "vorhanden": list(cols)}, 1)
    id_header = mapping.get("idColumn")
    id_col = cols.get(id_header) if id_header else min(cols.values())
    dedup_header = mapping.get("sourceRefColumn")
    existing_refs = set()
    if dedup_header and dedup_header in cols:
        for (v,) in ws.iter_rows(min_row=hr + 1, min_col=cols[dedup_header], max_col=cols[dedup_header], values_only=True):
            if v:
                existing_refs.add(str(v).strip())

    start = last_data_row(ws, id_col, hr) + 1
    used, rows, skipped = [], [], []
    for r in candidates:
        ref = f"{data.get('assessment_id', '')}/{r['key']}"
        if any(ref in x for x in existing_refs):
            skipped.append({"key": r["key"], "reason": "bereits im Register (sourceRefColumn)"})
            continue
        rid = r.get("register_id") or (next_register_id(ws, id_col, hr, mapping.get("id", {}), used) if mapping.get("id", {}).get("generate", True) else None)
        if rid:
            used.append(rid)
        ctx = {"register_id": rid, "assessment_id": data.get("assessment_id", "")}
        values = {h: resolve(spec, r, ctx) for h, spec in mapping["columns"].items()}
        rows.append({"key": r["key"], "register_id": rid, "row": start + len(rows), "values": values, "ref": ref})

    result = {"mode": args.mode, "dryRun": args.dry_run, "sheet": sheet, "startRow": start, "rows": rows,
              "skipped": skipped, "blocked": blocked, "issues": issues, "warnings": warnings}
    if args.dry_run or not rows:
        out(result)

    stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    if args.mode == "append":
        bdir = Path(args.backup_dir or register.parent / "_Backups")
        bdir.mkdir(parents=True, exist_ok=True)
        backup = bdir / f"{register.stem}.{stamp}{register.suffix}"
        shutil.copy2(register, backup)
        result["backup"] = str(backup)
        max_col = max(cols.values())
        for item in rows:
            rr = item["row"]
            if mapping.get("copyStyleFromRowAbove", True) and rr - 1 > hr:
                for c in range(1, max_col + 1):
                    src, dst = ws.cell(rr - 1, c), ws.cell(rr, c)
                    if src.has_style:
                        dst._style = copy(src._style)
            for h, v in item["values"].items():
                cell = ws.cell(rr, cols[h])
                cell.value = v
                if isinstance(v, (date, datetime)):
                    cell.number_format = mapping.get("dateFormat", "DD.MM.YYYY")
                elif isinstance(v, str) and "\n" in v:
                    al = copy(cell.alignment)
                    al.wrap_text = True
                    cell.alignment = al
        last = rows[-1]["row"]
        for t in ws.tables.values():  # Excel-Tabellen (ListObjects) verlängern
            m = re.match(r"([A-Z]+)(\d+):([A-Z]+)(\d+)", t.ref)
            if m and int(m.group(2)) == hr and int(m.group(4)) < last:
                t.ref = f"{m.group(1)}{m.group(2)}:{m.group(3)}{last}"
                if t.autoFilter is not None:
                    t.autoFilter.ref = t.ref
        wb.save(register)
        result["written"] = str(register)
    else:  # staging
        sdir = Path(args.staging_dir or Path(args.risks).parent)
        sdir.mkdir(parents=True, exist_ok=True)
        target = sdir / f"export-{data.get('assessment_id', 'RA')}-{stamp}.xlsx"
        nwb = Workbook()
        nws = nwb.active
        nws.title = sheet[:31]
        headers = sorted(cols.items(), key=lambda kv: kv[1])
        for h, c in headers:
            cell = nws.cell(1, c, h)
            src = ws.cell(hr, c)
            if src.has_style:
                cell.font, cell.fill, cell.border, cell.alignment = copy(src.font), copy(src.fill), copy(src.border), copy(src.alignment)
            letter = src.column_letter
            if ws.column_dimensions[letter].width:
                nws.column_dimensions[letter].width = ws.column_dimensions[letter].width
        for i, item in enumerate(rows, start=2):
            for h, v in item["values"].items():
                cell = nws.cell(i, cols[h], v)
                if isinstance(v, (date, datetime)):
                    cell.number_format = mapping.get("dateFormat", "DD.MM.YYYY")
        nwb.save(target)
        result["written"] = str(target)

    # Export-Vermerk in risks.json (verhindert Doppelexport)
    marks = {x["key"]: x for x in rows}
    for r in data["risks"]:
        if r.get("key") in marks:
            r["export"] = {"mode": args.mode, "register_id": marks[r["key"]]["register_id"], "at": datetime.now().isoformat(timespec="seconds"), "target": result["written"]}
    Path(args.risks).write_text(json.dumps(data, ensure_ascii=False, indent=2), "utf-8")
    out(result)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--inspect")
    ap.add_argument("--validate", action="store_true")
    ap.add_argument("--risks")
    ap.add_argument("--mapping")
    ap.add_argument("--register")
    ap.add_argument("--mode", choices=["append", "staging"], default="append")
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--force", action="store_true")
    ap.add_argument("--backup-dir")
    ap.add_argument("--staging-dir")
    a = ap.parse_args()
    try:
        if a.inspect:
            out(inspect(Path(a.inspect)))
        if a.validate:
            data = json.loads(Path(a.risks).read_text("utf-8"))
            out({"issues": validate(data), "count": len(data.get("risks", []))})
        if not (a.risks and a.mapping and a.register):
            ap.error("--risks, --mapping und --register sind nötig")
        export(a)
    except SystemExit:
        raise
    except Exception as e:  # noqa: BLE001
        out({"error": f"{type(e).__name__}: {e}"}, 1)


if __name__ == "__main__":
    main()
