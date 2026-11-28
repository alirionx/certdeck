<script setup lang="ts">
import { computed } from 'vue';
import type { CertificateChain } from '@certdeck/shared';
import ExpiryChip from '../ExpiryChip.vue';
import CertificateInfoCard from './CertificateInfoCard.vue';

/** FR-CERT-2: every certificate in `tls.crt` and `ca.crt`, each expandable. */
const props = defineProps<{ chain: CertificateChain; title?: string }>();
const entries = computed(() => [
  ...props.chain.chain.map((c, i) => ({
    cert: c,
    where: 'tls.crt',
    role: i === 0 ? (c.isCA ? 'CA certificate' : 'Leaf') : c.selfSigned ? 'Root' : 'Intermediate',
  })),
  ...props.chain.ca.map((c) => ({ cert: c, where: 'ca.crt', role: c.selfSigned ? 'Root' : 'CA' })),
]);
</script>

<template>
  <v-card border>
    <v-card-title class="text-title-medium d-flex align-center">
      {{ title ?? 'Certificate chain' }}
      <v-spacer />
      <v-chip
        size="small"
        variant="tonal"
        :color="chain.hasPrivateKey ? 'info' : undefined"
        prepend-icon="mdi-key-variant"
        >{{ chain.hasPrivateKey ? 'Private key present' : 'No private key' }}</v-chip
      >
    </v-card-title>
    <v-expansion-panels :model-value="[0]" multiple variant="accordion" flat>
      <v-expansion-panel v-for="(e, i) in entries" :key="i" :value="i">
        <v-expansion-panel-title>
          <div class="d-flex align-center flex-wrap ga-2">
            <v-chip size="x-small" variant="outlined">{{ e.where }}</v-chip>
            <v-chip size="x-small" variant="tonal">{{ e.role }}</v-chip>
            <span class="font-weight-medium">{{
              e.cert.commonName ?? (e.cert.sans.dns[0] || e.cert.subject || '(no subject)')
            }}</span>
            <ExpiryChip :not-after="e.cert.notAfter" />
          </div>
        </v-expansion-panel-title>
        <v-expansion-panel-text>
          <CertificateInfoCard :cert="e.cert" flat />
        </v-expansion-panel-text>
      </v-expansion-panel>
    </v-expansion-panels>
    <v-card-text v-if="!entries.length" class="text-medium-emphasis">No certificates.</v-card-text>
  </v-card>
</template>
