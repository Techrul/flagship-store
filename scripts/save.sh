#!/usr/bin/env bash
# Applies one Store change and saves it to main, safely even when several forms run at the same time.
#
#   scripts/save.sh add|remove|staff   apply the form's change (its values come in as environment variables)
#   scripts/save.sh refresh            only refresh the game info in store.json
#
# Each try starts from the latest main, applies the change, rebuilds store.json and pushes. If another run
# saved first, the push is turned away, so it waits a moment and tries again on top of that run's change.
set -euo pipefail

action="${1:?usage: save.sh add|remove|staff|refresh}"
case "$action" in add|remove|staff|refresh) ;; *) echo "::error::Unknown action: $action"; exit 2 ;; esac

git config user.name "github-actions[bot]"
git config user.email "41898282+github-actions[bot]@users.noreply.github.com"

tries=8
for attempt in $(seq 1 "$tries"); do
  git fetch -q origin main
  git reset -q --hard origin/main

  summary="refresh game info"
  if [ "$action" != refresh ]; then
    out="$(mktemp)"
    GITHUB_OUTPUT="$out" node scripts/store.mjs "$action"
    summary="$(sed -n 's/^summary=//p' "$out" | tail -n 1)"
    rm -f "$out"
  fi
  node scripts/store.mjs build

  git add curation.json store.json
  if git diff --cached --quiet; then
    echo "Nothing changed."
    exit 0
  fi
  git commit -q -m "Store: ${summary}"
  if git push -q origin HEAD:main; then
    echo "Saved: ${summary}"
    exit 0
  fi

  wait_for=$(( attempt * 3 + RANDOM % 5 ))
  echo "::warning::Another Store change was saved at the same time. Trying again on top of it in ${wait_for}s (${attempt}/${tries})."
  sleep "$wait_for"
done

echo "::error::Couldn't save after ${tries} tries. Run the form again."
exit 1
