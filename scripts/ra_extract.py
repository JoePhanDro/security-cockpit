#!/usr/bin/env python3
"""Text-Extraktion für Risk Assessments und Quellen (ISO 27005, Mindeststandard).

Aufruf:  ra_extract.py <eingabe-ordner> <ausgabe-ordner>
Erzeugt pro Datei eine Markdown-Datei mit Fundstellen-Markern (Seite/Abschnitt/Blatt),
damit der Agent Aussagen belegen kann. Unveränderte Dateien (gleicher SHA-256) werden übersprungen.
Ausgabe auf stdout: JSON-Zusammenfassung.

Abhängigkeiten: pdftotext (poppler-utils) ODER pypdf; openpyxl für Excel; pandoc optional für Word.
Ohne pandoc wird .docx direkt aus dem XML gelesen.
"""
import hashlib
import json
import re
import shutil
import subprocess
import sys
import zipfile
from datetime import datetime
from pathlib import Path
from xml.etree import ElementTree as ET

TEXT_EXT = {".md", ".txt", ".csv", ".json", ".yaml", ".yml", ".log", ".kql", ".tf", ".bicep", ".xml"}
IMG_EXT = {".png", ".jpg", ".jpeg", ".gif", ".bmp", ".svg", ".vsdx", ".drawio"}
W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
A = "{http://schemas.openxmlformats.org/drawingml/2006/main}"


def sha256(p: Path) -> str:
    h = hashlib.sha256()
    with p.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def pdf_text(p: Path) -> str:
    if shutil.which("pdftotext"):
        out = subprocess.run(["pdftotext", "-layout", "-enc", "UTF-8", str(p), "-"], capture_output=True, timeout=300)
        if out.returncode == 0:
            pages = out.stdout.decode("utf-8", "replace").split("\f")
            return "\n".join(f"\n## [Seite {i}]\n\n{t.strip()}" for i, t in enumerate(pages, 1) if t.strip())
    try:
        from pypdf import PdfReader
    except ImportError:
        raise RuntimeError("Weder pdftotext noch pypdf verfügbar (sudo apt install poppler-utils)")
    reader = PdfReader(str(p))
    return "\n".join(f"\n## [Seite {i}]\n\n{(pg.extract_text() or '').strip()}" for i, pg in enumerate(reader.pages, 1))


def docx_text(p: Path) -> str:
    if shutil.which("pandoc"):
        out = subprocess.run(["pandoc", "-f", "docx", "-t", "gfm", "--wrap=none", str(p)], capture_output=True, timeout=300)
        if out.returncode == 0:
            return out.stdout.decode("utf-8", "replace")
    with zipfile.ZipFile(p) as z:
        root = ET.fromstring(z.read("word/document.xml"))
    lines = []
    for para in root.iter(f"{W}p"):
        style = para.find(f"{W}pPr/{W}pStyle")
        text = "".join(t.text or "" for t in para.iter(f"{W}t"))
        if not text.strip():
            continue
        sid = style.get(f"{W}val", "") if style is not None else ""
        m = re.search(r"(\d)$", sid) if re.search(r"heading|berschrift", sid, re.I) else None
        lines.append(("#" * int(m.group(1)) + " " if m else "") + text)
    return "\n\n".join(lines)


def pptx_text(p: Path) -> str:
    parts = []
    with zipfile.ZipFile(p) as z:
        slides = sorted((n for n in z.namelist() if re.match(r"ppt/slides/slide\d+\.xml$", n)), key=lambda n: int(re.findall(r"\d+", n)[-1]))
        for i, name in enumerate(slides, 1):
            root = ET.fromstring(z.read(name))
            text = "\n".join(t.text for t in root.iter(f"{A}t") if t.text and t.text.strip())
            parts.append(f"\n## [Folie {i}]\n\n{text}")
    return "\n".join(parts)


def xlsx_text(p: Path, max_rows: int = 2000) -> str:
    from openpyxl import load_workbook
    wb = load_workbook(p, read_only=True, data_only=True)
    parts = []
    for ws in wb.worksheets:
        rows = []
        for r in ws.iter_rows(values_only=True):
            if r is None or all(v is None or str(v).strip() == "" for v in r):
                continue
            rows.append(["" if v is None else str(v).replace("|", "\\|").replace("\n", " ") for v in r])
            if len(rows) >= max_rows:
                break
        if not rows:
            continue
        width = max(len(r) for r in rows)
        rows = [r + [""] * (width - len(r)) for r in rows]
        md = ["| " + " | ".join(rows[0]) + " |", "|" + "---|" * width] + ["| " + " | ".join(r) + " |" for r in rows[1:]]
        parts.append(f"\n## [Blatt {ws.title}]\n\n" + "\n".join(md))
    return "\n".join(parts)


def extract(p: Path) -> str:
    ext = p.suffix.lower()
    if ext == ".pdf":
        return pdf_text(p)
    if ext == ".docx":
        return docx_text(p)
    if ext == ".pptx":
        return pptx_text(p)
    if ext in (".xlsx", ".xlsm"):
        return xlsx_text(p)
    if ext in TEXT_EXT:
        return p.read_text("utf-8", errors="replace")
    if ext in IMG_EXT:
        return "_Bild/Diagramm – Inhalt wurde nicht automatisch extrahiert. Bitte eine kurze Beschreibung als .md danebenlegen._"
    if ext in (".doc", ".xls", ".ppt"):
        raise RuntimeError("Altes Office-Format – bitte als .docx/.xlsx/.pptx oder PDF speichern")
    raise RuntimeError(f"Dateityp {ext} nicht unterstützt")


def main() -> int:
    if len(sys.argv) != 3:
        print(__doc__, file=sys.stderr)
        return 2
    src, dst = Path(sys.argv[1]), Path(sys.argv[2])
    if not src.is_dir():
        print(json.dumps({"error": f"Ordner fehlt: {src}"}))
        return 1
    dst.mkdir(parents=True, exist_ok=True)
    result = {"processed": [], "skipped": [], "errors": [], "warnings": [], "at": datetime.now().isoformat(timespec="seconds")}
    index = []
    for p in sorted(x for x in src.rglob("*") if x.is_file() and not x.name.startswith(("~$", ".")) and x.name != "LIESMICH.txt" and "_extract" not in x.parts and "_text" not in x.parts):
        rel = p.relative_to(src).as_posix()
        out = dst / (re.sub(r"[^A-Za-z0-9._-]+", "_", rel) + ".md")
        digest = sha256(p)
        if out.exists() and f"sha256: {digest}" in out.read_text("utf-8", errors="replace")[:600]:
            result["skipped"].append(rel)
            index.append((rel, out.name, "unverändert"))
            continue
        try:
            text = extract(p)
            header = f"---\nsource: {rel}\nsha256: {digest}\nextracted: {result['at']}\nchars: {len(text)}\n---\n# Quelle: {rel}\n"
            out.write_text(header + text + "\n", "utf-8")
            result["processed"].append({"file": rel, "chars": len(text)})
            body = re.sub(r"## \[Seite \d+\]", "", text).strip()
            if p.suffix.lower() == ".pdf" and len(body) < 50:
                result["warnings"].append({"file": rel, "msg": "kaum Text – vermutlich Scan. OCR nötig (z. B. ocrmypdf) oder Text beilegen."})
            index.append((rel, out.name, f"{len(text)} Zeichen"))
        except Exception as e:  # noqa: BLE001 – jede Datei einzeln behandeln
            result["errors"].append({"file": rel, "error": str(e)})
            index.append((rel, "–", f"FEHLER: {e}"))
    (dst / "_index.md").write_text(
        "# Extrahierte Quellen\n\n| Datei | Extrakt | Status |\n|---|---|---|\n"
        + "\n".join(f"| {a} | {b} | {c} |" for a, b, c in index) + "\n", "utf-8")
    print(json.dumps(result, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
