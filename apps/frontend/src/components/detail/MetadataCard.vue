<script setup lang="ts">
import { computed } from 'vue';
import type { KubeObject } from '@certdeck/shared';
import { formatAge, formatDateTime, useNow } from '../../composables/age.js';
import InfoRows from './InfoRows.vue';

/** FR-GEN-2: name, namespace, labels, annotations, age. */
const props = defineProps<{ object: KubeObject }>();
const now = useNow();
const m = computed(() => props.object.metadata);
const rows = computed(() => [
  { label: 'Name', value: m.value.name },
  ...(m.value.namespace ? [{ label: 'Namespace', value: m.value.namespace }] : []),
  {
    label: 'Age',
    value: `${formatAge(m.value.creationTimestamp, now.value)} (${formatDateTime(m.value.creationTimestamp)})`,
  },
  { label: 'Labels', slot: 'labels' },
  { label: 'Annotations', slot: 'annotations' },
]);
// The last-applied annotation repeats the whole object; the YAML tab shows it.
const annotations = computed(() =>
  Object.entries(m.value.annotations ?? {}).filter(
    ([k]) => k !== 'kubectl.kubernetes.io/last-applied-configuration',
  ),
);
</script>

<template>
  <v-card border>
    <v-card-title class="text-title-medium">Metadata</v-card-title>
    <InfoRows :rows="rows">
      <template #labels>
        <div v-if="Object.keys(m.labels ?? {}).length" class="d-flex flex-wrap ga-1 py-1">
          <v-chip v-for="(v, k) in m.labels" :key="k" size="x-small" variant="outlined"
            >{{ k }}={{ v }}</v-chip
          >
        </div>
        <span v-else>–</span>
      </template>
      <template #annotations>
        <div v-if="annotations.length" class="d-flex flex-column ga-1 py-1">
          <span v-for="[k, v] in annotations" :key="k" class="mono text-body-small"
            >{{ k }}: {{ v }}</span
          >
        </div>
        <span v-else>–</span>
      </template>
    </InfoRows>
  </v-card>
</template>
