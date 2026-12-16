#!/usr/bin/env bash
# KQL ausführen (read-only) über az gegen den Sentinel-/Log-Analytics-Workspace.
# Aufruf: scripts/kql-run.sh <notiz.md|datei.kql|-> [--timespan P7D] [--set name=wert …] [--json]
set -euo pipefail
cd "$(dirname "$0")/.."
exec node dashboard/cli.mjs kql "$@"
