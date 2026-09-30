#!/usr/bin/env bash
# Starts Paper Desktop if it is not answering and waits until
# `stele-ui-paper status` does, for @stele/ui-paper's live check. It never
# signs in, downloads Paper, or handles a credential: Paper must already be
# installed and signed in on this machine.
#
# Exit codes: 0 when Paper answers, 3 when it still does not after the wait
# (or STELE_UI_PAPER_LIVE_FILE is unset, so there is nothing to check), and
# the status command's own code for any other failure.
set -uo pipefail
cd "$(dirname "$0")/.." || exit 1

if [ -z "${STELE_UI_PAPER_LIVE_FILE:-}" ]; then
  echo "STELE_UI_PAPER_LIVE_FILE is not set: no Paper fixture file to check" >&2
  exit 3
fi

status() {
  node packages/ui-paper/src/cli.ts status
}

status && exit 0
code=$?
[ "$code" -eq 3 ] || exit "$code"

if [ "$(uname)" = "Darwin" ]; then
  open -g -a Paper || true
fi
attempts="${STELE_UI_PAPER_WAIT_ATTEMPTS:-30}"
for attempt in $(seq 1 "$attempts"); do
  sleep 3
  status && exit 0
  code=$?
  [ "$code" -eq 3 ] || exit "$code"
  echo "Paper is not answering yet (attempt $attempt of $attempts)" >&2
done
exit 3
