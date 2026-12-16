#!/usr/bin/env bash
# Vault versionieren, Git-Ordner AUSSERHALB von OneDrive (WSL-Dateisystem).
#
# Im Vault bleibt nur eine kleine Datei `.git` mit dem Verweis „gitdir: ~/.cockpit/vault-git“.
# Die Git-Objekte liegen im WSL-Dateisystem – OneDrive-Sync kann sie nicht beschädigen, und Git ist dort schneller.
#
#   ./scripts/vault-git-init.sh          einrichten bzw. bestehendes .git aus dem Vault herausziehen
#   ./scripts/vault-git-init.sh -y       ohne Rückfrage
#   ./scripts/vault-git-init.sh --neu    Verweis zeigt ins Leere (z. B. anderer Rechner): neues Repository anlegen
#
# Ziel änderbar über COCKPIT_VAULT_GITDIR (muss im WSL-Dateisystem liegen, nicht unter /mnt/).
set -euo pipefail
source "$(dirname "$0")/_config.sh"

YES=0; NEU=0
for a in "$@"; do
  case "$a" in
    -y|--yes) YES=1 ;;
    --neu) NEU=1 ;;
    -h|--help) sed -n '2,12p' "$0"; exit 0 ;;
    *) echo "Unbekannte Option: $a" >&2; exit 2 ;;
  esac
done

GITDIR="${COCKPIT_VAULT_GITDIR:-$HOME/.cockpit/vault-git}"
SCOPE="$(cfg cockpitFolder Cockpit)"

[[ -n "$VAULT_ROOT" && -d "$VAULT_ROOT" ]] || { echo "✘ Vault nicht gefunden: '$VAULT_ROOT' (vaultRoot in cockpit.config.json)" >&2; exit 1; }
[[ "$GITDIR" == /mnt/* ]] && { echo "✘ COCKPIT_VAULT_GITDIR darf nicht unter /mnt/ liegen (sonst wieder im Windows-/OneDrive-Bereich)" >&2; exit 1; }
command -v git >/dev/null || { echo "✘ git fehlt (sudo apt install git)" >&2; exit 1; }

confirm() {
  [[ $YES -eq 1 ]] && return 0
  read -r -p "$1 [j/N] " r
  [[ "$r" =~ ^[jJyY]$ ]]
}

ensure_gitignore() {
  local gi="$VAULT_ROOT/.gitignore"
  [[ -f "$gi" ]] && return 0
  cat > "$gi" <<'EOF'
# Obsidian-Arbeitszustand und Papierkorb nicht versionieren
.obsidian/workspace*.json
.obsidian/cache
.trash/
.DS_Store
Thumbs.db
desktop.ini
EOF
  echo "  .gitignore angelegt"
}

start_commit() {
  if ! git -C "$VAULT_ROOT" rev-parse --verify -q HEAD >/dev/null; then
    git -C "$VAULT_ROOT" add -- .gitignore "$SCOPE" 2>/dev/null || true
    git -C "$VAULT_ROOT" -c user.name="Security Cockpit" -c user.email=cockpit@localhost \
      commit -q --allow-empty -m "cockpit: Start der Versionierung" || true
    echo "  Start-Commit angelegt (nur $SCOPE/ und .gitignore – der übrige Vault bleibt unversioniert)"
  fi
}

write_link() {
  printf 'gitdir: %s\n' "$GITDIR" > "$VAULT_ROOT/.git"
  git --git-dir="$GITDIR" config core.worktree "$VAULT_ROOT"
  # Windows-Dateisystem: Rechte-Bits und Groß-/Kleinschreibung nicht als Änderung werten
  git --git-dir="$GITDIR" config core.filemode false
  git --git-dir="$GITDIR" config core.ignorecase true
}

new_repo() {
  mkdir -p "$(dirname "$GITDIR")"
  [[ -e "$GITDIR" && -n "$(ls -A "$GITDIR" 2>/dev/null)" ]] && { echo "✘ $GITDIR existiert bereits und ist nicht leer" >&2; exit 1; }
  rm -f "$VAULT_ROOT/.git"
  git init -q --separate-git-dir "$GITDIR" "$VAULT_ROOT"
  write_link
  ensure_gitignore
  start_commit
}

DOTGIT="$VAULT_ROOT/.git"
echo "Vault:      $VAULT_ROOT"
echo "Git-Ordner: $GITDIR"
echo

if [[ ! -e "$DOTGIT" ]]; then
  echo "Vault ist noch nicht versioniert → neues Repository mit Git-Ordner außerhalb von OneDrive."
  confirm "Anlegen?" || exit 0
  new_repo
  echo "✔ fertig"

elif [[ -f "$DOTGIT" ]]; then
  target="$(sed -n 's/^gitdir:[[:space:]]*//p' "$DOTGIT" | head -1)"
  [[ "$target" != /* ]] && target="$VAULT_ROOT/$target"
  if [[ -d "$target" ]]; then
    if [[ "$target" == /mnt/* ]]; then
      echo "! Git-Ordner liegt weiterhin im Windows-Bereich: $target"
      echo "  Manuell verschieben: cp -a \"$target\" \"$GITDIR\" und .git-Datei anpassen – oder diesen Ordner als COCKPIT_VAULT_GITDIR wählen."
      exit 1
    fi
    echo "✔ Bereits eingerichtet – Git-Ordner liegt außerhalb von OneDrive: $target"
    [[ "$target" != "$GITDIR" ]] && echo "  (abweichend vom Standard $GITDIR – das ist in Ordnung)"
    git --git-dir="$target" config core.worktree "$VAULT_ROOT"
    start_commit
  else
    echo "✘ .git verweist auf $target – dieser Ordner existiert hier nicht."
    echo "  Typisch, wenn der Vault per OneDrive auf einem anderen Rechner eingerichtet wurde."
    if [[ $NEU -eq 1 ]]; then
      confirm "Neues Repository unter $GITDIR anlegen (Historie des anderen Rechners bleibt dort)?" || exit 0
      new_repo
      echo "✔ neues Repository angelegt"
    else
      echo "  → ./scripts/vault-git-init.sh --neu   legt hier ein neues Repository an."
      exit 1
    fi
  fi

elif [[ -d "$DOTGIT" ]]; then
  echo "Vault hat ein .git-Verzeichnis im Vault-Ordner (also in OneDrive)."
  echo "Plan:"
  echo "  1. Prüfen, dass kein Merge/Rebase läuft und das Repository intakt ist"
  echo "  2. .git nach $GITDIR kopieren und die Kopie prüfen"
  echo "  3. Original in .git-alt-<datum> umbenennen (nicht löschen) und Verweis-Datei .git schreiben"
  for f in MERGE_HEAD REBASE_HEAD CHERRY_PICK_HEAD rebase-merge rebase-apply; do
    [[ -e "$DOTGIT/$f" ]] && { echo "✘ Laufende Git-Operation ($f) – erst abschließen" >&2; exit 1; }
  done
  [[ -e "$GITDIR" && -n "$(ls -A "$GITDIR" 2>/dev/null)" ]] && { echo "✘ $GITDIR existiert bereits und ist nicht leer" >&2; exit 1; }
  confirm "Ausführen?" || exit 0
  git -C "$VAULT_ROOT" fsck --connectivity-only --no-progress >/dev/null || { echo "✘ git fsck meldet Fehler im bestehenden Repository – abgebrochen, nichts verändert" >&2; exit 1; }
  mkdir -p "$(dirname "$GITDIR")"
  cp -a "$DOTGIT" "$GITDIR"
  git --git-dir="$GITDIR" fsck --connectivity-only --no-progress >/dev/null || { rm -rf "$GITDIR"; echo "✘ Kopie fehlerhaft – abgebrochen, Original unverändert" >&2; exit 1; }
  old_head="$(git --git-dir="$DOTGIT" rev-parse -q HEAD || true)"
  backup="$VAULT_ROOT/.git-alt-$(date +%Y%m%d-%H%M%S)"
  mv "$DOTGIT" "$backup"
  write_link
  new_head="$(git -C "$VAULT_ROOT" rev-parse -q HEAD || true)"
  if [[ "$old_head" != "$new_head" ]]; then
    rm -f "$DOTGIT"; mv "$backup" "$DOTGIT"
    echo "✘ HEAD nach Umzug abweichend – zurückgerollt, Original wiederhergestellt" >&2; exit 1
  fi
  ensure_gitignore
  echo "✔ Umzug fertig. HEAD ${new_head:0:8} unverändert."
  echo "  Altes Verzeichnis: $backup"
  echo "  → nach einer Kontrolle (git -C \"$VAULT_ROOT\" log -3) löschen; es wird sonst weiter von OneDrive synchronisiert."
fi

echo
echo "Hinweise:"
echo "  • Die Historie liegt jetzt nur auf diesem Rechner (WSL). Für eine Sicherung: git --git-dir=\"$GITDIR\" bundle create <datei> --all"
echo "  • Das Windows-Obsidian-Git-Plugin kann einen Git-Ordner in der WSL nicht nutzen – Versionierung übernimmt das Cockpit."
