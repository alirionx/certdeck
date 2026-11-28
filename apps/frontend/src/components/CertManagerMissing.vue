<script setup lang="ts">
import { ref } from 'vue';
import { useSystemStore } from '../stores/system.js';
import CopyBlock from './CopyBlock.vue';
import ErrorAlert from './ErrorAlert.vue';

/** FR-CM-2: install guide with copyable commands and an immediate re-check. */
const system = useSystemStore();
const error = ref<unknown>(null);

const INSTALL = `helm repo add jetstack https://charts.jetstack.io --force-update
helm install cert-manager jetstack/cert-manager \\
  --namespace cert-manager --create-namespace \\
  --set crds.enabled=true`;

async function recheck(): Promise<void> {
  error.value = null;
  try {
    await system.recheck();
  } catch (err) {
    error.value = err;
  }
}
</script>

<template>
  <v-card border max-width="760" data-testid="cert-manager-missing">
    <v-card-item
      prepend-icon="mdi-package-variant-closed-remove"
      title="cert-manager is not installed"
      subtitle="certdeck needs cert-manager in this cluster to manage certificates."
    />
    <v-card-text>
      <p class="mb-3">Install cert-manager with Helm:</p>
      <CopyBlock :text="INSTALL" label="cert-manager install commands" />
      <p class="mt-3">
        See the
        <a href="https://cert-manager.io/docs/installation/" target="_blank" rel="noopener"
          >official installation guide</a
        >
        for other options. certdeck checks every 30 seconds and switches to normal mode
        automatically.
      </p>
      <p
        v-if="system.status?.certManager.missingResources.length"
        class="mt-3 text-medium-emphasis"
      >
        Missing API resources: {{ system.status.certManager.missingResources.join(', ') }}
      </p>
      <ErrorAlert v-if="error" :error="error" class="mt-3" />
    </v-card-text>
    <v-card-actions>
      <v-btn
        color="primary"
        variant="flat"
        prepend-icon="mdi-refresh"
        :loading="system.rechecking"
        data-testid="recheck"
        @click="recheck"
        >Re-check</v-btn
      >
    </v-card-actions>
  </v-card>
</template>
