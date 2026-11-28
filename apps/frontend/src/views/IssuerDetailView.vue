<script setup lang="ts">
import { computed, ref } from 'vue';
import { useRouter } from 'vue-router';
import { IssuerDetailSchema } from '@certdeck/shared';
import { apiVoid } from '../api/client.js';
import ConfirmDeleteDialog from '../components/ConfirmDeleteDialog.vue';
import ExportDialog from '../components/ExportDialog.vue';
import ChainCard from '../components/detail/ChainCard.vue';
import ConditionsCard from '../components/detail/ConditionsCard.vue';
import DetailPage from '../components/detail/DetailPage.vue';
import InfoRows from '../components/detail/InfoRows.vue';
import MetadataCard from '../components/detail/MetadataCard.vue';
import RelatedCard from '../components/detail/RelatedCard.vue';
import ExpiryChip from '../components/ExpiryChip.vue';
import StatusChip from '../components/StatusChip.vue';
import { resourceRoute } from '../composables/links.js';
import { useResourceDetail } from '../composables/resource-detail.js';
import { useSystemStore } from '../stores/system.js';

/** FR-ISS-2: type-specific detail of an Issuer or ClusterIssuer. */
const props = defineProps<{ ns?: string; name: string }>();
const cluster = computed(() => !props.ns);
const system = useSystemStore();
const { data, error, loading, refresh } = useResourceDetail(
  () => (cluster.value ? `clusterissuers/${props.name}` : `issuers/${props.ns}/${props.name}`),
  IssuerDetailSchema,
);
const s = computed(() => data.value?.summary);
const router = useRouter();
const deleting = ref(false);
const exporting = ref(false);
const hasForm = computed(() => ['SelfSigned', 'CA', 'ACME'].includes(s.value?.type ?? ''));
const editRoute = computed(() =>
  cluster.value
    ? { name: 'clusterissuer-edit', params: { name: props.name } }
    : { name: 'issuer-edit', params: { ns: props.ns, name: props.name } },
);
const remove = () =>
  apiVoid(
    'DELETE',
    cluster.value ? `clusterissuers/${props.name}` : `issuers/${props.ns}/${props.name}`,
  );
const rows = computed(() => {
  const d = data.value;
  if (!d) return [];
  const r: { label: string; value?: string | null; slot?: string }[] = [
    { label: 'Type', value: d.summary.type },
  ];
  if (d.summary.type === 'CA') {
    r.push({ label: 'CA secret', value: d.summary.caSecretName ?? null });
    if (cluster.value) {
      r.push({
        label: 'Secret namespace',
        value: system.status?.clusterResourceNamespace ?? 'cert-manager',
      });
    }
  }
  if (d.acme) {
    r.push(
      { label: 'ACME server', value: d.acme.server ?? null },
      { label: 'Email', value: d.acme.email ?? null },
      { label: 'Account status', value: d.acme.accountStatus ?? null },
      { label: 'Account URI', value: d.acme.accountURI ?? null },
      { label: 'Account key secret', value: d.acme.privateKeySecretName ?? null },
      { label: 'Solvers', value: d.acme.solvers.join(', ') || null },
    );
  }
  return r;
});
const certHeaders = [
  { title: 'Name', key: 'name' },
  { title: 'Ready', key: 'ready' },
  { title: 'Not after', key: 'notAfter' },
];
</script>

<template>
  <DetailPage
    :kind="cluster ? 'ClusterIssuer' : 'Issuer'"
    :name="name"
    :namespace="ns"
    :back="
      cluster
        ? { to: { name: 'clusterissuers' }, label: 'Cluster Issuers' }
        : { to: { name: 'issuers' }, label: 'Issuers' }
    "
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
      <v-btn
        v-if="s?.type === 'CA'"
        variant="tonal"
        prepend-icon="mdi-download"
        :disabled="!data?.caSecret?.certificates"
        @click="exporting = true"
        >Export CA</v-btn
      >
      <v-btn v-if="hasForm" variant="tonal" prepend-icon="mdi-pencil" :to="editRoute">Edit</v-btn>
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
          <v-card-title class="text-title-medium">Spec</v-card-title>
          <InfoRows :rows="rows" />
          <v-card-text
            v-if="cluster && data.summary.type === 'CA'"
            class="text-body-small text-medium-emphasis pt-0"
          >
            ClusterIssuer secrets must live in the cluster resource namespace.
          </v-card-text>
        </v-card>
        <ConditionsCard :object="data.object" class="mb-4" />
        <RelatedCard :items="data.related" class="mb-4" />
        <MetadataCard :object="data.object" />
      </v-col>
      <v-col cols="12" lg="6">
        <template v-if="data.caSecret">
          <ChainCard
            v-if="data.caSecret.certificates"
            title="CA certificate"
            :chain="data.caSecret.certificates"
            class="mb-4"
          />
          <v-alert v-else type="warning" variant="tonal" class="mb-4">{{
            data.caSecret.error ??
            `Secret ${data.caSecret.secretNamespace}/${data.caSecret.secretName} not found`
          }}</v-alert>
        </template>
        <v-card border>
          <v-card-title class="text-title-medium"
            >Issued certificates ({{ data.issuedCertificates.length }})</v-card-title
          >
          <v-data-table
            :headers="certHeaders"
            :items="data.issuedCertificates"
            density="compact"
            :items-per-page="10"
            no-data-text="No certificates use this issuer"
          >
            <template #[`item.name`]="{ item }">
              <router-link :to="resourceRoute('Certificate', item.name, item.namespace)!">{{
                item.name
              }}</router-link>
              <span class="text-body-small text-medium-emphasis ml-2">{{ item.namespace }}</span>
            </template>
            <template #[`item.ready`]="{ item }"
              ><StatusChip :status="item.ready" size="x-small"
            /></template>
            <template #[`item.notAfter`]="{ item }"
              ><ExpiryChip :not-after="item.notAfter"
            /></template>
          </v-data-table>
        </v-card>
      </v-col>
    </v-row>
    <ExportDialog
      v-if="s?.type === 'CA'"
      v-model="exporting"
      :path="cluster ? `clusterissuers/${name}` : `issuers/${ns}/${name}`"
      :name="name"
      :is-ca="data?.caSecret?.certificates?.chain[0]?.isCA ?? true"
      :has-key="data?.caSecret?.certificates?.hasPrivateKey"
    />
    <ConfirmDeleteDialog
      v-model="deleting"
      :kind="cluster ? 'ClusterIssuer' : 'Issuer'"
      :name="name"
      :namespace="ns"
      :require-typing="cluster || s?.type === 'CA'"
      :action="remove"
      @deleted="router.push({ name: cluster ? 'clusterissuers' : 'issuers' })"
    >
      <p v-if="data?.issuedCertificates.length" class="text-body-medium">
        {{ data.issuedCertificates.length }} certificate(s) use this issuer and will no longer be
        renewed.
      </p>
      <p v-if="s?.type === 'CA'" class="text-body-small text-medium-emphasis">
        The CA secret is not deleted.
      </p>
    </ConfirmDeleteDialog>
  </DetailPage>
</template>
