#!/usr/bin/env bash
# Starts Paper Desktop if it is not answering and waits until
# `stele-ui-paper status` does, for @jensvansteen/stele-ui-paper's on-demand live check.
# It never signs in, downloads Paper, or handles a credential: Paper must
# already be installed and signed in on this machine.
#
# Exit codes: 0 when Paper answers; 3 when STELE_UI_PAPER_LIVE_FILE is unset,
# when Paper answers that the account's weekly MCP limit is reached (waiting
# cannot help, so it stops at once), or when Paper still does not answer after
# the wait; the status command's own code for any other failure.
set -uo pipefail
cd "$(dirname "$0")/.." || exit 1

if [ -z "${STELE_UI_PAPER_LIVE_FILE:-}" ]; then
  echo "STELE_UI_PAPER_LIVE_FILE is not set: no Paper fixture file to check" >&2
  exit 3
fi

# Runs the status command once; returns its code, and 4 for the MCP limit.
check() {
  local output code
  output=$(node packages/ui-paper/src/cli.ts status 2>&1)
  code=$?
  echo "$output" >&2
  if [ "$code" -eq 3 ] && grep -qi "mcp limit reached" <<<"$output"; then
    return 4
  fi
  return "$code"
}

outcome() {
  case "$1" in
    0) exit 0 ;;
    3) ;;
    4)
      echo "Paper's MCP limit is reached; not waiting" >&2
      exit 3
      ;;
    *) exit "$1" ;;
  esac
}

check
outcome $?

if [ "$(uname)" = "Darwin" ]; then
  open -g -a Paper || true
fi
attempts="${STELE_UI_PAPER_WAIT_ATTEMPTS:-30}"
for attempt in $(seq 1 "$attempts"); do
  sleep 3
  check
  outcome $?
  echo "Paper is not answering yet (attempt $attempt of $attempts)" >&2
done
exit 3
