---
description: Gate-Review eines Projekts gegen seine Anforderungs-Checkliste (Status je Anforderung, Gate-Empfehlung)
agent: architect-reviewer
---
Gate-Review für **$1** (Gate: $ARGUMENTS).

1. `vault/Cockpit/20-Projekte/$1*/anforderungen.md` lesen; fehlt sie, abbrechen und `/requirements $1` empfehlen.
2. Nachweise suchen: Reviews, ADRs, Threat Models, Assessments, Cloud-Checks, Ausnahmen, verlinkte Dokumente.
3. Status je Anforderung aktualisieren (nur wenn belegt – Fundstelle in „Nachweis“), sonst unverändert lassen.
4. Abschnitt `## Gate-Review <Datum>` anhängen: Empfehlung **bestanden / bestanden mit Auflagen / nicht bestanden**,
   Begründung, Auflagen als Tasks mit 📅, offene Ausnahmen, Risiko-Kandidaten für das Register.
