#!/usr/bin/env bash
# Runs ON THE SERVER (from cron, every minute, and from `make deploy`).
# If GitHub's main branch has a commit that isn't deployed yet, check it out
# and rebuild the containers. Otherwise do nothing.
#
#   scripts/server-deploy.sh           deploy if main has changed
#   scripts/server-deploy.sh --force   rebuild even if nothing changed
#
# A failed build leaves the previous containers running, and that commit is
# not retried until a newer one arrives (or --force).

# Wrapped in braces so bash reads the whole script before running it:
# `git reset` below can rewrite this very file mid-run.
{
set -euo pipefail

REPO_DIR="$(cd "$(dirname "$0")/.." && pwd)"
LOG="$HOME/blend-in-deploy.log"
cd "$REPO_DIR"

log() { echo "$(date '+%Y-%m-%d %H:%M:%S') $*" | tee -a "$LOG"; }

# One deploy at a time; a cron run that overlaps a deploy just skips.
exec 9>"/tmp/blend-in-deploy.lock"
flock -n 9 || exit 0

FORCE="${1:-}"

git fetch --quiet origin main
target="$(git rev-parse origin/main)"
deployed="$(cat .deployed-commit 2>/dev/null || true)"
failed="$(cat .failed-commit 2>/dev/null || true)"

if [ "$FORCE" != "--force" ]; then
  [ "$target" = "$deployed" ] && exit 0
  [ "$target" = "$failed" ] && exit 0
fi

short="$(git rev-parse --short "$target")"
log "Deploying $short: $(git log -1 --format=%s "$target")"

# The server never edits tracked files, so a hard reset is safe.
# Untracked files (.env with the tunnel token) are left alone.
git reset --hard --quiet "$target"

if docker compose up -d --build --remove-orphans >>"$LOG" 2>&1; then
  echo "$target" > .deployed-commit
  rm -f .failed-commit
  docker image prune -f >/dev/null 2>&1 || true
  log "Deployed $short."
else
  echo "$target" > .failed-commit
  log "FAILED to deploy $short; previous version is still running. See $LOG."
  exit 1
fi

exit 0
}
