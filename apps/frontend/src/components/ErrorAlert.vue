<script setup lang="ts">
import { computed, ref } from 'vue';
import { ApiError } from '../api/client.js';

/** Shows an API error with its message; details stay expandable (FR-GEN-7: never swallowed). */
const props = defineProps<{ error: unknown; title?: string }>();
const showDetails = ref(false);

const message = computed(() =>
  props.error instanceof Error ? props.error.message : String(props.error),
);
const details = computed(() => {
  if (!(props.error instanceof ApiError) || props.error.details === undefined) return undefined;
  const d = props.error.details;
  if (typeof d === 'string') return d || undefined;
  if (d && typeof d === 'object' && Object.keys(d).length === 0) return undefined;
  return JSON.stringify(d, null, 2);
});
</script>

<template>
  <v-alert type="error" variant="tonal" density="comfortable" data-testid="error-alert">
    <div v-if="title" class="font-weight-bold">{{ title }}</div>
    <div class="font-weight-medium error-message">{{ message }}</div>
    <template v-if="details">
      <v-btn
        variant="text"
        size="x-small"
        class="mt-1 px-0"
        :append-icon="showDetails ? 'mdi-chevron-up' : 'mdi-chevron-down'"
        @click="showDetails = !showDetails"
      >
        Details
      </v-btn>
      <pre v-if="showDetails" class="text-body-small mt-1 error-details">{{ details }}</pre>
    </template>
  </v-alert>
</template>

<style scoped>
.error-message,
.error-details {
  white-space: pre-wrap;
  word-break: break-word;
}
</style>
