<script setup lang="ts">
import { computed, ref } from 'vue';
import { useRouter } from 'vue-router';
import { CertificateRequestDetailSchema } from '@certdeck/shared';
import { apiVoid } from '../api/client.js';
import ApprovalDialog from '../components/ApprovalDialog.vue';
import ConfirmDeleteDialog from '../components/ConfirmDeleteDialog.vue';
import ChainCard from '../components/detail/ChainCard.vue';
import ConditionsCard from '../components/detail/ConditionsCard.vue';
import DetailPage from '../components/detail/DetailPage.vue';
import InfoRows from '../components/detail/InfoRows.vue';
import MetadataCard from '../components/detail/MetadataCard.vue';
import RelatedCard from '../components/detail/RelatedCard.vue';
import StatusChip from '../components/StatusChip.vue';
import { useResourceDetail } from '../composables/resource-detail.js';

/** FR-CR-2 detail: decoded CSR and the issued certificate. */
const props = defineProps<{ ns: string; name: string }>();
const { data, error, loading, refresh } = useResourceDetail(
  () => `certificaterequests/${props.ns}/${props.name}`,
  CertificateRequestDetailSchema,
);
const s = computed(() => data.value?.summary);
const router = useRouter();
const deleting = ref(false);
const deciding = ref<'approve' | 'deny' | null>(null);
const decisionOpen = computed({
  get: () => deciding.value !== null,
  set: (v: boolean) => {
    if (!v) deciding.value = null;
  },
});
const remove = () => apiVoid('DELETE', `certificaterequests/${props.ns}/${props.name}`);
const csrRows = computed(() => {
  const c = data.value?.csr;
  if (!c) return [];
  return [
    { label: 'Subject', value: c.subject || '(empty)' },
    { label: 'DNS names', value: c.sans.dns.join(', ') || null },
    ...(c.sans.ip.length ? [{ label: 'IP addresses', value: c.sans.ip.join(', ') }] : []),
    ...(c.sans.uri.length ? [{ label: 'URIs', value: c.sans.uri.join(', ') }] : []),
    ...(c.sans.email.length ? [{ label: 'Emails', value: c.sans.email.join(', ') }] : []),
    {
      label: 'Public key',
      value: [
        c.publicKey.algorithm,
        c.publicKey.curve ?? (c.publicKey.size ? `${c.publicKey.size} bit` : ''),
      ]
        .filter(Boolean)
        .join(' '),
    },
    { label: 'Requested key usages', value: c.keyUsages.join(', ') || null },
    { label: 'Requested extended key usages', value: c.extendedKeyUsages.join(', ') || null },
    { label: 'CA', value: c.isCA ? 'yes' : 'no' },
  ];
});
const requestRows = computed(() => [
  { label: 'Approval', slot: 'approval' },
  { label: 'Issuer', value: s.value ? `${s.value.issuerRef.kind}/${s.value.issuerRef.name}` : '' },
  { label: 'Requestor', value: s.value?.username ?? null },
]);
</script>

<template>
  <DetailPage
    kind="CertificateRequest"
    :name="name"
    :namespace="ns"
    :back="{ to: { name: 'certificaterequests' }, label: 'Certificate Requests' }"
    :object="data?.object"
    :ready="s?.ready"
    :ready-reason="s?.readyReason"
    :ready-message="s?.readyMessage"
    :error="error"
    :loading="loading"
    editable
    @refresh="refresh"
  >
    <template #actions>
      <template v-if="s?.approval === 'Pending'">
        <v-btn
          variant="tonal"
          color="success"
          prepend-icon="mdi-check"
          data-testid="approve"
          @click="deciding = 'approve'"
          >Approve</v-btn
        >
        <v-btn variant="tonal" color="error" prepend-icon="mdi-close" @click="deciding = 'deny'"
          >Deny</v-btn
        >
      </template>
      <v-btn
        variant="tonal"
        color="error"
        prepend-icon="mdi-delete-outline"
        @click="deleting = true"
        >Delete</v-btn
      >
    </template>
    <v-row v-if="data">
      <v-col cols="12" lg="6">
        <v-card border class="mb-4">
          <v-card-title class="text-title-medium">Request</v-card-title>
          <InfoRows :rows="requestRows">
            <template #approval>
              <StatusChip :status="s!.approval" />
              <span v-if="s?.approvalReason" class="ml-2 text-body-small"
                >{{ s.approvalReason }}{{ s.approvalMessage ? `: ${s.approvalMessage}` : '' }}</span
              >
            </template>
          </InfoRows>
        </v-card>
        <v-card border class="mb-4">
          <v-card-title class="text-title-medium">Certificate signing request</v-card-title>
          <InfoRows v-if="data.csr" :rows="csrRows" />
          <v-card-text v-else class="text-medium-emphasis">{{
            data.csrError ?? 'No CSR'
          }}</v-card-text>
        </v-card>
        <ConditionsCard :object="data.object" class="mb-4" />
        <RelatedCard :items="data.related" class="mb-4" />
        <MetadataCard :object="data.object" />
      </v-col>
      <v-col cols="12" lg="6">
        <ChainCard
          v-if="data.certificate"
          title="Issued certificate"
          :chain="{ chain: data.certificate, ca: data.ca ?? [], hasPrivateKey: false }"
        />
        <v-alert v-else type="info" variant="tonal"
          >No certificate has been issued for this request yet.</v-alert
        >
      </v-col>
    </v-row>
    <ApprovalDialog
      v-if="deciding"
      v-model="decisionOpen"
      :ns="ns"
      :name="name"
      :decision="deciding"
      @done="refresh"
    />
    <ConfirmDeleteDialog
      v-model="deleting"
      kind="CertificateRequest"
      :name="name"
      :namespace="ns"
      :action="remove"
      @deleted="router.push({ name: 'certificaterequests' })"
    />
  </DetailPage>
</template>
