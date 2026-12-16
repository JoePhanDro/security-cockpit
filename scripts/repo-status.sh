#!/usr/bin/env bash
# Status der Repos aus vault/Cockpit/90-Kontext/repos.md via gh CLI (nur lesend).
# Aufruf: scripts/repo-status.sh [--json]
set -uo pipefail
source "$(dirname "$0")/_config.sh"
LIST="$COCKPIT_DIR/90-Kontext/repos.md"
[[ -f "$LIST" ]] || { echo "Repo-Liste fehlt: $LIST" >&2; exit 1; }
mapfile -t REPOS < <(grep -E '^\s*-\s+[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+' "$LIST" | sed -E 's/^\s*-\s+([^ #]+).*/\1/')

json_for() {
  local r="$1" view prs issues runs
  view=$(gh repo view "$r" --json nameWithOwner,url,pushedAt,isArchived,defaultBranchRef 2>/dev/null) || view='{"error":"nicht erreichbar"}'
  prs=$(gh pr list -R "$r" --state open --limit 100 --json number,title,isDraft,reviewDecision,updatedAt 2>/dev/null) || prs='[]'
  issues=$(gh issue list -R "$r" --state open --limit 500 --json number 2>/dev/null) || issues='[]'
  runs=$(gh run list -R "$r" --limit 1 --json conclusion,status,workflowName,createdAt,headBranch 2>/dev/null) || runs='[]'
  node -e '
    const [r,v,p,i,u]=process.argv.slice(1).map((x,k)=>k?JSON.parse(x):x);
    const run=u[0]||null;
    const days=v.pushedAt?Math.floor((Date.now()-Date.parse(v.pushedAt))/864e5):null;
    let ampel="gruen";
    if (v.error || (run && run.conclusion==="failure")) ampel="rot";
    else if ((days!==null && days>30) || p.some(x=>x.reviewDecision==="REVIEW_REQUIRED" && !x.isDraft)) ampel="gelb";
    console.log(JSON.stringify({repo:r,url:v.url||null,error:v.error||null,archived:!!v.isArchived,
      lastPush:v.pushedAt||null,daysSincePush:days,openPRs:p.length,
      prsAwaitingReview:p.filter(x=>x.reviewDecision==="REVIEW_REQUIRED"&&!x.isDraft).length,
      openIssues:i.length,lastRun:run,ampel}));
  ' "$r" "$view" "$prs" "$issues" "$runs"
}

out=()
for r in "${REPOS[@]}"; do out+=("$(json_for "$r")"); done
if [[ "${1:-}" == "--json" ]]; then
  printf '%s\n' "${out[@]}" | node -e 'const l=require("fs").readFileSync(0,"utf8").trim().split("\n").filter(Boolean).map(JSON.parse);console.log(JSON.stringify(l,null,2))'
else
  echo "| Ampel | Repo | Letzter Push | PRs (Review) | Issues | Letzter CI-Lauf |"
  echo "|---|---|---|---|---|---|"
  printf '%s\n' "${out[@]}" | node -e '
    const e={gruen:"🟢",gelb:"🟡",rot:"🔴"};
    for (const x of require("fs").readFileSync(0,"utf8").trim().split("\n").filter(Boolean).map(JSON.parse)) {
      const run=x.lastRun?`${x.lastRun.workflowName}: ${x.lastRun.conclusion||x.lastRun.status}`:"–";
      console.log(`| ${e[x.ampel]} | ${x.repo}${x.error?" ("+x.error+")":""} | ${x.lastPush?x.lastPush.slice(0,10)+" ("+x.daysSincePush+" T)":"–"} | ${x.openPRs} (${x.prsAwaitingReview}) | ${x.openIssues} | ${run} |`);
    }'
fi
