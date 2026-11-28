#!/usr/bin/env bash
# Starts the backend (watch) and the Vite dev server (proxies /api to the backend) in local mode.

# shellcheck source=scripts/lib.sh
source "$(dirname "$0")/lib.sh"

if [[ -z "${KUBECONFIG:-}" ]]; then
  if [[ -f "${KIND_KUBECONFIG}" ]]; then
    export KUBECONFIG="${KIND_KUBECONFIG}"
  else
    printf '\033[1;33mWarning:\033[0m no kind cluster found; run "pnpm kind:up". The backend uses ~/.kube/config.\n'
  fi
fi

# Optional local settings (see .env.example).
if [[ -f "${ROOT_DIR}/.env.local" ]]; then
  set -a
  # shellcheck disable=SC1091
  source "${ROOT_DIR}/.env.local"
  set +a
fi

export LOG_PRETTY="${LOG_PRETTY:-true}"
export LOG_LEVEL="${LOG_LEVEL:-debug}"
export API_DOCS_ENABLED="${API_DOCS_ENABLED:-true}"

cd "${ROOT_DIR}"
exec pnpm --parallel --filter @certdeck/backend --filter @certdeck/frontend dev
