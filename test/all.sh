#!/bin/bash
# Runs the checks side by side. Usage: bash test/all.sh <output folder> [names…]; cleans up its throwaway folders.
cd "$(dirname "$0")/.."; E="$(node -p "require('electron')")"; command -v timeout >/dev/null || timeout() { perl -e 'alarm shift; exec @ARGV' "$@"; } # macOS has no timeout
unset ELECTRON_RUN_AS_NODE
O="$1"; shift; mkdir -p "$O"; T="${*:-logic panes look chat project tools files cards peer history accounts switch dots context motion agents ideas ideasui board earlier pictures blocks boardui signinweb select shape colors computer computers levels shutout lan remote}"
for n in $T; do case $n in
  look|chat|project|tools|cards|copy|files|accounts|dots|context|motion|agents|select|shape|colors|lan|remote|pictures) rm -f "$O/$n.txt"; timeout 160 "$E" test/ui-$n.cjs "$O" >"$O/$n.log" 2>&1 & ;;
  boardui) rm -f "$O/$n.txt"; timeout 110 "$E" test/ui-board.cjs "$O" >"$O/$n.log" 2>&1 & ;;
  ideasui) rm -f "$O/$n.txt"; timeout 100 "$E" test/ui-ideas.cjs "$O" >"$O/$n.log" 2>&1 & ;;
  switch) timeout 115 node test/accounts.cjs >"$O/switch.txt" 2>&1 & ;;
  peer) timeout 120 node test/peer.cjs gpt gpt >"$O/peer.txt" 2>&1 & ;;
  *) timeout 120 node test/$n.cjs >"$O/$n.txt" 2>&1 & ;;
esac; done; wait; sleep 2
for n in $T; do echo "== $n"; [ -s "$O/$n.txt" ] || echo "NO RESULT"; grep -v '^ok ' "$O/$n.txt" | tail -${TAIL:-14} | cut -c1-260; [ -f "$O/$n.dir" ] && rm -rf "$(cat "$O/$n.dir")" "$O/$n.dir"; done
ls dist 2>/dev/null | grep test-
