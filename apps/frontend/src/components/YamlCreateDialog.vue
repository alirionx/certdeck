<script setup lang="ts">
import { ref, watch } from 'vue';
import type { YamlApplyResult } from '@certdeck/shared';
import { applyYaml } from '../api/yaml.js';
import ErrorAlert from './ErrorAlert.vue';
import YamlViewer from './YamlViewer.vue';

/** FR-GEN-4 "Create from YAML": validate with dry-run, then create. */
const props = defineProps<{ template: string; title?: string }>();
const emit = defineEmits<{ created: [YamlApplyResult] }>();
const open = defineModel<boolean>({ default: false });
const text = ref(props.template);
const error = ref<unknown>(null);
const validated = ref<YamlApplyResult | null>(null);
const busy = ref<'validate' | 'create' | null>(null);

watch(open, (v) => {
  if (v) {
    text.value = props.template;
    error.value = null;
    validated.value = null;
  }
});
watch(text, () => (validated.value = null));

async function run(dryRun: boolean): Promise<void> {
  busy.value = dryRun ? 'validate' : 'create';
  error.value = null;
  try {
    const res = await applyYaml({ yaml: text.value, dryRun, mode: 'create' });
    if (dryRun) validated.value = res;
    else {
      open.value = false;
      emit('created', res);
    }
  } catch (err) {
    error.value = err;
  } finally {
    busy.value = null;
  }
}
</script>

<template>
  <v-dialog v-model="open" max-width="980" scrollable>
    <v-card :title="title ?? 'Create from YAML'">
      <v-card-text>
        <YamlViewer v-model="text" :readonly="false" height="460px" filename="manifest.yaml" />
        <ErrorAlert v-if="error" :error="error" class="mt-3" />
        <v-alert
          v-else-if="validated"
          type="success"
          variant="tonal"
          density="compact"
          class="mt-3"
        >
          Validation passed (server-side dry run):
          {{
            validated.results
              .map((r) => `${r.kind} ${r.namespace ? `${r.namespace}/` : ''}${r.name}`)
              .join(', ')
          }}
        </v-alert>
      </v-card-text>
      <v-card-actions>
        <span class="text-body-small text-medium-emphasis ml-2"
          >Supported: Certificate, CertificateRequest, Issuer, ClusterIssuer</span
        >
        <v-spacer />
        <v-btn variant="text" @click="open = false">Cancel</v-btn>
        <v-btn variant="tonal" :loading="busy === 'validate'" @click="run(true)">Validate</v-btn>
        <v-btn
          color="primary"
          variant="flat"
          :loading="busy === 'create'"
          data-testid="yaml-create"
          @click="run(false)"
          >Create</v-btn
        >
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>
