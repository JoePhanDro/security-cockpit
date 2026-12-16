#!/usr/bin/env bash
# Gemeinsame Hilfsfunktionen: Konfiguration aus cockpit.config.json lesen (per node, kein jq nötig)
COCKPIT_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CONFIG_FILE="${COCKPIT_CONFIG:-$COCKPIT_ROOT/cockpit.config.json}"
cfg() { # cfg <pfad.mit.punkten> [default]
  node -e '
    const fs=require("fs"); let c={};
    try { c=JSON.parse(fs.readFileSync(process.argv[1],"utf8")); } catch(e) {}
    const v=process.argv[2].split(".").reduce((o,k)=>o==null?undefined:o[k],c);
    process.stdout.write(v==null?(process.argv[3]||""):String(v));
  ' "$CONFIG_FILE" "$1" "${2:-}"
}
VAULT_ROOT="${COCKPIT_VAULT:-$(cfg vaultRoot)}"
COCKPIT_DIR="$VAULT_ROOT/$(cfg cockpitFolder Cockpit)"
