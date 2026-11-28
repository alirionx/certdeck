<script setup lang="ts">
import { computed, ref } from 'vue';
import { CaDetailSchema } from '@certdeck/shared';
import ChainCard from '../components/detail/ChainCard.vue';
import InfoRows from '../components/detail/InfoRows.vue';
import ErrorAlert from '../components/ErrorAlert.vue';
import ExpiryChip from '../components/ExpiryChip.vue';
import ExportDialog from '../components/ExportDialog.vue';
import StatusChip from '../components/StatusChip.vue';
import { resourceRoute } from '../composables/links.js';
import { useResourceDetail } from '../composables/resource-detail.js';

/** FR-CA-4: the whole CA group: bootstrap issuer, CA certificate, CA issuer, issued certificates. */
const props = defineProps<{ scope: string; name: string }>();
const { data, error, loading, refresh } = useResourceDetail(
  () => `cas/${props.scope}/${props.name}`,
  CaDetailSchema,
);
const cluster = computed(() => props.scope === 'cluster');
const ns = computed(() => (cluster.value ? undefined : props.scope));
const exporting = ref(false);
const s = computed(() => data.value?.summary);
const rows = computed(() => [
  {
    label: 'Scope',
    value: cluster.value ? 'cluster-wide (ClusterIssuer)' : `namespace ${props.scope}`,
  },
  { label: 'Type', value: s.value?.type ?? '' },
  { label: 'Issuer', slot: 'issuer' },
  { label: 'CA certificate', slot: 'certificate' },
  { label: 'Signed by', slot: 'parent' },
]);
const certHeaders = [
  { title: 'Name', key: 'name' },
  { title: 'Ready', key: 'ready' },
  { title: 'Not after', key: 'notAfter' },
];
</script>

<template>
  <v-container>
    <router-link
      :to="{ name: 'cas' }"
      class="text-body-medium d-inline-flex align-center mb-2"
      style="text-decoration: none"
      ><v-icon icon="mdi-arrow-left" size="small" class="mr-1" />CAs</router-link
    >
    <div class="d-flex align-center flex-wrap ga-3 mb-4">
      <div>
        <div class="text-label-medium text-medium-emphasis">CA</div>
        <h1 class="page-title d-flex align-center ga-3">
          {{ name }}
          <StatusChip
            v-if="s?.issuer"
            :status="s.issuer.ready"
            :reason="s.issuer.readyReason"
            :message="s.issuer.readyMessage"
          />
        </h1>
      </div>
      <v-spacer />
      <v-btn
        variant="tonal"
        prepend-icon="mdi-download"
        :disabled="!data?.caSecret?.certificates"
        @click="exporting = true"
        >Export</v-btn
      >
      <v-btn
        variant="text"
        icon="mdi-refresh"
        :loading="loading"
        aria-label="Refresh"
        @click="refresh"
      />
    </div>
    <ErrorAlert v-if="error" :error="error" class="mb-4" />
    <v-row v-if="data">
      <v-col cols="12" lg="6">
        <v-card border class="mb-4">
          <v-card-title class="text-title-medium">Overview</v-card-title>
          <InfoRows :rows="rows">
            <template #issuer>
              <router-link
                v-if="s?.issuer"
                :to="resourceRoute(s.issuer.kind, s.issuer.name, s.issuer.namespace)!"
                >{{ s.issuer.kind }}/{{ s.issuer.name }}</router-link
              >
            </template>
            <template #certificate>
              <template v-if="s?.certificate">
                <router-link
                  :to="resourceRoute('Certificate', s.certificate.name, s.certificate.namespace)!"
                  >{{ s.certificate.namespace }}/{{ s.certificate.name }}</router-link
                >
                <ExpiryChip :not-after="s.certificate.notAfter" class="ml-2" />
              </template>
              <span v-else class="text-medium-emphasis"
                >imported (no cert-manager Certificate)</span
              >
            </template>
            <template #parent>
              <router-link v-if="s?.parent" :to="resourceRoute(s.parent.kind, s.parent.name, ns)!"
                >{{ s.parent.kind }}/{{ s.parent.name }}</router-link
              >
              <span v-else-if="data.bootstrapIssuer"
                >self-signed via {{ data.bootstrapIssuer.kind }}/{{
                  data.bootstrapIssuer.name
                }}</span
              >
              <span v-else>–</span>
            </template>
          </InfoRows>
        </v-card>
        <v-card border>
          <v-card-title class="text-title-medium"
            >Issued certificates ({{ data.issuedCertificates.length }})</v-card-title
          >
          <v-data-table
            :headers="certHeaders"
            :items="data.issuedCertificates"
            density="compact"
            no-data-text="No certificates use this CA yet"
          >
            <template #[`item.name`]="{ item }">
              <router-link :to="resourceRoute('Certificate', item.name, item.namespace)!">{{
                item.name
              }}</router-link>
              <span class="text-body-small text-medium-emphasis ml-2">{{ item.namespace }}</span>
              <v-chip v-if="item.isCA" size="x-small" variant="tonal" color="secondary" class="ml-1"
                >CA</v-chip
              >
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
      <v-col cols="12" lg="6">
        <ChainCard
          v-if="data.caSecret?.certificates"
          title="CA certificate"
          :chain="data.caSecret.certificates"
        />
        <v-alert v-else type="info" variant="tonal"
          >The CA secret does not exist yet; cert-manager is still issuing it.</v-alert
        >
      </v-col>
    </v-row>
    <v-progress-linear v-else-if="!error" indeterminate />
    <ExportDialog
      v-if="s?.issuer"
      v-model="exporting"
      :path="cluster ? `clusterissuers/${name}` : `issuers/${scope}/${name}`"
      :name="name"
      is-ca
      :has-key="data?.caSecret?.certificates?.hasPrivateKey"
    />
  </v-container>
</template>
