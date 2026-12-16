# Risk Assessment (RA) – Ablauf und Ausgabeformat

Ein RA bewertet ein abgegrenztes Objekt (System, Projekt, Dienstleister, Change) nach **ISO/IEC 27005:2022**
und gleicht es mit dem **Mindeststandard** ab. Ergebnis: begründete, belegte Risiken für das Excel-Risikoregister.

## Ordner

```
Cockpit/62-Assessments/RA-YYYY-NNN-<name>/
  assessment.md      Scope, Kontext, Stand (Template) – vom Nutzer ergänzt
  input/             Eingangsdokumente (Konzepte, Diagramme, Fragebögen, Verträge, Scans …)
  _extract/          automatisch erzeugte Textfassungen mit Fundstellen ([Seite n], [Blatt x], [Folie n])
    _feststellungen.md   vom Cockpit verdichtet: je Ausschnitt Kontext/Assets/Bedrohungen/Maßnahmen/Lücken/Belege
  risks.json         strukturierte Risiken (Agent) – Freigabe/Export-Vermerke (Dashboard/Export-Skript)
  report.md          Assessment-Bericht (Agent)
```

Quellen für alle RAs: `methodik/quellen/` (ISO/IEC 27005, Mindeststandard) → Texte in `methodik/quellen/_text/`.

## Vorgehen des Agents

1. **Kontext (ISO 27005 Kap. 6/7)**: `assessment.md` lesen → Scope, Schutzbedarf, Annahmen, Out-of-Scope.
   Fehlt Wesentliches: als „offen:“ dokumentieren, nicht erfinden.
2. **Eingänge sichten**: `_extract/_feststellungen.md` (Map-Schritt des Cockpits); Volltext nur gezielt per
   `node dashboard/cli.mjs ra-chunk <RA> <ausschnitt-id>` oder `rg`, nie komplett. Für jede Feststellung Fundstelle notieren
   (`input/datei.pdf`, `Seite 4`).
3. **Mindeststandard abgleichen**: Anforderungen, die für den Scope relevant sind, mit Status
   `erfüllt | teilweise | nicht erfüllt | nicht bewertbar` + Beleg. Lücken sind Schwachstellen-Kandidaten.
   Mindeststandard **gezielt durchsuchen** (grep nach Kapitelnummern/Stichworten), nicht komplett laden.
4. **Risiken identifizieren**: assetbasiert (Asset + Bedrohung + Schwachstelle) für technische Befunde,
   ereignisbasiert (Risikoquelle + Ereignis + Konsequenz) für übergreifende Themen. ISO-27005-Text nur für
   Methodik/Begriffe/Beispielkataloge heranziehen (Fundstelle angeben).
   Zusammenfassen statt aufblähen: typischerweise 5–20 Risiken je RA.
5. **Analysieren & bewerten** nach `methodik/risk-methodik.md` (Skalen, Akzeptanzkriterien), jeweils mit Begründung.
6. **Behandlung vorschlagen**: modify/retain/avoid/share, Maßnahmen mit Annex-A-Bezug und Mindeststandard-Referenz,
   Restrisiko bewerten. Owner nur eintragen, wenn aus den Unterlagen ersichtlich – sonst `offen`.
7. **Ausgabe** `risks.json` (Schema unten, valides JSON, mit `jq empty` prüfen) und `report.md`.
   `approved` immer `false` – Freigabe erfolgt durch den Menschen im Dashboard.

## Schema `risks.json`

```json
{
  "assessment_id": "RA-2026-001",
  "title": "Kundenportal Relaunch",
  "generated": "2026-12-15",
  "scope": "…",
  "minimum_standard_coverage": [
    {"ref": "MS-4.2", "requirement": "MFA für administrative Zugänge", "status": "nicht erfüllt",
     "evidence": "input/konzept.pdf, Seite 7"}
  ],
  "risks": [
    {
      "key": "R01",
      "title": "Übernahme Admin-Konten ohne MFA",
      "approach": "asset-based",
      "asset": "Admin-Portal",
      "threat": "Credential Stuffing / Phishing",
      "vulnerability": "kein MFA für Admin-Rolle",
      "risk_source": null,
      "event": null,
      "scenario": "Ein externer Angreifer nutzt fehlendes MFA am Admin-Portal aus, was zur Kompromittierung … führt.",
      "cia": ["C", "I"],
      "existing_controls": ["Passwort-Policy"],
      "likelihood": 4, "likelihood_rationale": "…",
      "consequence": 4, "consequence_rationale": "…",
      "score": 16, "level": "hoch",
      "treatment": "modify",
      "measures": [{"text": "MFA (phishing-resistent) für Admin-Rolle erzwingen", "annex_a": "A.8.5", "ms_ref": "MS-4.2", "owner": "offen", "due": null}],
      "annex_a": ["A.5.17", "A.8.5"],
      "minimum_standard": ["MS-4.2"],
      "residual_likelihood": 2, "residual_consequence": 4, "residual_score": 8, "residual_level": "mittel",
      "owner": "offen",
      "sources": [{"file": "input/konzept.pdf", "location": "Seite 7"}],
      "confidence": "hoch",
      "open_questions": ["Gilt MFA auch für Break-Glass-Konten?"],
      "approved": false,
      "export": null
    }
  ]
}
```

Regeln: `key` eindeutig im RA (`R01`, `R02` …); Werte 1–5 als Zahl; `score = likelihood × consequence`;
`level` gemäß Methodik; `sources` nie leer; `confidence` = hoch/mittel/niedrig (Belegqualität).
Bestehende `approved`- und `export`-Werte bei einer Überarbeitung **nicht verändern**.
