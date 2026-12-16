---
description: Risiko-Reviews auf Basis des führenden Excel-Registers – fällige Reviews, Hygiene, Vorschläge zur Neubewertung
agent: risk-analyst
---
Führe ein Review des Risikoregisters durch (Fokus/Filter: $ARGUMENTS).

1. Register lesen: `node dashboard/cli.mjs register` (bzw. `--json`). Das Excel ist führend – **du änderst es nicht**.
2. Fällige Reviews (`Review` ≤ heute + 14 Tage) und Hygiene-Probleme auflisten: kein Owner, kein Restrisiko,
   kritisches/hohes Restrisiko ohne Behandlung, mit * markierte (berechnete) Restwerte prüfen lassen.
3. Pro fälligem Risiko Kontext aus dem Vault ziehen: neue Incidents, Threat Models, Assessments, Ausnahmen und
   System-Steckbriefe mit Bezug (Suche nach Register-ID, System, Asset).
4. Vorschlag je Risiko: unverändert / Neubewertung (mit Begründung nach `methodik/risk-methodik.md`) / schließen.
5. Ergebnis als `vault/Cockpit/60-Risks/review-<YYYY-MM-DD>.md`: Tabelle ID | Titel | Restrisiko | Vorschlag | Begründung,
   danach Detailabschnitte. Übersicht der Restrisiko-Verteilung (niedrig/mittel/hoch/kritisch).
Die Übernahme ins Excel macht der Mensch.
