<script setup lang="ts">
import { computed } from 'vue';
import { CertificateDetailSchema } from '@certdeck/shared';
import ChainCard from '../components/detail/ChainCard.vue';
import ConditionsCard from '../components/detail/ConditionsCard.vue';
import DetailPage from '../components/detail/DetailPage.vue';
import InfoRows from '../components/detail/InfoRows.vue';
import MetadataCard from '../components/detail/MetadataCard.vue';
import RelatedCard from '../components/detail/RelatedCard.vue';
import ExpiryChip from '../components/ExpiryChip.vue';
import { formatDateTime } from '../composables/age.js';
import { useResourceDetail } from '../composables/resource-detail.js';

/** FR-CERT-2 detail. */
const props = defineProps<{ ns: string; name: string }>();
const { data, error, loading, refresh } = useResourceDetail(
  () => `certificates/${props.ns}/${props.name}`,
  CertificateDetailSchema,
);
const s = computed(() => data.value?.summary);
const spec = computed(() => (data.value?.object.spec ?? {}) as Record<string, unknown>);
const pk = computed(() => (spec.value.privateKey ?? {}) as Record<string, unknown>);
const rows = computed(() => [
  { label: 'Secret', value: s.value?.secretName },
  { label: 'Issuer', value: s.value ? `${s.value.issuerRef.kind}/${s.value.issuerRef.name}` : '' },
  { label: 'Common name', value: s.value?.commonName ?? null },
  { label: 'DNS names', value: s.value?.dnsNames.join(', ') || null },
  { label: 'Duration', value: (spec.value.duration as string) ?? 'default (90 days)' },
  {
    label: 'Renew before',
    value: (spec.value.renewBefore as string) ?? 'default (1/3 of duration)',
  },
  {
    label: 'Private key',
    value: [
      pk.value.algorithm ?? 'RSA',
      pk.value.size,
      pk.value.encoding,
      pk.value.rotationPolicy && `rotation ${pk.value.rotationPolicy}`,
    ]
      .filter(Boolean)
      .join(' · '),
  },
  { label: 'Usages', value: ((spec.value.usages as string[]) ?? []).join(', ') || 'default' },
  { label: 'Is CA', value: s.value?.isCA ? 'yes' : 'no' },
  { label: 'Not after', slot: 'notAfter' },
  {
    label: 'Renewal time',
    value: s.value?.renewalTime ? formatDateTime(s.value.renewalTime) : null,
  },
  { label: 'Revision', value: s.value?.revision ?? null },
]);
</script>

<template>
  <DetailPage
    kind="Certificate"
    :name="name"
    :namespace="ns"
    :back="{ to: { name: 'certificates' }, label: 'Certificates' }"
    :object="data?.object"
    :ready="s?.ready"
    :ready-reason="s?.readyReason"
    :ready-message="s?.readyMessage"
    :error="error"
    :loading="loading"
    @refresh="refresh"
  >
    <v-row v-if="data">
      <v-col cols="12" lg="6">
        <v-card border class="mb-4">
          <v-card-title class="text-title-medium">Spec</v-card-title>
          <InfoRows :rows="rows">
            <template #notAfter>
              {{ formatDateTime(s?.notAfter) }} <ExpiryChip :not-after="s?.notAfter" class="ml-2" />
            </template>
          </InfoRows>
        </v-card>
        <ConditionsCard :object="data.object" class="mb-4" />
        <RelatedCard :items="data.related" class="mb-4" />
        <MetadataCard :object="data.object" />
      </v-col>
      <v-col cols="12" lg="6">
        <ChainCard v-if="data.secret.certificates" :chain="data.secret.certificates" />
        <v-alert v-else-if="data.secret.error" type="warning" variant="tonal">{{
          data.secret.error
        }}</v-alert>
        <v-alert v-else type="info" variant="tonal"
          >Secret {{ data.secret.secretName }} does not exist yet. cert-manager creates it once the
          certificate is issued.</v-alert
        >
      </v-col>
    </v-row>
  </DetailPage>
</template>
