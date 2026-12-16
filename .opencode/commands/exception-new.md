---
description: Ausnahme vom Mindeststandard anlegen (Begründung, Kompensation, Restrisiko, Ablaufdatum)
agent: risk-analyst
---
**Gerüst per Code (Pflicht):** Existiert die Notiz noch nicht, lege sie an mit
`node dashboard/cli.mjs new exception --title "<Titel>" --id <reservierte ID>`
(optional `--set feld=wert`, z. B. `--set 'systems=["[[mes]]"]'`). Die Ausgabe nennt den Pfad – fülle dann nur den Inhalt
aus, ändere Dateiname, `id` und Frontmatter-Struktur nicht. Zum Schluss `node dashboard/cli.mjs lint <pfad>` ausführen
und alle Fehler (✘) beheben.

Ausnahme-Antrag: **$ARGUMENTS**

1. Anforderung im Mindeststandard finden (`methodik/quellen/_text/`, gezielt suchen) und mit Original-Referenz zitieren
   (nur Kurzfassung).
2. Notiz nach `_Templates/exception.md` in `vault/Cockpit/57-Ausnahmen/` mit der reservierten ID.
3. System verknüpfen (`systems`), kompensierende Maßnahmen konkret und prüfbar formulieren.
4. Restrisiko nach `methodik/risk-methodik.md` bewerten. Gibt es ein passendes Register-Risiko
   (`node dashboard/cli.mjs register`), in `risk_ref` eintragen, sonst als Vorschlag „neues Register-Risiko“ ausweisen.
5. `valid_until` höchstens 12 Monate ab heute vorschlagen (kürzer bei hohem/kritischem Restrisiko: 3–6 Monate),
   Ablöseplan als Tasks mit 📅. `status: beantragt` – genehmigt wird durch den Menschen.
