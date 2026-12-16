---
type: risk
id: R-2026-001
title: Öffentlich erreichbare Storage Accounts (Beispiel)
approach: asset-based
asset: Azure Storage Accounts (Abteilungs-Subscriptions)
threat: externer Angreifer / automatisierte Scanner
vulnerability: Public Network Access aktiv, teils anonyme Blob-Zugriffe erlaubt
cia: [C, I]
owner: offen
likelihood: 3
consequence: 4
score: 12
residual_likelihood: 1
residual_consequence: 4
residual_score: 4
treatment: modify
annex_a: [A.8.3, A.8.20, A.8.22]
status: analysed
review_date: 2026-12-22
created: 2026-12-15
source: Beispiel
tags: [risk, beispiel]
---
# Öffentlich erreichbare Storage Accounts (Beispiel)

## Risikoszenario
Ein externer Angreifer nutzt öffentlich erreichbare Storage Accounts mit erlaubtem anonymem Zugriff aus, was zum
Abfluss vertraulicher Projektdaten und möglicher Manipulation von Artefakten führt.

## Risikobehandlungsplan
- [ ] Azure Policy „Storage accounts should disable public network access“ im Audit-Modus zuweisen 📅 2026-12-19
- [ ] Bestandsaufnahme per `/cloud-check azure storage public access` 📅 2026-12-18
