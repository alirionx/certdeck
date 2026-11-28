<script setup lang="ts">
import { CertificateRequestListSchema, type CertificateRequestSummary } from '@certdeck/shared';
import { ref } from 'vue';
import ErrorAlert from '../components/ErrorAlert.vue';
import YamlCreateDialog from '../components/YamlCreateDialog.vue';
import { certificateRequestTemplate } from '../composables/templates.js';
import { useNamespacesStore } from '../stores/namespaces.js';
import ListToolbar from '../components/ListToolbar.vue';
import PageHeader from '../components/PageHeader.vue';
import StatusChip from '../components/StatusChip.vue';
import { formatAge, formatDateTime, useNow } from '../composables/age.js';
import { resourceRoute } from '../composables/links.js';
import { rowFilter, useResourceList } from '../composables/resource-list.js';

/** FR-CR-1 list. */
const { filtered, error, loading, search, status, refresh } =
  useResourceList<CertificateRequestSummary>('certificaterequests', CertificateRequestListSchema);
const now = useNow();
const yamlOpen = ref(false);
const namespaces = useNamespacesStore();

const headers = [
  { title: 'Name', key: 'name', minWidth: 180 },
  { title: 'Approval', key: 'approval' },
  { title: 'Ready', key: 'ready' },
  { title: 'Issuer', key: 'issuerRef.name' },
  { title: 'Requestor', key: 'username' },
  {
    title: 'Age',
    key: 'creationTimestamp',
    sortRaw: (a: CertificateRequestSummary, b: CertificateRequestSummary) =>
      (b.creationTimestamp ?? '').localeCompare(a.creationTimestamp ?? ''),
  },
];
</script>

<template>
  <v-container>
    <PageHeader title="Certificate Requests" :subtitle="`${filtered.length} requests`">
      <ListToolbar
        v-model:search="search"
        v-model:status="status"
        :loading="loading"
        @refresh="refresh"
      >
        <v-btn variant="tonal" prepend-icon="mdi-code-braces" @click="yamlOpen = true"
          >From YAML</v-btn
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
        :sort-by="[{ key: 'creationTimestamp', order: 'asc' }]"
        no-data-text="No certificate requests found"
        hover
        density="comfortable"
      >
        <template #[`item.name`]="{ item }">
          <router-link
            :to="resourceRoute('CertificateRequest', item.name, item.namespace)!"
            class="font-weight-medium"
            >{{ item.name }}</router-link
          >
          <div class="text-body-small text-medium-emphasis">{{ item.namespace }}</div>
        </template>
        <template #[`item.approval`]="{ item }">
          <StatusChip
            :status="item.approval"
            :reason="item.approvalReason"
            :message="item.approvalMessage"
          />
        </template>
        <template #[`item.ready`]="{ item }">
          <StatusChip
            :status="item.ready"
            :reason="item.readyReason"
            :message="item.readyMessage"
          />
        </template>
        <template #[`item.issuerRef.name`]="{ item }">
          {{ item.issuerRef.name }}
          <div class="text-body-small text-medium-emphasis">{{ item.issuerRef.kind }}</div>
        </template>
        <template #[`item.username`]="{ item }">
          <span class="text-body-small requestor" :title="item.username">{{
            item.username ?? '–'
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
      :template="certificateRequestTemplate(namespaces.selected[0] ?? 'default')"
      title="New certificate request from YAML"
      @created="refresh"
    />
    <YamlCreateDialog
      v-model="yamlOpen"
      :template="certificateRequestTemplate(namespaces.selected[0] ?? 'default')"
      title="New certificate request from YAML"
      @created="refresh"
    />
  </v-container>
</template>

<style scoped>
.requestor {
  word-break: break-all;
}
</style>
