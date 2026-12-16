# Incident-Handling im Cockpit

Phasen (angelehnt an NIST SP 800-61): `new` → `triage` → `containment` → `eradication` → `recovery` → `closed`.

## Severity

| Severity | Kriterien (Orientierung) |
|---|---|
| `critical` | aktive Kompromittierung mit Ausbreitung, Produktionsausfall, Datenabfluss bestätigt |
| `high` | bestätigte Kompromittierung einzelner Systeme/Identitäten, Meldepflicht wahrscheinlich |
| `medium` | verdächtige Aktivität, Kompromittierung nicht bestätigt, begrenzte Systeme |
| `low` | Policy-Verstoß, False-Positive-Verdacht, keine Auswirkung erkennbar |

## Notiz-Pflege

- **Timeline**: jede Zeile `- YYYY-MM-DD HH:MM (UTC|lokal) – Ereignis – Quelle`. Zeitzone immer angeben.
- **IOCs**: im Frontmatter `iocs:` als Liste `typ:wert` (z. B. `ip:203.0.113.10`, `domain:evil.example`,
  `sha256:…`, `user:max.muster@firma.tld`, `host:SRV-123`).
- **Entscheidungen** mit Uhrzeit und Entscheider festhalten.
- Beweissicherung: nur dokumentieren, wo Artefakte liegen – keine Artefakte selbst in den Vault kopieren.

## Anreicherung (`/incident-enrich`)

Reihenfolge:
1. Vault: frühere Incidents mit gleichen IOCs/Hosts/Usern, Asset-/Kontextnotizen, Threat Models betroffener Systeme.
2. KQL-Library: passende Queries (IOC-Typ, MITRE) vorschlagen, Parameter mit IOCs befüllen.
3. Optional (nur nach Bestätigung): Queries per `scripts/kql-run.sh` ausführen, Read-only `az`/`aws`-Abfragen.
4. Ergebnis als Abschnitt `## Anreicherung YYYY-MM-DD HH:MM` anhängen – nie bestehende Abschnitte überschreiben.

## Abschluss

Post-Incident-Report: Zusammenfassung, Timeline, Root Cause, Auswirkungen, Maßnahmen (mit Owner/`due`),
Lessons Learned, neue Risiken (→ `60-Risks/`), neue Detections (→ `70-KQL/`).
