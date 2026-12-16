---
type: incident
id: INC-2026-001
title: Verdächtige Anmeldung nach Phishing-Mail (Beispiel)
severity: medium
status: triage
detected: 2026-12-15
owner: ich
systems: [Entra ID]
iocs: [ip:203.0.113.10, domain:evil.example]
mitre: [T1566, T1078]
reporting: prüfen
due: 2026-12-16
created: 2026-12-15
tags: [incident, beispiel]
---
# Verdächtige Anmeldung nach Phishing-Mail (Beispiel)

## Zusammenfassung
Beispiel-Incident zum Testen von `/incident-enrich INC-2026-001`.

## Timeline
- 2026-12-15 08:12 (lokal) – Nutzer meldet Phishing-Mail – Service Desk
- 2026-12-15 08:40 (lokal) – Erfolgreiche Anmeldung von 203.0.113.10 – SigninLogs
