#!/bin/sh
# Vercel "Ignored Build Step" (vercel.json -> ignoreCommand).
# Exit 0 = skip the build, exit 1 = build. Vercel runs this from the Root Directory (apps/web).
# Skips only when EVERY file changed since the previous deployment is docs/eval/CI/agent config.
# Anything uncertain (no base commit, empty diff, git error) builds: a wasted build beats a stale deploy.

root=$(git rev-parse --show-toplevel 2>/dev/null) || exit 1
cd "$root" || exit 1

# A supplied previous-deployment SHA that this (shallow) clone can't resolve means we can't know
# what changed since the last deploy, so build. HEAD^ is only the fallback for an absent variable.
base=${VERCEL_GIT_PREVIOUS_SHA:-HEAD^}
git rev-parse --verify --quiet "$base^{commit}" >/dev/null || exit 1

# --no-renames lists a rename as delete + add, so a file moved out of the app into docs/ still builds.
files=$(git diff --name-only --no-renames "$base" HEAD) || exit 1
[ -n "$files" ] || exit 1

# Newline-separated list, so read line by line (paths may contain spaces).
echo "$files" | while IFS= read -r f; do
  case "$f" in
    docs/*|data/eval/*|.github/*|.claude/*|*.md) ;;
    *) exit 1 ;;
  esac
done
