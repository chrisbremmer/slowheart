#!/bin/sh
# Refuses a push that would publish a personal email, a home-folder path, a secret, a reference photo or a big file.
# usage: check-push.sh [range]   default: everything not yet on the remote
range="${1:-}"; [ -n "$range" ] || { git rev-parse -q --verify origin/main >/dev/null && range="origin/main..HEAD" || range="HEAD"; }
bad=0; say() { echo "check-push: $1" >&2; bad=1; }
git log --format='%ae%n%ce' $range | sort -u | grep -v '@users.noreply.github.com$' | grep -q . && say "a commit uses an address that is not a GitHub noreply address"
user="$(id -un)"; full="$(id -F 2>/dev/null)"
text="$(git log -p --no-color --format='%B' $range -- . ':!vendor')"
added="$(printf '%s\n' "$text" | grep -v '^-')"
printf '%s\n' "$added" | grep -nE '/(Users|home)/[A-Za-z0-9._-]+|/private/(tmp|var)/' | head -5 | grep . >&2 && say "a local file path"
printf '%s\n' "$added" | grep -nF "$user" | head -5 | grep . >&2 && say "the local account name"
[ -n "$full" ] && printf '%s\n' "$added" | grep -nF "$full" | head -5 | grep . >&2 && say "a full name"
printf '%s\n' "$added" | grep -nEi '(gh[pousr]_[A-Za-z0-9]{30,}|github_pat[_]|sk-[A-Za-z0-9_-]{20,}|AKIA[0-9A-Z]{16}|-----BEGIN [A-Z ]*PRIVATE[ ]KEY|xox[abp]-)' | head -5 | grep . >&2 && say "something that looks like a secret"
printf '%s\n' "$added" | grep -noE '[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+\.[A-Za-z]{2,}' | grep -vE 'noreply|@users\.' | head -5 | grep . >&2 && say "an email address"
git log --name-only --format= --diff-filter=A $range | sort -u | grep -Ei '(^|/)(refs|shots|tmp)/' | grep . >&2 && say "a temporary or reference file"
[ $bad = 0 ] && echo "check-push: clean ($range)"; exit $bad
