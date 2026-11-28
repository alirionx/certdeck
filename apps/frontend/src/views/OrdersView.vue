<script setup lang="ts">
import { OrderListSchema, type OrderSummary } from '@certdeck/shared';
import ErrorAlert from '../components/ErrorAlert.vue';
import ListToolbar from '../components/ListToolbar.vue';
import PageHeader from '../components/PageHeader.vue';
import StatusChip from '../components/StatusChip.vue';
import { formatAge, formatDateTime, useNow } from '../composables/age.js';
import { resourceRoute } from '../composables/links.js';
import { rowFilter, useResourceList } from '../composables/resource-list.js';

/** FR-ACME-1: ACME orders (read-only). */
const { filtered, error, loading, search, refresh } = useResourceList<
  OrderSummary & { ready?: string }
>('acme/orders', OrderListSchema);
const now = useNow();
const headers = [
  { title: 'Name', key: 'name', minWidth: 180 },
  { title: 'State', key: 'state' },
  { title: 'DNS names', key: 'dnsNames', sortable: false },
  { title: 'Issuer', key: 'issuerRef.name' },
  { title: 'Reason', key: 'reason', sortable: false },
  { title: 'Age', key: 'creationTimestamp' },
];
</script>

<template>
  <v-container>
    <PageHeader title="ACME Orders" subtitle="Orders cert-manager placed with ACME servers">
      <ListToolbar v-model:search="search" no-status :loading="loading" @refresh="refresh" />
    </PageHeader>
    <ErrorAlert v-if="error" :error="error" class="mb-4" />
    <v-card border class="table-card">
      <v-data-table
        :headers="headers"
        :items="filtered"
        :search="search"
        :custom-filter="rowFilter"
        :loading="loading && !filtered.length"
        no-data-text="No ACME orders"
        hover
        density="comfortable"
      >
        <template #[`item.name`]="{ item }">
          <router-link
            :to="resourceRoute('Order', item.name, item.namespace)!"
            class="font-weight-medium"
            >{{ item.name }}</router-link
          >
          <div class="text-body-small text-medium-emphasis">{{ item.namespace }}</div>
        </template>
        <template #[`item.state`]="{ item }"
          ><StatusChip :status="item.state ?? 'pending'"
        /></template>
        <template #[`item.dnsNames`]="{ item }">{{ item.dnsNames.join(', ') }}</template>
        <template #[`item.issuerRef.name`]="{ item }">{{ item.issuerRef.name }}</template>
        <template #[`item.reason`]="{ item }"
          ><span class="text-body-small">{{ item.reason ?? '–' }}</span></template
        >
        <template #[`item.creationTimestamp`]="{ item }">
          <span :title="formatDateTime(item.creationTimestamp)">{{
            formatAge(item.creationTimestamp, now)
          }}</span>
        </template>
      </v-data-table>
    </v-card>
  </v-container>
</template>
