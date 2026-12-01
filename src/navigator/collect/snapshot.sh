#!/usr/bin/env bash
# Navigator snapshot collector.
#
# Run this ON the host whose state you want. It emits one snapshot JSON
# document on stdout, in the schema src/core/src/snapshot.ts defines, ready
# to ship anywhere (the calendar-authorship shipper is the proven pattern
# for getting host state off a box without opening it up).
#
#   ./snapshot.sh [hostname-override] > snapshot.json
#
# Read-only: it asks systemd questions and changes nothing. Timestamps are
# converted to UTC ISO here, at the producer, so no consumer ever has to
# parse systemd's locale-shaped date text.
set -euo pipefail

host_name="${1:-$(hostname -s)}"
captured_at="$(date -u +%Y-%m-%dT%H:%M:%SZ)"

units=$(systemctl list-units --all --type=service,timer --plain --no-legend --no-pager \
  | awk '{print $1}' | grep -E '\.(service|timer)$' | sort -u)

# One show call for every unit: blocks of Key=Value lines separated by blank
# lines. awk flattens each block into one tab-separated row; the loop below
# converts the three timestamp fields and jq assembles the document.
rows=$(systemctl show --no-pager \
  --property=Id,LoadState,ActiveState,SubState,Result,FragmentPath,ActiveEnterTimestamp,LastTriggerUSec,NextElapseUSecRealtime \
  $units | awk '
    function flush() {
      if (id != "") print id "\t" load "\t" active "\t" substate "\t" result "\t" frag "\t" since "\t" last "\t" nxt
      id=load=active=substate=result=frag=since=last=nxt=""
    }
    /^$/ { flush(); next }
    /^Id=/ { id=substr($0,4) }
    /^LoadState=/ { load=substr($0,11) }
    /^ActiveState=/ { active=substr($0,13) }
    /^SubState=/ { substate=substr($0,10) }
    /^Result=/ { result=substr($0,8) }
    /^FragmentPath=/ { frag=substr($0,14) }
    /^ActiveEnterTimestamp=/ { since=substr($0,22) }
    /^LastTriggerUSec=/ { last=substr($0,17) }
    /^NextElapseUSecRealtime=/ { nxt=substr($0,24) }
    END { flush() }
  ')

to_iso() {
  # systemd prints "Mon 2026-11-30 11:11:05 CST", or nothing at all.
  if [[ -n "$1" && "$1" != "n/a" ]]; then
    date -u -d "$1" +%Y-%m-%dT%H:%M:%SZ 2>/dev/null || echo ""
  fi
}

tmp="$(mktemp)"
trap 'rm -f "$tmp"' EXIT

while IFS=$'\t' read -r id load active sub result frag since last nxt; do
  [[ -z "$id" ]] && continue
  name="${id%.*}"
  kind="service"
  [[ "$id" == *.timer ]] && kind="timer"
  resolved=""
  if [[ -n "$frag" ]]; then
    resolved=$(readlink -f "$frag" 2>/dev/null || echo "")
  fi
  jq -n \
    --arg name "$name" --arg kind "$kind" \
    --arg loadState "$load" --arg activeState "$active" \
    --arg subState "$sub" --arg result "$result" \
    --arg fragmentPath "$frag" \
    --arg resolvedPath "$resolved" \
    --arg activeSinceUtc "$(to_iso "$since")" \
    --arg lastTriggerUtc "$(to_iso "$last")" \
    --arg nextElapseUtc "$(to_iso "$nxt")" \
    '{name:$name, kind:$kind, loadState:$loadState, activeState:$activeState,
      subState:$subState, result:$result,
      fragmentPath:(if $fragmentPath=="" then null else $fragmentPath end),
      resolvedPath:(if $resolvedPath=="" then null else $resolvedPath end),
      activeSinceUtc:(if $activeSinceUtc=="" then null else $activeSinceUtc end),
      lastTriggerUtc:(if $lastTriggerUtc=="" then null else $lastTriggerUtc end),
      nextElapseUtc:(if $nextElapseUtc=="" then null else $nextElapseUtc end)}' \
    >> "$tmp"
done <<< "$rows"

# Timers scheduled on the monotonic clock leave NextElapseUSecRealtime
# empty in show output, but list-timers reports last and next as epoch
# microseconds. Patch the gaps from there at assembly time.
timers_json=$(systemctl list-timers --all --output=json 2>/dev/null || echo '[]')

jq -s --arg host "$host_name" --arg capturedAt "$captured_at" \
  --argjson timers "$timers_json" \
  '{version:1, host:$host, capturedAt:$capturedAt,
    units: map(
      if .kind == "timer" then
        (.name + ".timer") as $uname
        | (first($timers[] | select(.unit == $uname)) // null) as $t
        | if $t == null then .
          else
            .lastTriggerUtc = (if .lastTriggerUtc != null then .lastTriggerUtc
                               elif $t.last then ($t.last / 1000000 | floor | todate)
                               else null end)
            | .nextElapseUtc = (if .nextElapseUtc != null then .nextElapseUtc
                                 elif $t.next then ($t.next / 1000000 | floor | todate)
                                 else null end)
          end
      else . end)}' "$tmp"
