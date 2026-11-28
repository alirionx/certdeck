<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { stringify } from 'yaml';
import type { KubeObject } from '@certdeck/shared';
import YamlViewer from '../YamlViewer.vue';

/** FR-GEN-3: read-only YAML of the full object, managedFields hidden by default. */
const props = defineProps<{ object: KubeObject }>();
defineSlots<{ actions?: () => unknown }>();
const showManaged = ref(false);

const text = computed(() => {
  const o = structuredClone(props.object) as KubeObject;
  if (!showManaged.value) delete (o.metadata as Record<string, unknown>).managedFields;
  return stringify(o, { lineWidth: 0 });
});
const model = ref(text.value);
watch(text, (v) => (model.value = v));
const filename = computed(
  () =>
    `${props.object.metadata.namespace ? `${props.object.metadata.namespace}_` : ''}${props.object.metadata.name}.yaml`,
);
</script>

<template>
  <YamlViewer v-model="model" :filename="filename">
    <template #actions>
      <v-switch v-model="showManaged" label="Show managedFields" hide-details class="flex-grow-0" />
      <slot name="actions" />
    </template>
  </YamlViewer>
</template>
