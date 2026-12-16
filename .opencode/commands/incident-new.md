---
description: Neuen Incident anlegen (Severity, Timeline, IOCs, nächste Schritte)
agent: incident-handler
---
**Gerüst per Code (Pflicht):** Existiert die Notiz noch nicht, lege sie an mit
`node dashboard/cli.mjs new incident --title "<Titel>" --id <reservierte ID>`
(optional `--set feld=wert`, z. B. `--set 'systems=["[[mes]]"]'`). Die Ausgabe nennt den Pfad – fülle dann nur den Inhalt
aus, ändere Dateiname, `id` und Frontmatter-Struktur nicht. Zum Schluss `node dashboard/cli.mjs lint <pfad>` ausführen
und alle Fehler (✘) beheben.

Lege einen Incident an aus: **$ARGUMENTS**

- Nächste ID `INC-<Jahr>-NNN` in `vault/Cockpit/55-Incidents/`, Notiz nach `_Templates/incident.md`.
- Severity gemäß `methodik/incident-playbook.md` begründet vorschlagen.
- Erste Timeline-Einträge aus der Beschreibung; IOCs **per Code**: Beschreibung in die Notiz schreiben, dann
  `node dashboard/cli.mjs iocs "<pfad>" --write` (normalisiert, ins Frontmatter). Im Fließtext nur defangte Werte.
- Abschnitt „Nächste Schritte“ mit 3–7 konkreten Aktionen für die aktuelle Phase.
- Frühere Incidents mit gleichen Systemen/IOCs suchen und verlinken.
