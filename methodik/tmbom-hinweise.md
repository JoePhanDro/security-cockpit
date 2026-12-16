# Precogly / TM-BOM – Hinweise für Export und Import

Stand Dezember 2026 (bitte bei Precogly-Updates prüfen):

- Precogly tauscht Threat Models als **CycloneDX 2.0 TM-BOM** (`.cdx.json`) aus. Das ältere
  OWASP-TM-Library-Format wird nicht mehr importiert.
- Precogly validiert gegen einen fest eingefrorenen Stand des CycloneDX-2.0-Entwurfsschemas.
  **Beim Import werden Schemaabweichungen nur als Warnungen gemeldet.** Abgelehnt wird eine Datei nur, wenn sie
  kein JSON-Objekt ist, `specFormat: "CycloneDX"` fehlt oder `specVersion` nicht mit `2.` beginnt.
- Jeder Import erzeugt ein **neues** Modell (kein Merge). Jede `bom-ref` muss eindeutig sein und jede Referenz
  muss auflösbar sein.
- Hauptabschnitte eines Precogly-Exports: Identity, Blueprints, Threats, Controls, Risks, Definitions, Personas.
  Precogly-spezifische Zusatzdaten stehen als `precogly:`-Properties am jeweiligen Objekt.

## Vorgehen im Cockpit

1. Solange **keine Referenzdatei** vorliegt, erzeugt `/threatmodel` den Export „best effort“ und markiert ihn im
   Frontmatter mit `tmbom_status: best-effort`. Precogly sollte ihn mit Warnungen importieren; die Warnungen
   zeigen, welche Felder fehlen.
2. **Sobald ihr in Precogly ein (Test-)Modell habt:** einmal exportieren und als
   `methodik/precogly-referenz.cdx.json` ablegen. Ab dann gilt:
   **Der Agent übernimmt Struktur, Schlüsselnamen und Verschachtelung exakt aus der Referenzdatei.**
3. Die Markdown-Notiz bleibt führend. Änderungen im Modell → Notiz aktualisieren → neu exportieren → in Precogly
   als neue Version importieren (oder dort manuell nachziehen).

## Import (`/tm-import`)

Precogly-Export lesen (mit `jq` die Struktur erkunden, nicht raten), daraus:
- `TM-<system>.md` erzeugen bzw. aktualisieren,
- Risiken mit Score ≥ 10 ohne wirksames Control als **Risiko-Kandidaten** vorschlagen (nicht automatisch anlegen),
- Threats mit MITRE-Technik gegen `70-KQL/` abgleichen → Detection-Lücken auflisten.
