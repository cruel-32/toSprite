#!/usr/bin/env bash
set -euo pipefail

# Build an immutable release without stashing/resetting the server checkout.
repo=$(cd "${1:?Repository directory required}" && pwd)
revision=$(git -C "$repo" rev-parse --verify "${2:?Commit required}^{commit}")
release_root="${DEPLOY_RELEASE_ROOT:-$(dirname "$repo")/tosprite-releases}"
project="${COMPOSE_PROJECT_NAME:-$(basename "$repo" | tr '[:upper:]' '[:lower:]')}"
[[ "$project" =~ ^[a-z0-9][a-z0-9_-]*$ ]] || { echo 'Invalid Compose project name' >&2; exit 1; }
[[ -f "$repo/.env" ]] || { echo 'Create the server .env (including MCP_API_KEY) before deployment.' >&2; exit 1; }

mkdir -p "$release_root"
release=$(mktemp -d "$release_root/${revision:0:12}.XXXXXX")
git -C "$repo" archive "$revision" | tar -x -C "$release"
echo "Deploying $revision from $release (Compose project: $project)"

compose=(docker compose --project-name "$project" --env-file "$repo/.env" --project-directory "$release" -f "$release/docker-compose.yml")
"${compose[@]}" config --quiet
# Build before changing running containers; a build failure leaves them running.
"${compose[@]}" build
"${compose[@]}" up --detach --no-build --wait --wait-timeout 120
ln -sfn "$release" "$release_root/current"
echo "Deployment healthy. Server checkout and its local changes were preserved."
