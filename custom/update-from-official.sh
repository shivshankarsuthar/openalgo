#!/usr/bin/env bash
# Merge the latest official OpenAlgo into the custom branch, keep your own
# changes on top, and push the result to your fork.
#
# Run it on your development machine, from anywhere inside the repository:
#
#     bash custom/update-from-official.sh
#
# Then, on the machine that runs OpenAlgo, run the official updater
# (install/update.sh on Linux, install\update.bat on Windows). It pulls the
# custom branch from your fork, updates the Python packages and upgrades the
# database, exactly as it does for an unmodified install.
#
# When the official code changed the same lines as one of your changes, the
# merge stops and names the files. Edit each one so both changes are kept,
# `git add` it, run `git commit --no-edit`, and run this script again. Git
# remembers each fix (rerere), so the same conflict is not asked twice.
#
# The built frontend (frontend/dist) is never fixed by hand: the merge takes
# the official build, and when your branch changes the frontend source this
# script rebuilds it, so the server serves your changes too.
set -euo pipefail

BRANCH=custom
OFFICIAL=upstream/main

cd "$(git rev-parse --show-toplevel)"

if [ "$(git branch --show-current)" != "$BRANCH" ]; then
  echo "Switch to the $BRANCH branch first: git switch $BRANCH" >&2
  exit 1
fi
if [ -n "$(git status --porcelain --untracked-files=no)" ]; then
  echo "You have uncommitted changes. Commit them, then run this again." >&2
  exit 1
fi

# Repository settings live in .git, which a fresh clone does not have, so they
# are written on every run rather than once by hand.
git config rerere.enabled true
git config merge.official-build.name "take the official frontend build"
git config merge.official-build.driver "cp -f %B %A"
attributes="$(git rev-parse --git-path info/attributes)"
rule="frontend/dist/** merge=official-build"
mkdir -p "$(dirname "$attributes")"
grep -qxF "$rule" "$attributes" 2>/dev/null || echo "$rule" >>"$attributes"

git fetch upstream

if ! git merge --no-edit "$OFFICIAL"; then
  echo >&2
  echo "The official code changed the same lines as your changes in:" >&2
  git diff --name-only --diff-filter=U | sed 's/^/  /' >&2
  echo "Keep both changes in each file, then: git add <file>... && git commit --no-edit" >&2
  echo "Run this script again afterwards to rebuild the frontend and push." >&2
  exit 1
fi

if git diff --quiet "$OFFICIAL" HEAD -- frontend ':(exclude)frontend/dist'; then
  echo "Your branch does not change the frontend, so the official build is used as is."
else
  echo "Your branch changes the frontend. Rebuilding frontend/dist..."
  npm --prefix frontend ci
  npm --prefix frontend run build
  # frontend/dist is in .gitignore for contributors; this branch ships its own build.
  git add -A -f frontend/dist
  if git diff --cached --quiet; then
    echo "The rebuilt frontend matches the one already committed."
  else
    git commit -m "build: rebuild the frontend with the custom changes"
  fi
fi

git push origin "$BRANCH"
echo
echo "Done. On the machine that runs OpenAlgo, run install/update.sh (Linux) or install\\update.bat (Windows)."
