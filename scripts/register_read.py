#!/usr/bin/env python3
"""Liest das Excel-Risikoregister (führendes Risikomanagement) und normalisiert es für das Cockpit.

Aufruf: register_read.py --register <xlsx> --mapping <register-read.json>
Ausgabe: JSON {file, mtime, sheet, risks:[…], warnings:[…]} auf stdout. Liest nur (read-only, berechnete Werte).
"""
import argparse
import json
import re
import sys
from datetime import date, datetime
from pathlib import Path

DEFAULT_LEVELS = [(4, "niedrig"), (9, "mittel"), (16, "hoch"), (25, "kritisch")]


def out(obj, code=0):
    print(json.dumps(obj, ensure_ascii=False, default=str))
    sys.exit(code)


def to_num(v, vmap):
    """Zahl aus Zelle; Textwerte über valueMaps (case-insensitive) oder führende Ziffer ("3 - möglich")."""
    if v is None or v == "":
        return None
    if isinstance(v, bool):
        return None
    if isinstance(v, (int, float)):
        return float(v)
    s = str(v).strip()
    if vmap:
        for k, num in vmap.items():
            if s.lower() == str(k).lower():
                return float(num)
    m = re.match(r"^\s*(\d+(?:[.,]\d+)?)", s)
    return float(m.group(1).replace(",", ".")) if m else None


def to_date(v):
    if isinstance(v, datetime):
        return v.date().isoformat()
    if isinstance(v, date):
        return v.isoformat()
    if isinstance(v, str):
        m = re.match(r"^(\d{1,2})\.(\d{1,2})\.(\d{4})", v.strip())
        if m:
            return f"{m.group(3)}-{int(m.group(2)):02d}-{int(m.group(1)):02d}"
        m = re.match(r"^(\d{4}-\d{2}-\d{2})", v.strip())
        if m:
            return m.group(1)
    return None


def level_of(score, levels):
    if score is None:
        return None
    for mx, label in levels:
        if score <= mx:
            return label
    return levels[-1][1]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--register", required=True)
    ap.add_argument("--mapping", required=True)
    a = ap.parse_args()
    reg, mp = Path(a.register), Path(a.mapping)
    if not reg.exists():
        out({"error": f"Register nicht gefunden: {reg}"}, 1)
    if not mp.exists():
        out({"error": f"Lese-Mapping fehlt: {mp} (Vorlage: methodik/register-read.example.json)"}, 1)
    m = json.loads(mp.read_text("utf-8"))
    from openpyxl import load_workbook

    wb = load_workbook(reg, read_only=True, data_only=True)
    sheet = m.get("sheet") or wb.sheetnames[0]
    if sheet not in wb.sheetnames:
        out({"error": f"Blatt '{sheet}' nicht gefunden. Vorhanden: {wb.sheetnames}"}, 1)
    ws = wb[sheet]
    hr = int(m.get("headerRow", 1))
    rows = ws.iter_rows(min_row=hr, values_only=True)
    header = next(rows, None) or ()
    idx = {str(h).strip(): i for i, h in enumerate(header) if h is not None and str(h).strip()}
    cols = m.get("columns", {})
    missing = [f"{field} → '{col}'" for field, col in cols.items() if col and col not in idx]
    warnings = [{"msg": f"Spalte nicht gefunden: {x}"} for x in missing]
    vmaps = {k: v for k, v in (m.get("valueMaps") or {}).items()}
    levels = [(x["max"], x["label"]) for x in m.get("levels", [])] or DEFAULT_LEVELS
    closed = {s.lower() for s in m.get("closedStatuses", ["geschlossen", "closed", "erledigt"])}
    scale = float(m.get("scaleMax", 5))

    def cell(row, field):
        col = cols.get(field)
        if not col or col not in idx or idx[col] >= len(row):
            return None
        return row[idx[col]]

    risks = []
    excel_row = hr
    for row in rows:
        excel_row += 1
        rid = cell(row, "id")
        if rid is None or str(rid).strip() == "":
            continue
        num = lambda f, mapkey=None: to_num(cell(row, f), vmaps.get(mapkey or f))  # noqa: E731
        lk, ck = num("likelihood"), num("consequence", "consequence")
        rl, rc = num("residual_likelihood", "likelihood"), num("residual_consequence", "consequence")
        score = num("score")
        score_computed = False
        if score is None and lk and ck:
            score, score_computed = lk * ck, True
        rscore = num("residual_score")
        rscore_computed = False
        if rscore is None and rl and rc:  # z. B. Formelzelle ohne gespeicherten Wert (nach openpyxl-Export)
            rscore, rscore_computed = rl * rc, True
        rlevel_raw = cell(row, "residual_level")
        level_raw = cell(row, "level")
        status = str(cell(row, "status") or "").strip()
        r = {
            "id": str(rid).strip(), "row": excel_row,
            "title": str(cell(row, "title") or "").strip(),
            "owner": str(cell(row, "owner") or "").strip() or None,
            "treatment": str(cell(row, "treatment") or "").strip() or None,
            "status": status or None,
            "closed": status.lower() in closed,
            "review_date": to_date(cell(row, "review_date")),
            "likelihood": lk, "consequence": ck, "score": score,
            "level": (str(level_raw).strip().lower() if level_raw else None) or level_of(score, levels),
            "residual_likelihood": rl, "residual_consequence": rc, "residual_score": rscore,
            "residual_level": (str(rlevel_raw).strip().lower() if rlevel_raw else None) or level_of(rscore, levels),
            "score_computed": score_computed, "residual_computed": rscore_computed,
            "system": str(cell(row, "system") or "").strip() or None,
            "description": str(cell(row, "description") or "").strip()[:600] or None,
            "source": str(cell(row, "source") or "").strip() or None,
        }
        if scale != 5:  # andere Skala (z. B. 1–4) → für die 5×5-Darstellung nur Werte durchreichen
            r["scale"] = scale
        risks.append(r)

    stat = reg.stat()
    out({"file": str(reg), "mtime": stat.st_mtime, "sheet": sheet, "count": len(risks), "risks": risks, "warnings": warnings,
         "hasResidualMatrix": any(r["residual_likelihood"] and r["residual_consequence"] for r in risks)})


if __name__ == "__main__":
    try:
        main()
    except SystemExit:
        raise
    except Exception as e:  # noqa: BLE001
        out({"error": f"{type(e).__name__}: {e}"}, 1)
