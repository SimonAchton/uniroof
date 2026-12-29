#!/bin/bash
# Runs the checks side by side. Usage: bash test/all.sh <output folder> [names…]; cleans up its throwaway folders.
cd "$(dirname "$0")/.."; E="$(node -p "require('electron')")"; command -v timeout >/dev/null || timeout() { perl -e 'alarm shift; exec @ARGV' "$@"; } # macOS has no timeout
unset ELECTRON_RUN_AS_NODE; X="${UNIROOF_TEST_SLOW:-1}" # 3 when the computer is busy with other things
O="$1"; shift; mkdir -p "$O"; T="${*:-logic panes look chat project tools files cards peer history accounts switch dots context motion agents ideas ideasui board earlier pictures blocks boardui signinweb select shape colors computer computers line wake levels shutout lan remote team teamui app appui clip clipui limit no-limit nolimitui spend spendui}"
for n in $T; do case $n in
  look|chat|project|tools|cards|copy|files|accounts|dots|context|motion|agents|select|shape|colors|lan|pictures) rm -f "$O/$n.txt"; timeout $((160 * X)) "$E" test/ui-$n.cjs "$O" >"$O/$n.log" 2>&1 & ;;
  nolimitui) rm -f "$O/$n.txt"; timeout $((100 * X)) "$E" test/ui-nolimit.cjs "$O" >"$O/$n.log" 2>&1 & ;;
  spendui) rm -f "$O/$n.txt"; timeout $((100 * X)) "$E" test/ui-spend.cjs "$O" >"$O/$n.log" 2>&1 & ;;
  clipui) rm -f "$O/$n.txt"; timeout $((180 * X)) "$E" test/ui-clip.cjs "$O" >"$O/$n.log" 2>&1 & ;;
  remote) rm -f "$O/$n.txt"; timeout $((260 * X)) "$E" test/ui-remote.cjs "$O" >"$O/$n.log" 2>&1 & ;;
  boardui) rm -f "$O/$n.txt"; timeout $((110 * X)) "$E" test/ui-board.cjs "$O" >"$O/$n.log" 2>&1 & ;;
  teamui) rm -f "$O/$n.txt"; timeout $((340 * X)) "$E" test/ui-team.cjs "$O" >"$O/$n.log" 2>&1 & ;;
  appui) rm -f "$O/appui.txt"; timeout $((200 * X)) "$E" test/ui-app.cjs "$O" >"$O/appui.log" 2>&1 & ;;
  ideasui) rm -f "$O/$n.txt"; timeout $((100 * X)) "$E" test/ui-ideas.cjs "$O" >"$O/$n.log" 2>&1 & ;;
  switch) timeout $((115 * X)) node test/accounts.cjs >"$O/switch.txt" 2>&1 & ;;
  peer) timeout $((120 * X)) node test/peer.cjs gpt gpt >"$O/peer.txt" 2>&1 & ;;
  *) timeout $((120 * X)) node test/$n.cjs >"$O/$n.txt" 2>&1 & ;;
esac; done; wait; sleep 2
for n in $T; do echo "== $n"; [ -s "$O/$n.txt" ] || echo "NO RESULT"; grep -v '^ok ' "$O/$n.txt" | tail -${TAIL:-14} | cut -c1-260; [ -f "$O/$n.dir" ] && rm -rf "$(cat "$O/$n.dir")" "$O/$n.dir"; done
ls dist 2>/dev/null | grep test-
