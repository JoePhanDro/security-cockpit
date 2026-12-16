---
description: Security-Anforderungen für ein Projekt/System aus dem Mindeststandard ableiten (Checkliste + Gate-Kriterien)
agent: architect-reviewer
---
**Gerüst per Code (Pflicht):** Existiert die Notiz noch nicht, lege sie an mit
`node dashboard/cli.mjs new requirements --title "<Titel>"` (Titel = Projektname)
(optional `--set feld=wert`, z. B. `--set 'systems=["[[mes]]"]'`). Die Ausgabe nennt den Pfad – fülle dann nur den Inhalt
aus, ändere Dateiname, `id` und Frontmatter-Struktur nicht. Zum Schluss `node dashboard/cli.mjs lint <pfad>` ausführen
und alle Fehler (✘) beheben.

Projekt/System: **$ARGUMENTS**

1. Kontext sammeln: Projektnotizen in `20-Projekte/`, System-Steckbrief(e) in `15-Systeme/`, Schutzbedarf, Datenklassen,
   Hosting. Fehlt der Schutzbedarf, als Annahme kennzeichnen.
2. Mindeststandard über den Index durchgehen (`node dashboard/cli.mjs ms-find "<Thema>"`, z. B. Cloud, Authentisierung,
   Logging, Verschlüsselung; `--json` liefert auch die Verbindlichkeit muss/soll/kann) und **nur zutreffende** Anforderungen übernehmen –
   jeweils mit Original-Referenz, Kurzfassung und Begründung „gilt weil …“ (z. B. Internetexposition, personenbezogene Daten, Cloud).
3. Datei `vault/Cockpit/20-Projekte/<projekt>/anforderungen.md` nach `_Templates/requirements.md` erstellen bzw. ergänzen
   (bestehende Status-Werte nie zurücksetzen).
4. Bestehende Ausnahmen (`57-Ausnahmen/`) für dieses System als Status „Ausnahme [[EX-…]]“ eintragen.
5. Referenzen prüfen: `node dashboard/cli.mjs ms-check` – unbekannte IDs korrigieren.
6. Zusammenfassung: Anzahl Anforderungen, davon „muss“, offene Punkte, empfohlene nächste Schritte (Threat Model, Review).
