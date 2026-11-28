<script setup lang="ts">
import { useSystemStore } from '../stores/system.js';

/** FR-UI-4: disabled mode and local mode banners (bootstrap hint follows with auth, M4). */
const system = useSystemStore();
</script>

<template>
  <div v-if="system.status" class="banners">
    <v-alert
      v-if="!system.status.certManager.installed"
      type="warning"
      variant="tonal"
      density="compact"
      rounded="0"
      icon="mdi-alert"
      data-testid="banner-disabled-mode"
    >
      <strong>cert-manager is not installed.</strong> certdeck runs in disabled mode: certificate
      management is unavailable until cert-manager is installed.
    </v-alert>
    <v-alert
      v-if="system.status.mode === 'local' && !system.status.authEnabled"
      type="info"
      variant="tonal"
      density="compact"
      rounded="0"
      icon="mdi-laptop"
      data-testid="banner-local-mode"
    >
      Local mode — authentication disabled
    </v-alert>
  </div>
</template>
