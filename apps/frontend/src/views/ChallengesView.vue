<script setup lang="ts">
import { ChallengeListSchema, type ChallengeSummary } from '@certdeck/shared';
import ErrorAlert from '../components/ErrorAlert.vue';
import ListToolbar from '../components/ListToolbar.vue';
import PageHeader from '../components/PageHeader.vue';
import StatusChip from '../components/StatusChip.vue';
import { formatAge, formatDateTime, useNow } from '../composables/age.js';
import { resourceRoute } from '../composables/links.js';
import { rowFilter, useResourceList } from '../composables/resource-list.js';

/** FR-ACME-1: ACME challenges (read-only). */
const { filtered, error, loading, search, refresh } = useResourceList<
  ChallengeSummary & { ready?: string }
>('acme/challenges', ChallengeListSchema);
const now = useNow();
const headers = [
  { title: 'Name', key: 'name', minWidth: 180 },
  { title: 'State', key: 'state' },
  { title: 'DNS name', key: 'dnsName' },
  { title: 'Solver', key: 'solver' },
  { title: 'Presented', key: 'presented' },
  { title: 'Processing', key: 'processing' },
  { title: 'Reason', key: 'reason', sortable: false },
  { title: 'Age', key: 'creationTimestamp' },
];
</script>

<template>
  <v-container>
    <PageHeader title="ACME Challenges" subtitle="HTTP-01 and DNS-01 challenges in progress">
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
        no-data-text="No ACME challenges"
        hover
        density="comfortable"
      >
        <template #[`item.name`]="{ item }">
          <router-link
            :to="resourceRoute('Challenge', item.name, item.namespace)!"
            class="font-weight-medium"
            >{{ item.name }}</router-link
          >
          <div class="text-body-small text-medium-emphasis">{{ item.namespace }}</div>
        </template>
        <template #[`item.state`]="{ item }"
          ><StatusChip :status="item.state ?? 'pending'"
        /></template>
        <template #[`item.presented`]="{ item }">{{ item.presented ? 'yes' : 'no' }}</template>
        <template #[`item.processing`]="{ item }">{{ item.processing ? 'yes' : 'no' }}</template>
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
