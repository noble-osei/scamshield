#!/bin/sh
# Vercel "Ignored Build Step" (vercel.json -> ignoreCommand).
# Exit 0 = skip the build, exit 1 = build. Vercel runs this from the Root Directory (apps/web).
# Skips only when EVERY file changed since the previous deployment is docs/eval/CI/agent config.
# Anything uncertain (no base commit, empty diff, git error) builds: a wasted build beats a stale deploy.

root=$(git rev-parse --show-toplevel 2>/dev/null) || exit 1
cd "$root" || exit 1

base=${VERCEL_GIT_PREVIOUS_SHA:-}
if [ -z "$base" ] || ! git cat-file -e "$base^{commit}" 2>/dev/null; then
  base=HEAD^
fi
git rev-parse --verify --quiet "$base^{commit}" >/dev/null || exit 1

files=$(git diff --name-only "$base" HEAD) || exit 1
[ -n "$files" ] || exit 1

# Newline-separated list, so read line by line (paths may contain spaces).
echo "$files" | while IFS= read -r f; do
  case "$f" in
    docs/*|data/eval/*|.github/*|.claude/*|*.md) ;;
    *) exit 1 ;;
  esac
done
