#!/usr/bin/env bash
set -euo pipefail

bundle=$1
data=$2
check=$3
cd "$HOME/svitlo-zp-bot" || { echo SVITLO_IMPORT_DIRECTORY; exit 11; }
container_file="/tmp/svitlo-kyiv-import-$$.json"
cleanup() {
  docker compose exec -T bot rm -f "$container_file" >/dev/null 2>&1 || true
}
trap cleanup EXIT

docker compose exec -T bot sh -c 'cat > "$1"' sh "$container_file" < "$data" || {
  echo SVITLO_IMPORT_CONTAINER
  exit 12
}
docker compose exec -T bot node --input-type=module - --import-groups "$container_file" --stats < "$bundle" || {
  echo SVITLO_IMPORT_DATABASE_OR_SCRIPT
  exit 14
}
if ! docker compose exec -T bot node --input-type=module - < "$check"; then
  echo '::warning::Inline chart check failed; the address import completed.'
fi
