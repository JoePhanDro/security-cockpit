---
description: System-Steckbrief anlegen oder aktualisieren und vorhandene Notizen/Register-Risiken verknüpfen
agent: architect-reviewer
---
**Gerüst per Code (Pflicht):** Existiert die Notiz noch nicht, lege sie an mit
`node dashboard/cli.mjs new system --title "<Titel>" --name <kurzname>`
(optional `--set feld=wert`, z. B. `--set 'systems=["[[mes]]"]'`). Die Ausgabe nennt den Pfad – fülle dann nur den Inhalt
aus, ändere Dateiname, `id` und Frontmatter-Struktur nicht. Zum Schluss `node dashboard/cli.mjs lint <pfad>` ausführen
und alle Fehler (✘) beheben.

System: **$ARGUMENTS**

1. Prüfe `vault/Cockpit/15-Systeme/` auf einen vorhandenen Steckbrief (auch ähnliche Namen). Existiert er, aktualisiere ihn.
2. Sonst neu nach `_Templates/system.md` als `15-Systeme/<kurzname>.md` (Dateiname = Linkname, nur `a-z0-9-`).
3. Felder aus vorhandenem Wissen füllen: Notizen im Vault (Reviews, ADRs, Threat Models, Assessments, Incidents,
   Confluence-Spiegel in `90-Kontext/`), Register (`node dashboard/cli.mjs register` → passende IDs in `register_ids`).
   Unbekanntes als `offen:` – Subscription-/Account-IDs nur übernehmen, wenn sie belegt sind
   (optional lesend prüfbar: `az account list`, `az graph query`).
4. Bestehende Notizen, die eindeutig dieses System betreffen, bekommen `systems: ["[[<kurzname>]]"]` im Frontmatter
   (nur innerhalb von `vault/Cockpit/`, sonst nur auflisten).
5. Abschluss: Liste der Verknüpfungen und offenen Punkte (Owner, Schutzbedarf, Datenklassen).
