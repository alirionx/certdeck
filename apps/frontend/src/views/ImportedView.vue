<script setup lang="ts">
import { ImportedListSchema, type ImportedSummary } from '@certdeck/shared';
import ErrorAlert from '../components/ErrorAlert.vue';
import ExpiryChip from '../components/ExpiryChip.vue';
import ListToolbar from '../components/ListToolbar.vue';
import PageHeader from '../components/PageHeader.vue';
import { formatAge, formatDateTime, useNow } from '../composables/age.js';
import { rowFilter, useResourceList } from '../composables/resource-list.js';

/** FR-IMP-4 list: name, namespace, subject, notAfter, isCA, has key. */
const { filtered, error, loading, search, refresh } = useResourceList<
  ImportedSummary & { ready?: string }
>('imported', ImportedListSchema);
const now = useNow();
const headers = [
  { title: 'Name', key: 'name', minWidth: 160 },
  { title: 'Subject', key: 'subject' },
  { title: 'Not after', key: 'notAfter' },
  { title: 'CA', key: 'isCA' },
  { title: 'Key', key: 'hasKey' },
  { title: 'Age', key: 'creationTimestamp' },
];
</script>

<template>
  <v-container>
    <PageHeader
      title="Imported Certificates"
      subtitle="Certificates and CAs imported into secrets (not managed by cert-manager)"
    >
      <ListToolbar v-model:search="search" no-status :loading="loading" @refresh="refresh">
        <v-btn variant="tonal" prepend-icon="mdi-shield-key-outline" :to="{ name: 'import-ca' }"
          >Import CA</v-btn
        >
        <v-btn
          color="primary"
          variant="flat"
          prepend-icon="mdi-file-import-outline"
          :to="{ name: 'import-certificate' }"
          data-testid="import-certificate"
          >Import certificate</v-btn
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
        no-data-text="Nothing imported yet"
        hover
        density="comfortable"
      >
        <template #[`item.name`]="{ item }">
          <router-link
            :to="{ name: 'imported-detail', params: { ns: item.namespace, name: item.name } }"
            class="font-weight-medium"
            >{{ item.name }}</router-link
          >
          <div class="text-body-small text-medium-emphasis">{{ item.namespace }}</div>
        </template>
        <template #[`item.subject`]="{ item }"
          ><span class="text-body-small">{{ item.subject ?? '–' }}</span></template
        >
        <template #[`item.notAfter`]="{ item }"><ExpiryChip :not-after="item.notAfter" /></template>
        <template #[`item.isCA`]="{ item }">
          <v-chip v-if="item.isCA" size="x-small" variant="tonal" color="secondary">CA</v-chip>
        </template>
        <template #[`item.hasKey`]="{ item }"
          ><v-icon
            :icon="item.hasKey ? 'mdi-key-variant' : 'mdi-minus'"
            size="small"
            :title="item.hasKey ? 'Private key present' : 'No private key'"
        /></template>
        <template #[`item.creationTimestamp`]="{ item }">
          <span :title="formatDateTime(item.creationTimestamp)">{{
            formatAge(item.creationTimestamp, now)
          }}</span>
        </template>
      </v-data-table>
    </v-card>
  </v-container>
</template>
