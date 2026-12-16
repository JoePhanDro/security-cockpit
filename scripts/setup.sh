#!/usr/bin/env bash
# Einrichtung des Security Cockpits in der WSL.
# Aufruf: ./scripts/setup.sh [--v1]   (--v1 = alte opencode-Konfigurationssyntax "permission"/"bash")
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
chmod +x scripts/*.sh

if [[ ! -f cockpit.config.json ]]; then
  cp cockpit.config.example.json cockpit.config.json
  echo ">> cockpit.config.json angelegt. Bitte 'vaultRoot' und 'obsidianVaultName' eintragen und Setup erneut starten."
  exit 1
fi
source scripts/_config.sh

echo "== Werkzeuge"
for t in node npm python3 opencode gh az aws jq git curl pdftotext pandoc; do
  if command -v "$t" >/dev/null 2>&1; then printf "  ✔ %s\n" "$t"; else printf "  ✘ %s (fehlt)\n" "$t"; fi
done
node -e 'const [maj]=process.versions.node.split(".").map(Number); if(maj<18){console.error("Node >= 18 nötig"); process.exit(1)}'
python3 -c "import openpyxl" 2>/dev/null && echo "  ✔ openpyxl" || echo "  ✘ openpyxl fehlt → pip install --user openpyxl (für Excel-Export und .xlsx-Extraktion)"
command -v pdftotext >/dev/null || python3 -c "import pypdf" 2>/dev/null || echo "  ✘ PDF-Extraktion: sudo apt install poppler-utils  (oder pip install --user pypdf)"

echo "== Vault"
[[ -d "$VAULT_ROOT" ]] || { echo "  Vault nicht gefunden: $VAULT_ROOT"; exit 1; }
ln -sfn "$VAULT_ROOT" vault
echo "  Symlink ./vault -> $VAULT_ROOT"
mkdir -p "$COCKPIT_DIR"
# Seed nur ergänzen, nie überschreiben
cp -rn vault-seed/Cockpit/. "$COCKPIT_DIR/"
echo "  Cockpit-Ordner: $COCKPIT_DIR (fehlende Ordner/Templates ergänzt, nichts überschrieben)"

echo "== opencode-Konfiguration"
V=""; [[ "${1:-}" == "--v1" ]] && V=".v1"
REAL_VAULT="$(readlink -f "$VAULT_ROOT")"
for pair in "opencode${V}.template.json:opencode.json" "opencode${V}.dashboard.template.json:opencode.dashboard.json" "opencode${V}.readonly.template.json:opencode.readonly.json"; do
  TPL="${pair%%:*}"; OUT="${pair##*:}"
  if [[ -f "$OUT" ]]; then
    echo "  $OUT existiert – nicht überschrieben (zum Neuerzeugen löschen)."
  else
    node -e '
      const fs=require("fs"); const [tpl,out,vault]=process.argv.slice(1);
      fs.writeFileSync(out, fs.readFileSync(tpl,"utf8").split("__VAULT__").join(vault));
    ' "$TPL" "$OUT" "$REAL_VAULT"
    echo "  $OUT aus $TPL erzeugt."
  fi
done
[[ -f methodik/excel-mapping.json ]] || echo "  Hinweis: Excel-Mapping fehlt → im Dashboard „Register prüfen“ bzw. /ra-mapping"
# Kompatibilität mit älteren opencode-Versionen (Singular-Ordnernamen)
[[ -e .opencode/agent ]]   || ln -s agents .opencode/agent
[[ -e .opencode/command ]] || ln -s commands .opencode/command

echo "== Obsidian-Plugin"
if [[ -d "$VAULT_ROOT/.obsidian" ]]; then
  mkdir -p "$VAULT_ROOT/.obsidian/plugins/security-cockpit"
  cp obsidian-plugin/security-cockpit/{main.js,manifest.json,styles.css} "$VAULT_ROOT/.obsidian/plugins/security-cockpit/"
  echo "  installiert → in Obsidian: Einstellungen › Community-Plugins › „Security Cockpit“ aktivieren, Token eintragen"
else
  echo "  .obsidian nicht gefunden – Plugin manuell nach <Vault>/.obsidian/plugins/security-cockpit/ kopieren"
fi

echo "== Dashboard"
(cd dashboard && npm install --omit=dev --no-audit --no-fund)

echo
echo "Fertig. Nächste Schritte:"
echo "  1) Vault versionieren (empfohlen):   ./scripts/vault-git-init.sh   (Git-Ordner außerhalb von OneDrive)"
echo "  2) GitHub:                           gh auth login   (Token für Enterprise-SSO autorisieren)"
echo "  3) Quellen ablegen:                  ISO 27005 + Mindeststandard nach methodik/quellen/ (siehe README dort)"
echo "  4) Dashboard starten:                ./scripts/start.sh   (öffnet den Browser mit Zugriffstoken)"
echo "  5) Umgebung prüfen:                 node dashboard/cli.mjs doctor"
echo "  6) Optional Erinnerungen per cron:   crontab -e  →  0 8-17 * * 1-5 $ROOT/scripts/notify-deadlines.sh"
