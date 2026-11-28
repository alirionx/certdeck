<script setup lang="ts">
import { CaListSchema, type CaSummary } from '@certdeck/shared';
import ErrorAlert from '../components/ErrorAlert.vue';
import ExpiryChip from '../components/ExpiryChip.vue';
import ListToolbar from '../components/ListToolbar.vue';
import PageHeader from '../components/PageHeader.vue';
import StatusChip from '../components/StatusChip.vue';
import { resourceRoute } from '../composables/links.js';
import { rowFilter, useResourceList } from '../composables/resource-list.js';

/** CAs created by the wizard or imported with an issuer (FR-CA-4). */
type Row = CaSummary & { ready?: string; namespace?: string };
const { filtered, error, loading, search, status, refresh } = useResourceList<Row>(
  'cas',
  CaListSchema,
  { namespaced: false },
);
const headers = [
  { title: 'Name', key: 'name', minWidth: 160 },
  { title: 'Scope', key: 'scope' },
  { title: 'Type', key: 'type' },
  { title: 'Issuer', key: 'issuer' },
  { title: 'CA certificate', key: 'certificate' },
  { title: 'Expires', key: 'expires', sortable: false },
  { title: 'Signed by', key: 'parent', sortable: false },
];
</script>

<template>
  <v-container>
    <PageHeader
      title="CAs"
      subtitle="Certificate authorities managed with certdeck: cert-manager holds their keys"
    >
      <ListToolbar
        v-model:search="search"
        v-model:status="status"
        no-status
        :loading="loading"
        @refresh="refresh"
      >
        <v-btn variant="tonal" prepend-icon="mdi-file-import-outline" :to="{ name: 'import-ca' }"
          >Import CA</v-btn
        >
        <v-btn
          color="primary"
          variant="flat"
          prepend-icon="mdi-shield-plus-outline"
          :to="{ name: 'ca-new' }"
          data-testid="new-ca"
          >New CA</v-btn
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
        no-data-text="No CAs yet. Create one with the wizard or import an existing CA."
        hover
        density="comfortable"
      >
        <template #[`item.name`]="{ item }">
          <router-link
            :to="{ name: 'ca', params: { scope: item.scope, name: item.name } }"
            class="font-weight-medium"
            >{{ item.name }}</router-link
          >
        </template>
        <template #[`item.scope`]="{ item }">
          <v-chip size="small" variant="outlined">{{
            item.scope === 'cluster' ? 'cluster-wide' : item.scope
          }}</v-chip>
        </template>
        <template #[`item.type`]="{ item }">{{ item.type }}</template>
        <template #[`item.issuer`]="{ item }">
          <StatusChip
            v-if="item.issuer"
            :status="item.issuer.ready"
            :reason="item.issuer.readyReason"
            :message="item.issuer.readyMessage"
          />
        </template>
        <template #[`item.certificate`]="{ item }">
          <StatusChip
            v-if="item.certificate"
            :status="item.certificate.ready"
            :reason="item.certificate.readyReason"
            :message="item.certificate.readyMessage"
          />
          <span v-else class="text-medium-emphasis">imported</span>
        </template>
        <template #[`item.expires`]="{ item }"
          ><ExpiryChip :not-after="item.certificate?.notAfter"
        /></template>
        <template #[`item.parent`]="{ item }">
          <router-link
            v-if="item.parent"
            :to="
              resourceRoute(
                item.parent.kind,
                item.parent.name,
                item.scope === 'cluster' ? undefined : item.scope,
              )!
            "
            >{{ item.parent.name }}</router-link
          >
          <span v-else-if="item.type === 'root'" class="text-medium-emphasis">self-signed</span>
        </template>
      </v-data-table>
    </v-card>
  </v-container>
</template>
