#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-only
# Copyright (c) 2026 Felipe ("gake") / Nexo PokeBot - https://github.com/felipegakkeku/nexo-pokebot
set -euo pipefail

REPO_DIR="${NEXO_DIR:-$HOME/nexo-pokebot}"
WAKE_LOCKED=0
CHILD_PID=""
STOP_REQUESTED=0
LAST_SIG="TERM"
STOP_DEADLINE=0

cleanup() {
    if [ "$WAKE_LOCKED" -eq 1 ] && command -v termux-wake-unlock >/dev/null 2>&1; then
        WAKE_LOCKED=0
        termux-wake-unlock || true
    fi
}

child_alive() {
    [ -n "$CHILD_PID" ] && kill -0 "$CHILD_PID" 2>/dev/null || return 1
    if [ -r "/proc/$CHILD_PID/stat" ]; then
        local stat_line=""
        read -r stat_line < "/proc/$CHILD_PID/stat" 2>/dev/null || return 1
        case "$stat_line" in
            *") Z "*|*") X "*) return 1 ;;
        esac
    fi
    return 0
}

forward_signal() {
    local sig="${1:-TERM}"
    STOP_REQUESTED=1
    LAST_SIG="$sig"
    if [ "$STOP_DEADLINE" -eq 0 ]; then
        STOP_DEADLINE=$((SECONDS + 8))
    fi
    if child_alive; then
        kill "-$LAST_SIG" "$CHILD_PID" 2>/dev/null || true
    fi
}

trap cleanup EXIT
trap 'forward_signal INT' INT
trap 'forward_signal TERM' TERM

if command -v termux-wake-lock >/dev/null 2>&1; then
    if termux-wake-lock; then
        WAKE_LOCKED=1
    fi
fi

node "$REPO_DIR/src/headless/mobile-daemon.mjs" "$@" &
CHILD_PID=$!
if [ "$STOP_REQUESTED" -eq 1 ]; then
    if [ "$STOP_DEADLINE" -eq 0 ]; then
        STOP_DEADLINE=$((SECONDS + 8))
    fi
    if child_alive; then
        kill "-$LAST_SIG" "$CHILD_PID" 2>/dev/null || true
    fi
fi
STATUS=0
while true; do
    if [ "$STOP_REQUESTED" -eq 1 ]; then
        if ! child_alive; then
            wait "$CHILD_PID" && STATUS=$? || STATUS=$?
            break
        fi
        if [ "$STOP_DEADLINE" -gt 0 ] && [ "$SECONDS" -gt "$STOP_DEADLINE" ]; then
            kill -KILL "$CHILD_PID" 2>/dev/null || true
            wait "$CHILD_PID" && STATUS=$? || STATUS=$?
            break
        fi
        sleep 0.2 || sleep 1
        continue
    fi
    wait "$CHILD_PID" && STATUS=$? || STATUS=$?
    if ! child_alive; then
        break
    fi
done
exit "$STATUS"
