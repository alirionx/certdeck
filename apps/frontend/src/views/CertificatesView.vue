<script setup lang="ts">
import { CertificateListSchema, type CertificateSummary } from '@certdeck/shared';
import { ref } from 'vue';
import ErrorAlert from '../components/ErrorAlert.vue';
import YamlCreateDialog from '../components/YamlCreateDialog.vue';
import { certificateTemplate } from '../composables/templates.js';
import { useNamespacesStore } from '../stores/namespaces.js';
import ExpiryChip from '../components/ExpiryChip.vue';
import ListToolbar from '../components/ListToolbar.vue';
import PageHeader from '../components/PageHeader.vue';
import StatusChip from '../components/StatusChip.vue';
import { formatAge, formatDateTime, useNow } from '../composables/age.js';
import { resourceRoute } from '../composables/links.js';
import { rowFilter, useResourceList } from '../composables/resource-list.js';

/** FR-CERT-1 list. */
const list = useResourceList<CertificateSummary>('certificates', CertificateListSchema);
const { filtered, error, loading, search, status, refresh } = list;
const now = useNow();
const yamlOpen = ref(false);
const namespaces = useNamespacesStore();

const headers = [
  { title: 'Name', key: 'name', minWidth: 180 },
  { title: 'Ready', key: 'ready' },
  { title: 'Secret', key: 'secretName' },
  { title: 'Issuer', key: 'issuerRef.name' },
  { title: 'DNS names', key: 'dnsNames', sortable: false },
  { title: 'Not after', key: 'notAfter' },
  { title: 'Renewal', key: 'renewalTime' },
  {
    title: 'Age',
    key: 'creationTimestamp',
    sortRaw: (a: CertificateSummary, b: CertificateSummary) =>
      (b.creationTimestamp ?? '').localeCompare(a.creationTimestamp ?? ''),
  },
];
</script>

<template>
  <v-container>
    <PageHeader
      title="Certificates"
      :subtitle="`${filtered.length} certificates managed by cert-manager`"
    >
      <ListToolbar
        v-model:search="search"
        v-model:status="status"
        :loading="loading"
        @refresh="refresh"
      >
        <v-btn variant="tonal" prepend-icon="mdi-code-braces" @click="yamlOpen = true"
          >From YAML</v-btn
        >
        <v-btn
          color="primary"
          variant="flat"
          prepend-icon="mdi-plus"
          :to="{ name: 'certificate-new' }"
          data-testid="new-certificate"
          >New certificate</v-btn
        >
      </ListToolbar>
    </PageHeader>
    <ErrorAlert v-if="error" :error="error" class="mb-4" />
    <v-card border class="table-card">
      <v-data-table
        :headers="headers"
        :items="filtered"
        :search="search"
        :custom-filter="rowFilter"
        :loading="loading && !filtered.length"
        no-data-text="No certificates found"
        hover
        density="comfortable"
        data-testid="certificates-table"
      >
        <template #[`item.name`]="{ item }">
          <router-link
            :to="resourceRoute('Certificate', item.name, item.namespace)!"
            class="font-weight-medium"
            >{{ item.name }}</router-link
          >
          <v-chip v-if="item.isCA" size="x-small" variant="tonal" color="secondary" class="ml-2"
            >CA</v-chip
          >
          <div class="text-body-small text-medium-emphasis">{{ item.namespace }}</div>
        </template>
        <template #[`item.ready`]="{ item }">
          <StatusChip
            :status="item.ready"
            :reason="item.readyReason"
            :message="item.readyMessage"
          />
          <v-chip v-if="item.issuing" size="x-small" variant="tonal" color="info" class="ml-1"
            >issuing</v-chip
          >
        </template>
        <template #[`item.issuerRef.name`]="{ item }">
          <router-link
            v-if="
              resourceRoute(item.issuerRef.kind, item.issuerRef.name, item.namespace) &&
              item.issuerRef.group === 'cert-manager.io'
            "
            :to="resourceRoute(item.issuerRef.kind, item.issuerRef.name, item.namespace)!"
            >{{ item.issuerRef.name }}</router-link
          >
          <span v-else>{{ item.issuerRef.name }}</span>
          <div class="text-body-small text-medium-emphasis">{{ item.issuerRef.kind }}</div>
        </template>
        <template #[`item.dnsNames`]="{ item }">
          <span class="truncate" :title="item.dnsNames.join('\n')">
            {{ item.dnsNames.slice(0, 2).join(', ') || item.commonName || '–' }}
            <span v-if="item.dnsNames.length > 2" class="text-medium-emphasis">
              +{{ item.dnsNames.length - 2 }}</span
            >
          </span>
        </template>
        <template #[`item.notAfter`]="{ item }"><ExpiryChip :not-after="item.notAfter" /></template>
        <template #[`item.renewalTime`]="{ item }">
          <span class="text-no-wrap">{{
            item.renewalTime ? formatDateTime(item.renewalTime) : '–'
          }}</span>
        </template>
        <template #[`item.creationTimestamp`]="{ item }">
          <span :title="formatDateTime(item.creationTimestamp)">{{
            formatAge(item.creationTimestamp, now)
          }}</span>
        </template>
      </v-data-table>
    </v-card>
    <YamlCreateDialog
      v-model="yamlOpen"
      :template="certificateTemplate(namespaces.selected[0] ?? 'default')"
      title="New certificate from YAML"
      @created="refresh"
    />
    <YamlCreateDialog
      v-model="yamlOpen"
      :template="certificateTemplate(namespaces.selected[0] ?? 'default')"
      title="New certificate from YAML"
      @created="refresh"
    />
  </v-container>
</template>

<style scoped>
.truncate {
  display: inline-block;
  max-width: 16rem;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  vertical-align: middle;
}
</style>
