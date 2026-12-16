---
description: Firewall-Change strukturiert prüfen und ticketfertigen Text erzeugen
agent: architect-reviewer
---
**Gerüst per Code (Pflicht):** Existiert die Notiz noch nicht, lege sie an mit
`node dashboard/cli.mjs new change --title "<Titel>"`
(optional `--set feld=wert`, z. B. `--set 'systems=["[[mes]]"]'`). Die Ausgabe nennt den Pfad – fülle dann nur den Inhalt
aus, ändere Dateiname, `id` und Frontmatter-Struktur nicht. Zum Schluss `node dashboard/cli.mjs lint <pfad>` ausführen
und alle Fehler (✘) beheben.

Firewall-Anforderung: **$ARGUMENTS**

1. In strukturierte Regeln zerlegen: Quelle | Ziel | Port/Protokoll | Richtung | Begründung | Laufzeit | Owner.
2. Prüfen gegen Standards in `vault/Cockpit/90-Kontext/` (falls vorhanden) und Best Practices (keine Any-Regeln,
   kleinste Netze, verschlüsselte Protokolle, Ablaufdatum, dokumentierter Business-Owner).
3. Lücken als Rückfragen auflisten.
4. Ablage `vault/Cockpit/50-Changes/fw-<kurzname>-<datum>.md` nach `_Templates/change.md` mit
   ticketfertigem Abschnitt „Text für ServiceNow“.
