<script setup lang="ts">
import { computed } from 'vue';
import { ConditionSchema, type KubeObject } from '@certdeck/shared';
import { formatAge, formatDateTime, useNow } from '../../composables/age.js';

/** FR-GEN-2: status conditions (type, status, reason, message, lastTransitionTime). */
const props = defineProps<{ object: KubeObject }>();
const now = useNow();
const conditions = computed(() => {
  const raw = props.object.status?.conditions;
  return Array.isArray(raw)
    ? raw.flatMap((c) => {
        const r = ConditionSchema.safeParse(c);
        return r.success ? [r.data] : [];
      })
    : [];
});
const color = (s: string) => (s === 'True' ? 'success' : s === 'False' ? 'error' : 'warning');
</script>

<template>
  <v-card border>
    <v-card-title class="text-title-medium">Conditions</v-card-title>
    <v-table v-if="conditions.length" density="compact">
      <thead>
        <tr>
          <th>Type</th>
          <th>Status</th>
          <th>Reason</th>
          <th>Message</th>
          <th>Last transition</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="c in conditions" :key="c.type">
          <td class="font-weight-medium">{{ c.type }}</td>
          <td>
            <v-chip size="x-small" variant="tonal" :color="color(c.status)">{{ c.status }}</v-chip>
          </td>
          <td>{{ c.reason ?? '–' }}</td>
          <td class="message">{{ c.message ?? '–' }}</td>
          <td :title="formatDateTime(c.lastTransitionTime)" class="text-no-wrap">
            {{ formatAge(c.lastTransitionTime, now) }}
          </td>
        </tr>
      </tbody>
    </v-table>
    <v-card-text v-else class="text-medium-emphasis">No conditions reported yet.</v-card-text>
  </v-card>
</template>

<style scoped>
.message {
  word-break: break-word;
  min-width: 14rem;
}
</style>
