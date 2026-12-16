---
description: Neue KQL-Query aus Beschreibung erzeugen und in der Library ablegen
agent: kql-engineer
---
**Gerüst per Code (Pflicht):** Existiert die Notiz noch nicht, lege sie an mit
`node dashboard/cli.mjs new kql --title "<Titel>"`
(optional `--set feld=wert`, z. B. `--set 'systems=["[[mes]]"]'`). Die Ausgabe nennt den Pfad – fülle dann nur den Inhalt
aus, ändere Dateiname, `id` und Frontmatter-Struktur nicht. Zum Schluss `node dashboard/cli.mjs lint <pfad>` ausführen
und alle Fehler (✘) beheben.

Erzeuge eine KQL-Query für: **$ARGUMENTS**

- Produkt ableiten (Sentinel/Log Analytics oder Defender XDR) oder nachfragen, wenn unklar.
- Erst `70-KQL/` nach ähnlichen Queries durchsuchen.
- Konventionen aus `methodik/kql-konventionen.md`, Schema aus `90-Kontext/kql-schema.md`.
- Notiz nach `_Templates/kql.md` in `vault/Cockpit/70-KQL/kql-<kurzname>.md` mit Zweck, Query, Parametern,
  MITRE, erwarteten False Positives, Status `draft`.
