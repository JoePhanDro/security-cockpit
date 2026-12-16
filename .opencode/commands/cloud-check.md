---
description: Read-only Cloud-Check (Azure/AWS) ausführen und Findings priorisiert ablegen
agent: architect-reviewer
---
Cloud-Check: **$ARGUMENTS** (z. B. „azure storage public access sub-xyz“, „aws s3 public account 1234“,
„azure defender recommendations high“).

- Nur lesende Befehle (`az … list|show`, `az graph query`, `aws … describe-*|list-*|get-*`).
  Vor dem ersten Befehl die geplanten Befehle auflisten.
- Ergebnisse priorisiert zusammenfassen (kritisch → niedrig), mit betroffenen Ressourcen und Empfehlung.
- Ablage `vault/Cockpit/80-Cloud/<datum>-<kurzname>.md`. Relevante Findings als Risiko-Kandidaten benennen.
