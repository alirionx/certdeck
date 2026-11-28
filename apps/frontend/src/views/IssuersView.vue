<script setup lang="ts">
import { computed, ref } from 'vue';
import { IssuerListSchema, type IssuerSummary } from '@certdeck/shared';
import ErrorAlert from '../components/ErrorAlert.vue';
import YamlCreateDialog from '../components/YamlCreateDialog.vue';
import { issuerYamlTemplate } from '../composables/templates.js';
import { useNamespacesStore } from '../stores/namespaces.js';
import ListToolbar from '../components/ListToolbar.vue';
import PageHeader from '../components/PageHeader.vue';
import StatusChip from '../components/StatusChip.vue';
import { formatAge, formatDateTime, useNow } from '../composables/age.js';
import { resourceRoute } from '../composables/links.js';
import { rowFilter, useResourceList } from '../composables/resource-list.js';

/** FR-ISS-1 list of Issuers or ClusterIssuers. */
const props = defineProps<{ cluster?: boolean }>();
const { filtered, error, loading, search, status, refresh } = useResourceList<IssuerSummary>(
  props.cluster ? 'clusterissuers' : 'issuers',
  IssuerListSchema,
  { namespaced: !props.cluster },
);
const now = useNow();
const yamlOpen = ref(false);
const namespaces = useNamespacesStore();
const kind = computed(() => (props.cluster ? 'ClusterIssuer' : 'Issuer'));

const headers = computed(() => [
  { title: 'Name', key: 'name', minWidth: 180 },
  { title: 'Type', key: 'type' },
  { title: 'Ready', key: 'ready' },
  { title: 'Status message', key: 'readyMessage', sortable: false },
  {
    title: 'Age',
    key: 'creationTimestamp',
    sortRaw: (a: IssuerSummary, b: IssuerSummary) =>
      (b.creationTimestamp ?? '').localeCompare(a.creationTimestamp ?? ''),
  },
]);
</script>

<template>
  <v-container>
    <PageHeader
      :title="cluster ? 'Cluster Issuers' : 'Issuers'"
      :subtitle="
        cluster
          ? `${filtered.length} cluster-wide issuers`
          : `${filtered.length} namespaced issuers`
      "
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
          :to="{ name: cluster ? 'clusterissuer-new' : 'issuer-new' }"
          data-testid="new-issuer"
          >{{ cluster ? 'New cluster issuer' : 'New issuer' }}</v-btn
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
        :no-data-text="`No ${cluster ? 'cluster issuers' : 'issuers'} found`"
        hover
        density="comfortable"
      >
        <template #[`item.name`]="{ item }">
          <router-link
            :to="resourceRoute(kind, item.name, item.namespace)!"
            class="font-weight-medium"
            >{{ item.name }}</router-link
          >
          <v-chip v-if="item.caGroup" size="x-small" variant="tonal" color="secondary" class="ml-2"
            >certdeck CA</v-chip
          >
          <div v-if="item.namespace" class="text-body-small text-medium-emphasis">
            {{ item.namespace }}
          </div>
        </template>
        <template #[`item.type`]="{ item }">
          <v-chip size="small" variant="outlined">{{ item.type }}</v-chip>
        </template>
        <template #[`item.ready`]="{ item }">
          <StatusChip
            :status="item.ready"
            :reason="item.readyReason"
            :message="item.readyMessage"
          />
        </template>
        <template #[`item.readyMessage`]="{ item }">
          <span class="text-body-small message">{{ item.readyMessage ?? '–' }}</span>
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
      :template="issuerYamlTemplate(!!cluster, namespaces.selected[0] ?? 'default')"
      :title="`New ${kind} from YAML`"
      @created="refresh"
    />
    <YamlCreateDialog
      v-model="yamlOpen"
      :template="issuerYamlTemplate(!!cluster, namespaces.selected[0] ?? 'default')"
      :title="`New ${kind} from YAML`"
      @created="refresh"
    />
  </v-container>
</template>

<style scoped>
.message {
  display: inline-block;
  max-width: 32rem;
  word-break: break-word;
}
</style>
