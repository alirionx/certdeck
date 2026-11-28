<template>
  <v-alert
    type="info"
    variant="tonal"
    max-width="760"
    title="Authentication is disabled in local mode"
  >
    certdeck runs with your kubeconfig and without login, so there are no users or single sign-on
    settings. In a cluster, the Helm chart enables authentication automatically (AUTH_MODE=auto).
  </v-alert>
</template>
