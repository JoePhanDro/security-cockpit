---
description: Neues Risiko nach ISO/IEC 27005 anlegen (aus Stichworten, Finding, Threat oder Incident)
agent: risk-analyst
---
**Gerüst per Code (Pflicht):** Existiert die Notiz noch nicht, lege sie an mit
`node dashboard/cli.mjs new risk --title "<Titel>" --id <reservierte ID>`
(optional `--set feld=wert`, z. B. `--set 'systems=["[[mes]]"]'`). Die Ausgabe nennt den Pfad – fülle dann nur den Inhalt
aus, ändere Dateiname, `id` und Frontmatter-Struktur nicht. Zum Schluss `node dashboard/cli.mjs lint <pfad>` ausführen
und alle Fehler (✘) beheben.

Lege aus folgender Beschreibung ein Risiko an: **$ARGUMENTS**

1. Prüfe `vault/Cockpit/60-Risks/` auf ähnliche Risiken; falls vorhanden, schlage Ergänzung statt Neuanlage vor.
2. Nächste freie ID `R-<Jahr>-NNN` ermitteln.
3. Notiz nach `_Templates/risk.md`: Ansatz (event-/asset-based) mit Begründung, Risikoszenario im Satzmuster,
   Bewertung mit Begründung, Bewertung gegen Akzeptanzkriterien, Behandlungsvorschlag mit Annex-A-Mapping,
   Maßnahmen mit `due`, Restrisiko, `review_date` gemäß Niveau.
4. Fehlende Infos (Owner, Asset-Details) als `offen:` markieren und am Ende als Rückfragen auflisten.
