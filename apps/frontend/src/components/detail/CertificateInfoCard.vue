<script setup lang="ts">
import { computed } from 'vue';
import type { CertificateInfo } from '@certdeck/shared';
import { formatDateTime } from '../../composables/age.js';
import ExpiryChip from '../ExpiryChip.vue';
import InfoRows from './InfoRows.vue';

/** FR-CERT-2: all parsed X.509 fields of one certificate. */
const props = defineProps<{ cert: CertificateInfo; title?: string; flat?: boolean }>();

const c = computed(() => props.cert);
const rows = computed(() => {
  const k = c.value.publicKey;
  const san = c.value.sans;
  return [
    { label: 'Subject', value: c.value.subject || '(empty)' },
    { label: 'Issuer', value: c.value.issuer },
    { label: 'DNS names', value: san.dns.join(', ') || null },
    ...(san.ip.length ? [{ label: 'IP addresses', value: san.ip.join(', ') }] : []),
    ...(san.uri.length ? [{ label: 'URIs', value: san.uri.join(', ') }] : []),
    ...(san.email.length ? [{ label: 'Emails', value: san.email.join(', ') }] : []),
    { label: 'Not before', value: formatDateTime(c.value.notBefore) },
    { label: 'Not after', slot: 'notAfter' },
    {
      label: 'Public key',
      value: [k.algorithm, k.curve ?? (k.size ? `${k.size} bit` : undefined)]
        .filter(Boolean)
        .join(' '),
    },
    { label: 'Signature', value: c.value.signatureAlgorithm },
    { label: 'Serial number', value: c.value.serialNumber, mono: true },
    { label: 'Key usages', value: c.value.keyUsages.join(', ') || null },
    { label: 'Extended key usages', value: c.value.extendedKeyUsages.join(', ') || null },
    {
      label: 'CA',
      value: c.value.isCA
        ? `yes${c.value.pathLength !== undefined ? ` (path length ${c.value.pathLength})` : ''}${c.value.selfSigned ? ', self-signed' : ''}`
        : 'no',
    },
    { label: 'SHA-256', value: c.value.fingerprints.sha256, mono: true },
    { label: 'SHA-1', value: c.value.fingerprints.sha1, mono: true },
  ];
});
</script>

<template>
  <component :is="flat ? 'div' : 'v-card'" :border="flat ? undefined : true">
    <v-card-title v-if="title" class="text-title-medium">{{ title }}</v-card-title>
    <InfoRows :rows="rows">
      <template #notAfter>
        {{ formatDateTime(c.notAfter) }} <ExpiryChip :not-after="c.notAfter" class="ml-2" />
      </template>
    </InfoRows>
  </component>
</template>
