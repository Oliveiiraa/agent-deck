#!/usr/bin/env bash
# Applies the repository's protection rules on GitHub. Run once (and again after changing them):
#   gh auth login            # as the repository owner
#   ./scripts/github/protect.sh
#
# What it sets:
#   • main: no force-push, no deletion, changes only via pull request with code-owner review
#     and green CI. Repository admins (you) can bypass, so you can still push directly.
#   • tags v*: only repository admins can create, move or delete them → only you can release.
#   • Actions: workflows get a read-only token by default and can't approve pull requests.
set -euo pipefail

command -v gh >/dev/null || { echo "Precisa do GitHub CLI (gh): https://cli.github.com"; exit 1; }
REPO="${1:-$(gh repo view --json nameWithOwner -q .nameWithOwner)}"
echo "Repositório: $REPO"

ADMIN_BYPASS='[{"actor_id": 5, "actor_type": "RepositoryRole", "bypass_mode": "always"}]'

MAIN_RULESET=$(cat <<JSON
{
  "name": "main protegida",
  "target": "branch",
  "enforcement": "active",
  "conditions": { "ref_name": { "include": ["~DEFAULT_BRANCH"], "exclude": [] } },
  "bypass_actors": $ADMIN_BYPASS,
  "rules": [
    { "type": "deletion" },
    { "type": "non_fast_forward" },
    { "type": "pull_request", "parameters": {
        "required_approving_review_count": 1,
        "dismiss_stale_reviews_on_push": true,
        "require_code_owner_review": true,
        "require_last_push_approval": true,
        "required_review_thread_resolution": false
    } },
    { "type": "required_status_checks", "parameters": {
        "strict_required_status_checks_policy": false,
        "required_status_checks": [ { "context": "check" }, { "context": "macos" } ]
    } }
  ]
}
JSON
)

TAG_RULESET=$(cat <<JSON
{
  "name": "tags de versão",
  "target": "tag",
  "enforcement": "active",
  "conditions": { "ref_name": { "include": ["refs/tags/v*"], "exclude": [] } },
  "bypass_actors": $ADMIN_BYPASS,
  "rules": [ { "type": "creation" }, { "type": "update" }, { "type": "deletion" } ]
}
JSON
)

upsert() {
  local name="$1" body="$2" id
  id="$(gh api "repos/$REPO/rulesets" --jq ".[] | select(.name == \"$name\") | .id" 2>/dev/null || true)"
  if [ -n "$id" ]; then
    gh api -X PUT "repos/$REPO/rulesets/$id" --input - <<<"$body" >/dev/null
    echo "✓ Regra atualizada: $name"
  else
    gh api -X POST "repos/$REPO/rulesets" --input - <<<"$body" >/dev/null
    echo "✓ Regra criada: $name"
  fi
}

upsert "main protegida" "$MAIN_RULESET"
upsert "tags de versão" "$TAG_RULESET"

gh api -X PUT "repos/$REPO/actions/permissions/workflow" \
  -f default_workflow_permissions=read -F can_approve_pull_request_reviews=false >/dev/null
echo "✓ Actions: token só leitura por padrão, sem aprovar PRs"

echo
echo "Pronto. Confira em https://github.com/$REPO/settings/rules"
