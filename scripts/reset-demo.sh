#!/usr/bin/env bash
set -euo pipefail
repo="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
compose=(-f "$repo/deploy/docker-compose.dev.yml")
env_file="$repo/deploy/.env"
if [[ ${1:-} == --stage07 && $# == 1 ]]; then
  env_file="$repo/deploy/.env.stage07"
  compose+=(-p famwell-stage07 -f "$repo/deploy/docker-compose.stage07.yml")
elif [[ $# -gt 0 ]]; then
  exec "$1" "$repo/scripts/seed_demo.py" --reset-demo
fi

# Keep the Linux container path intact when using Windows Git Bash.
MSYS2_ARG_CONV_EXCL=/workspace/scripts/seed_demo.py exec docker compose --env-file "$env_file" "${compose[@]}" exec -T backend python /workspace/scripts/seed_demo.py --reset-demo
