---
description: Grober Status der GitHub-Projekte (PRs, Issues, CI, letzte Aktivität)
agent: vault-keeper
---
Führe `scripts/repo-status.sh` aus (liest die Repo-Liste aus `vault/Cockpit/90-Kontext/repos.md`) und fasse zusammen:
Ampel je Repo (CI rot/offene Review-PRs/keine Aktivität > 30 Tage), Auffälligkeiten, empfohlene nächste Schritte.
Filter/Fokus: $ARGUMENTS. Nichts ändern, nur berichten.
