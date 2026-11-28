#!/usr/bin/env bash
# Shared helpers of the development scripts.
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
export ROOT_DIR
KIND_CLUSTER_NAME="${KIND_CLUSTER_NAME:-certdeck}"
KIND_KUBECONFIG="${KIND_KUBECONFIG:-${ROOT_DIR}/.kube/kind-${KIND_CLUSTER_NAME}}"
CERT_MANAGER_VERSION="${CERT_MANAGER_VERSION:-v1.21.3}"
export KIND_CLUSTER_NAME KIND_KUBECONFIG CERT_MANAGER_VERSION

log() { printf '\033[1;34m==>\033[0m %s\n' "$*"; }
die() {
  printf '\033[1;31mError:\033[0m %s\n' "$*" >&2
  exit 1
}
require() {
  for cmd in "$@"; do
    command -v "${cmd}" >/dev/null 2>&1 || die "${cmd} is required but not installed"
  done
}
