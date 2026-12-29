#!/usr/bin/env bash
# Used by .github/workflows/test-and-release.yml.
#   images.sh build            makes saathi-services:live and saathi-web:live
#   images.sh release <commit> uploads both, tagged with the commit
# An image is named after the content it is made from, and reused while that content stays the same. So a change
# to the pages only gives the server the same services image, and it restarts only the pages.
set -euo pipefail
cd "$(dirname "$0")/../.."
: "${REGISTRY:?}"
REGISTRY=${REGISTRY,,}
src() { git rev-parse "${@/#/HEAD:}" | sha256sum | cut -c1-16; }
SERVICES=src-$(src services db deploy/Dockerfile.services)
WEB=src-$(src web deploy/Dockerfile.web deploy/nginx.conf deploy/api_locations.conf deploy/security_headers.conf)

each() { "$1" services "$SERVICES" "${2:-}"; "$1" web "$WEB" "${2:-}"; }
build() {
  if docker pull -q "$REGISTRY/$1:$2" 2>/dev/null; then echo "$1: not changed, reusing it"
  else docker build -q -f "deploy/Dockerfile.$1" -t "$REGISTRY/$1:$2" .; fi
  docker tag "$REGISTRY/$1:$2" "saathi-$1:live"
}
push() {   # the store sometimes refuses the first upload of a new image ("denied"), so try three times
  local n
  for n in 1 2 3; do docker push -q "$1" && return 0; sleep 5; done
  return 1
}
release() {
  push "$REGISTRY/$1:$2"
  docker tag "$REGISTRY/$1:$2" "$REGISTRY/$1:$3"
  push "$REGISTRY/$1:$3"
}
case "${1:-}" in
  build) each build;;
  release) each release "${2:?commit}";;
  *) echo "images.sh build | release <commit>"; exit 1;;
esac
