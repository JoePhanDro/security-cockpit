#!/usr/bin/env bash
# Windows-Benachrichtigung für überfällige/heutige Fristen (für cron in der WSL).
set -uo pipefail
cd "$(dirname "$0")/.."
MSG="$(node dashboard/cli.mjs deadlines --summary 2>/dev/null)" || exit 0
[[ -z "$MSG" ]] && exit 0
command -v powershell.exe >/dev/null 2>&1 || { echo "$MSG"; exit 0; }
# Balloon-Tip über System.Windows.Forms – keine Zusatzmodule nötig
MSG_ESC="${MSG//\'/\'\'}"
powershell.exe -NoProfile -NonInteractive -Command "
Add-Type -AssemblyName System.Windows.Forms
\$n = New-Object System.Windows.Forms.NotifyIcon
\$n.Icon = [System.Drawing.SystemIcons]::Information
\$n.BalloonTipTitle = 'Security Cockpit'
\$n.BalloonTipText = '$MSG_ESC'
\$n.Visible = \$true
\$n.ShowBalloonTip(10000)
Start-Sleep -Seconds 11
\$n.Dispose()" >/dev/null 2>&1 &
