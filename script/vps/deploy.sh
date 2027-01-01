#!/usr/bin/env bash
set -euo pipefail
umask 077

release=$1
[[ "$release" =~ ^[a-f0-9]{40}$ ]]
root=/opt/alwakeelo
service=$(cat "$root/service.id")
web="web-$service"
repo="$root/github-vps-release.git"
exec 9>"$root/vps-release.lock"
flock -n 9

if [[ ! -d "$repo" ]]; then git init --bare -q "$repo"; fi
git -C "$repo" -c credential.helper= fetch --depth=1 \
  https://github.com/ijlalbintariq/alwakeeloneon.git refs/heads/vps-release
test "$(git -C "$repo" rev-parse FETCH_HEAD)" = "$release"
context=$(mktemp -d "$root/github-release.XXXXXX")
trap 'rm -rf -- "$context"' EXIT
git -C "$repo" archive "$release" \
  client server shared migrations package.json package-lock.json tsconfig.json vite.config.ts \
  script/build-vps-server.ts script/vps | tar -xf - -C "$context"

previous=$(docker inspect --format '{{.Image}}' "$web")
tag="alwakeelo-web:github-$release"
base=alwakeelo-web:github-build-base
docker tag "$previous" "$base"
docker build -f "$context/script/vps/Dockerfile" \
  --build-arg BASE_IMAGE="$base" --build-arg RELEASE_COMMIT="$release" -t "$tag" "$context"
docker tag "$previous" alwakeelo-web:before-github-release
docker tag "$tag" alwakeelo-web:stage

# Coolify pins an exact image in Compose. Persist that pin as well as building the tag.
git -C "$repo" show "$release:script/vps/deploy-pinned.py" > "$root/deploy-pinned.py.tmp"
mv "$root/deploy-pinned.py.tmp" "$root/deploy-pinned.py"
/opt/alwakeelo/venv/bin/python "$root/deploy-pinned.py" "$release"
