#!/usr/bin/env bash
set -euo pipefail

file="$(dirname "$0")/../.github/rulesets/main.json"
repo="${1:-$(gh repo view --json nameWithOwner --jq .nameWithOwner)}"
name="$(jq -r .name "$file")"

id="$(gh api "repos/$repo/rulesets" --jq ".[] | select(.name == \"$name\") | .id")"

if [[ -n "$id" ]]; then
  echo "Atualizando o ruleset '$name' ($id) em $repo"
  gh api --method PUT "repos/$repo/rulesets/$id" --input "$file" > /dev/null
else
  echo "Criando o ruleset '$name' em $repo"
  gh api --method POST "repos/$repo/rulesets" --input "$file" > /dev/null
fi
echo "Pronto: https://github.com/$repo/rules"
