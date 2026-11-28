#!/usr/bin/env bash
# NFR-DX-1: local kind cluster with cert-manager for manual testing.
#
# Usage: pnpm kind:up [--bare]
#   --bare   create only the cluster, without cert-manager (tests disabled mode, FR-CM-2)
#
# The kubeconfig is written to .kube/kind-certdeck, never to ~/.kube/config, so a development
# session cannot accidentally talk to another cluster.

# shellcheck source=scripts/lib.sh
source "$(dirname "$0")/lib.sh"
require kind kubectl helm docker

BARE=false
for arg in "$@"; do
  case "${arg}" in
    --bare) BARE=true ;;
    *) die "Unknown argument: ${arg}" ;;
  esac
done

mkdir -p "$(dirname "${KIND_KUBECONFIG}")"
export KUBECONFIG="${KIND_KUBECONFIG}"

if kind get clusters 2>/dev/null | grep -qx "${KIND_CLUSTER_NAME}"; then
  log "kind cluster '${KIND_CLUSTER_NAME}' already exists"
  kind export kubeconfig --name "${KIND_CLUSTER_NAME}" --kubeconfig "${KIND_KUBECONFIG}" >/dev/null
else
  log "Creating kind cluster '${KIND_CLUSTER_NAME}'"
  kind create cluster --name "${KIND_CLUSTER_NAME}" --kubeconfig "${KIND_KUBECONFIG}" --wait 120s
fi

kubectl create namespace certdeck --dry-run=client -o yaml | kubectl apply -f - >/dev/null

if [[ "${BARE}" == "true" ]]; then
  log "--bare: skipping cert-manager"
else
  log "Installing cert-manager ${CERT_MANAGER_VERSION}"
  helm upgrade --install cert-manager oci://quay.io/jetstack/charts/cert-manager \
    --version "${CERT_MANAGER_VERSION}" \
    --namespace cert-manager --create-namespace \
    --set crds.enabled=true \
    --wait --timeout 5m
fi

if [[ -d "${ROOT_DIR}/deploy/crds" ]]; then
  log "Installing certdeck CRDs"
  kubectl apply -f "${ROOT_DIR}/deploy/crds" >/dev/null
fi

log "Done. Kubeconfig: ${KIND_KUBECONFIG}"
log "Start the app with: pnpm dev"
