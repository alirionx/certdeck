<script setup lang="ts">
import { ref, watch } from 'vue';
import { SecretListSchema } from '@certdeck/shared';
import { api, getJson } from '../../api/client.js';
import { SecretMetaSchema } from '@certdeck/shared';
import ErrorAlert from '../ErrorAlert.vue';

/**
 * Secret picker (names only, FR-API-1) with an optional inline "create secret" dialog for
 * credentials (FR-ISS-3). For ClusterIssuers the namespace is the cluster resource namespace.
 */
const props = defineProps<{
  namespace: string;
  label: string;
  type?: string;
  /** Offer "Create secret" with this key (e.g. api-token). */
  createKey?: string;
  errorMessages?: string | string[];
  hint?: string;
}>();
const model = defineModel<string>({ default: '' });
const names = ref<string[]>([]);
const loading = ref(false);
const dialog = ref(false);
const newName = ref('');
const newKey = ref('');
const newValue = ref('');
const busy = ref(false);
const error = ref<unknown>(null);
const emit = defineEmits<{ created: [{ name: string; key: string }] }>();

// The namespace changes while the user types it; only the newest request may set the names.
let seq = 0;
async function load(): Promise<void> {
  const mine = ++seq;
  if (!props.namespace) {
    names.value = [];
    loading.value = false;
    return;
  }
  loading.value = true;
  try {
    const q = new URLSearchParams({ namespace: props.namespace });
    if (props.type) q.set('type', props.type);
    const items = (await getJson(`secrets?${q}`, SecretListSchema)).items;
    if (mine === seq) names.value = items.map((s) => s.name);
  } catch {
    if (mine === seq) names.value = [];
  } finally {
    if (mine === seq) loading.value = false;
  }
}
watch(
  () => [props.namespace, props.type],
  () => void load(),
  { immediate: true },
);

function openCreate(): void {
  newName.value = model.value || '';
  newKey.value = props.createKey ?? 'value';
  newValue.value = '';
  error.value = null;
  dialog.value = true;
}
async function create(): Promise<void> {
  busy.value = true;
  error.value = null;
  try {
    await api('POST', 'secrets', SecretMetaSchema, {
      namespace: props.namespace,
      name: newName.value,
      data: { [newKey.value]: newValue.value },
    });
    newValue.value = '';
    dialog.value = false;
    await load();
    model.value = newName.value;
    emit('created', { name: newName.value, key: newKey.value });
  } catch (err) {
    error.value = err;
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <div class="d-flex ga-2 align-start">
    <v-combobox
      v-model="model"
      :items="names"
      :label="label"
      :loading="loading"
      :error-messages="errorMessages"
      :hint="hint ?? `Secret in namespace ${namespace}`"
      persistent-hint
    />
    <v-btn
      v-if="createKey !== undefined"
      variant="tonal"
      class="mt-1"
      prepend-icon="mdi-plus"
      @click="openCreate"
      >Create secret</v-btn
    >
    <v-dialog v-model="dialog" max-width="480">
      <v-card title="Create secret">
        <v-card-text>
          <p class="text-body-medium mb-3">
            Namespace <strong>{{ namespace }}</strong>. The value is stored in Kubernetes and never
            shown again.
          </p>
          <v-text-field v-model="newName" label="Secret name" />
          <v-text-field v-model="newKey" label="Key" class="mt-3" />
          <v-textarea v-model="newValue" label="Value" rows="3" class="mt-3" autocomplete="off" />
          <ErrorAlert v-if="error" :error="error" class="mt-3" />
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" @click="dialog = false">Cancel</v-btn>
          <v-btn
            color="primary"
            variant="flat"
            :loading="busy"
            :disabled="!newName || !newKey || !newValue"
            @click="create"
            >Create</v-btn
          >
        </v-card-actions>
      </v-card>
    </v-dialog>
  </div>
</template>
