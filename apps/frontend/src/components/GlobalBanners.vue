<script setup lang="ts">
import { useAuthStore } from '../stores/auth.js';
import { useSystemStore } from '../stores/system.js';

/** FR-UI-4: disabled mode, local mode and bootstrap password hint (FR-BOOT-3). */
const system = useSystemStore();
const auth = useAuthStore();
defineEmits<{ 'change-password': [] }>();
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
    <v-alert
      v-if="auth.me?.bootstrapPasswordHint"
      type="warning"
      variant="tonal"
      density="compact"
      rounded="0"
      icon="mdi-key-alert"
      data-testid="banner-bootstrap"
    >
      You are signed in with the generated bootstrap password. Please change it now.
      <template #append>
        <v-btn size="small" variant="flat" color="warning" @click="$emit('change-password')"
          >Change password</v-btn
        >
      </template>
    </v-alert>
  </div>
</template>
