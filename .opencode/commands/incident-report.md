---
description: Post-Incident-Report erzeugen inkl. Lessons Learned, neuen Risiken und Detections
agent: incident-handler
---
Erstelle für **$ARGUMENTS** einen Post-Incident-Report als Abschnitt `## Abschlussbericht` (Struktur siehe
`methodik/incident-playbook.md`, „Abschluss“). Schlage danach vor:
- neue/zu aktualisierende Risiken (→ `/risk-new`),
- neue Detections (→ `/kql-new`),
- Maßnahmen als Tasks mit Owner und `📅`.
Setze `status: closed` erst nach Bestätigung durch den Nutzer.
