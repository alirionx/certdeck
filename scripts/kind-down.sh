#!/usr/bin/env bash
# Deletes the local kind cluster created by kind-up.sh.

# shellcheck source=scripts/lib.sh
source "$(dirname "$0")/lib.sh"
require kind

kind delete cluster --name "${KIND_CLUSTER_NAME}"
rm -f "${KIND_KUBECONFIG}"
