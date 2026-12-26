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

cd "/data/coolify/services/$service"
healthy() {
  local expected=$1
  local response
  for attempt in $(seq 1 24); do
    if response=$(curl -fsS --max-time 3 http://127.0.0.1:15000/health 2>/dev/null) \
      && python3 -c 'import json,sys; d=json.loads(sys.argv[1]); sys.exit(not (d.get("ok") is True and (not sys.argv[2] or d.get("commit")==sys.argv[2])))' "$response" "$expected"; then
      printf '%s\n' "$response"
      return 0
    fi
    sleep 2
  done
  return 1
}

if docker compose up -d --no-deps --force-recreate --pull never web \
  && healthy "$release"; then
  printf '%s\n' "$release" > "$root/deployed-github-revision.tmp"
  mv "$root/deployed-github-revision.tmp" "$root/deployed-github-revision"
else
  docker tag "$previous" alwakeelo-web:stage
  docker compose up -d --no-deps --force-recreate --pull never web
  healthy ""
  exit 1
fi
