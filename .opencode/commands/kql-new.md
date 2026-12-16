---
description: Neue KQL-Query aus Beschreibung erzeugen und in der Library ablegen
agent: kql-engineer
---
Erzeuge eine KQL-Query für: **$ARGUMENTS**

- Produkt ableiten (Sentinel/Log Analytics oder Defender XDR) oder nachfragen, wenn unklar.
- Erst `70-KQL/` nach ähnlichen Queries durchsuchen.
- Konventionen aus `methodik/kql-konventionen.md`, Schema aus `90-Kontext/kql-schema.md`.
- Notiz nach `_Templates/kql.md` in `vault/Cockpit/70-KQL/kql-<kurzname>.md` mit Zweck, Query, Parametern,
  MITRE, erwarteten False Positives, Status `draft`.
