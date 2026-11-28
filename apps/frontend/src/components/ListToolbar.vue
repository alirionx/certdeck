<script setup lang="ts">
import { STATUS_FILTERS, type StatusFilter } from '../composables/resource-list.js';

/** Search, status filter and manual refresh above every list (FR-GEN-1, FR-GEN-6). */
defineProps<{ loading?: boolean; noStatus?: boolean }>();
const search = defineModel<string>('search', { default: '' });
const status = defineModel<StatusFilter>('status', { default: 'all' });
defineEmits<{ refresh: [] }>();
</script>

<template>
  <div class="d-flex align-center flex-wrap ga-3">
    <v-text-field
      v-model="search"
      prepend-inner-icon="mdi-magnify"
      label="Search"
      hide-details
      clearable
      style="min-width: 14rem; max-width: 20rem"
    />
    <v-select
      v-if="!noStatus"
      v-model="status"
      :items="STATUS_FILTERS"
      label="Status"
      hide-details
      style="max-width: 11rem"
    />
    <v-btn
      variant="text"
      icon="mdi-refresh"
      :loading="loading"
      title="Refresh"
      aria-label="Refresh"
      @click="$emit('refresh')"
    />
    <slot />
  </div>
</template>
