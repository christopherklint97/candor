#!/usr/bin/env bash
# Write .env: a new key, and the one Tailscale login that may open the journal.
#
#   ./scripts/setup.sh [login]    asks for the login when it isn't given
#
# Safe to run again. A key that is there stays, since everything written with it would be lost, and
# the key is never shown.
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077

die() { printf 'setup: %s\n' "$*" >&2; exit 1; }
case "${1:-}" in -*) sed -n '2,7p' "$0"; exit 2 ;; esac

# What a line in a file says after "NAME=".
value() { sed -n "s/^$1=//p" "$2" | tail -n 1; }

from=.env.example
if [ -e .env ]; then from=.env; fi
owner=$(value CANDOR_OWNER "$from")
key=$(value CANDOR_KEY "$from")

if [ -z "$key" ] && [ -e data/candor.db ]; then
	die "there is a journal in data/ but no key in .env. Put its own key back: a new one can't read it."
fi

if [ -n "${1:-}" ]; then
	owner=$1
elif [ -z "$owner" ]; then
	[ -t 0 ] || die "give your Tailscale login: ./scripts/setup.sh you@example.com"
	read -rp "Your Tailscale login (as in the Tailscale app, such as you@example.com): " owner
fi
[[ "$owner" =~ ^[^[:space:]\"\'#]+$ ]] || die "that is not a login"

made=
if [ -z "$key" ]; then
	key=$(head -c 32 /dev/urandom | base64 | tr -d '\n')
	made=yes
fi

# Whole or not at all, so that a full disk can't take the key.
new=$(mktemp .env.XXXXXX)
trap 'rm -f "$new"' EXIT
while IFS= read -r line || [ -n "$line" ]; do
	case "$line" in
	CANDOR_OWNER=*) line="CANDOR_OWNER=$owner"; owner_there=yes ;;
	CANDOR_KEY=*) line="CANDOR_KEY=$key"; key_there=yes ;;
	esac
	printf '%s\n' "$line"
done <"$from" >"$new"
[ -n "${owner_there:-}" ] || printf 'CANDOR_OWNER=%s\n' "$owner" >>"$new"
[ -n "${key_there:-}" ] || printf 'CANDOR_KEY=%s\n' "$key" >>"$new"
mv "$new" .env

echo "The journal is for $owner."
if [ -n "$made" ]; then
	echo "A new key is in .env. Copy it to your password manager now: without it nobody can read the"
	echo "journal or its backups, and nobody can make it again."
else
	echo "The key in .env is the one that was there."
fi
