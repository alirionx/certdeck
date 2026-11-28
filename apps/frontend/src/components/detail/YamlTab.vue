<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { stringify } from 'yaml';
import type { KubeObject } from '@certdeck/shared';
import { applyYaml } from '../../api/yaml.js';
import ErrorAlert from '../ErrorAlert.vue';
import YamlViewer from '../YamlViewer.vue';

/**
 * FR-GEN-3: read-only YAML of the full object (managedFields hidden by default) and an
 * "Edit YAML" mode that validates on the server (dry run) before saving.
 */
const props = defineProps<{ object: KubeObject; editable?: boolean }>();
const emit = defineEmits<{ saved: [] }>();
const showManaged = ref(false);
const editing = ref(false);
const error = ref<unknown>(null);
const busy = ref<'validate' | 'save' | null>(null);
const validated = ref(false);

const text = computed(() => {
  // JSON clone: structuredClone cannot clone Vue's reactive proxies.
  const o = JSON.parse(JSON.stringify(props.object)) as KubeObject;
  if (!showManaged.value || editing.value)
    delete (o.metadata as Record<string, unknown>).managedFields;
  // Status is owned by cert-manager; the editor shows the writable part only.
  if (editing.value) delete (o as Record<string, unknown>).status;
  return stringify(o, { lineWidth: 0 });
});
const model = ref(text.value);
// Polling must not overwrite what the user is typing.
watch(text, (v) => {
  if (!editing.value) model.value = v;
});
watch(model, () => (validated.value = false));
const filename = computed(
  () =>
    `${props.object.metadata.namespace ? `${props.object.metadata.namespace}_` : ''}${props.object.metadata.name}.yaml`,
);

function startEdit(): void {
  editing.value = true;
  model.value = text.value;
  error.value = null;
}
function cancel(): void {
  editing.value = false;
  error.value = null;
  model.value = text.value;
}
async function run(dryRun: boolean): Promise<void> {
  busy.value = dryRun ? 'validate' : 'save';
  error.value = null;
  try {
    await applyYaml({ yaml: model.value, dryRun, mode: 'replace' });
    if (dryRun) validated.value = true;
    else {
      editing.value = false;
      emit('saved');
    }
  } catch (err) {
    error.value = err;
  } finally {
    busy.value = null;
  }
}
</script>

<template>
  <div>
    <ErrorAlert v-if="error" :error="error" class="mb-3" />
    <v-alert v-else-if="validated" type="success" variant="tonal" density="compact" class="mb-3"
      >Validation passed (server-side dry run).</v-alert
    >
    <YamlViewer v-model="model" :readonly="!editing" :filename="filename">
      <template #actions>
        <template v-if="!editing">
          <v-switch
            v-model="showManaged"
            label="Show managedFields"
            hide-details
            class="flex-grow-0 mr-2"
          />
          <v-btn
            v-if="editable"
            size="small"
            variant="tonal"
            prepend-icon="mdi-pencil"
            data-testid="edit-yaml"
            @click="startEdit"
            >Edit YAML</v-btn
          >
        </template>
        <template v-else>
          <v-btn size="small" variant="text" @click="cancel">Cancel</v-btn>
          <v-btn size="small" variant="tonal" :loading="busy === 'validate'" @click="run(true)"
            >Validate</v-btn
          >
          <v-btn
            size="small"
            color="primary"
            variant="flat"
            :loading="busy === 'save'"
            data-testid="save-yaml"
            @click="run(false)"
            >Save</v-btn
          >
        </template>
      </template>
    </YamlViewer>
  </div>
</template>
