---
description: Neuen Incident anlegen (Severity, Timeline, IOCs, nächste Schritte)
agent: incident-handler
---
Lege einen Incident an aus: **$ARGUMENTS**

- Nächste ID `INC-<Jahr>-NNN` in `vault/Cockpit/55-Incidents/`, Notiz nach `_Templates/incident.md`.
- Severity gemäß `methodik/incident-playbook.md` begründet vorschlagen.
- Erste Timeline-Einträge und IOCs aus der Beschreibung extrahieren (normalisiert).
- Abschnitt „Nächste Schritte“ mit 3–7 konkreten Aktionen für die aktuelle Phase.
- Frühere Incidents mit gleichen Systemen/IOCs suchen und verlinken.
