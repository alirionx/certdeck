<script setup lang="ts">
import { ref } from 'vue';
import { z } from 'zod';
import { KubeEventSchema, type KubeEvent } from '@certdeck/shared';
import { getJson } from '../../api/client.js';
import { formatAge, formatDateTime, useNow } from '../../composables/age.js';
import { usePolling } from '../../composables/polling.js';
import ErrorAlert from '../ErrorAlert.vue';

/** FR-GEN-2: Kubernetes events of the object. */
const props = defineProps<{ kind: string; name: string; namespace?: string }>();
const events = ref<KubeEvent[]>([]);
const error = ref<unknown>(null);
const now = useNow();
const Schema = z.object({ items: z.array(KubeEventSchema) });

usePolling(async () => {
  const q = new URLSearchParams({ kind: props.kind, name: props.name });
  if (props.namespace) q.set('namespace', props.namespace);
  try {
    events.value = (await getJson(`events?${q}`, Schema)).items;
    error.value = null;
  } catch (err) {
    error.value = err;
  }
});
</script>

<template>
  <v-card border>
    <v-card-title class="text-title-medium">Events</v-card-title>
    <ErrorAlert v-if="error" :error="error" class="ma-4" />
    <v-table v-else-if="events.length" density="compact">
      <thead>
        <tr>
          <th>Type</th>
          <th>Reason</th>
          <th>Message</th>
          <th>Count</th>
          <th>Last seen</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="(e, i) in events" :key="i">
          <td>
            <v-chip
              size="x-small"
              variant="tonal"
              :color="e.type === 'Warning' ? 'warning' : 'info'"
              >{{ e.type }}</v-chip
            >
          </td>
          <td class="font-weight-medium">{{ e.reason }}</td>
          <td class="message">{{ e.message }}</td>
          <td>{{ e.count }}</td>
          <td :title="formatDateTime(e.lastTimestamp)" class="text-no-wrap">
            {{ formatAge(e.lastTimestamp, now) }}
          </td>
        </tr>
      </tbody>
    </v-table>
    <v-card-text v-else class="text-medium-emphasis"
      >No events (Kubernetes keeps events for about an hour).</v-card-text
    >
  </v-card>
</template>

<style scoped>
.message {
  word-break: break-word;
  min-width: 14rem;
}
</style>
