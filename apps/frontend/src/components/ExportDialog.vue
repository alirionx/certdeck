<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { ExportFormat } from '@certdeck/shared';
import { apiDownload } from '../api/client.js';
import ErrorAlert from './ErrorAlert.vue';

/**
 * Export (§6.3): certificates need no confirmation (FR-EXP-2); the private key needs an explicit
 * risk confirmation, CA keys the typed name (FR-EXP-3). The key is never displayed, only downloaded.
 */
const props = defineProps<{
  /** API path of the resource, e.g. `certificates/default/web`. */
  path: string;
  name: string;
  isCa?: boolean;
  hasKey?: boolean;
}>();
const open = defineModel<boolean>({ default: false });
const format = ref<ExportFormat>('fullchain.pem');
const includeKey = ref(false);
const acknowledged = ref(false);
const typed = ref('');
const busy = ref(false);
const error = ref<unknown>(null);
const done = ref('');

watch(open, (v) => {
  if (v) {
    format.value = 'fullchain.pem';
    includeKey.value = false;
    acknowledged.value = false;
    typed.value = '';
    error.value = null;
    done.value = '';
  }
});

const FORMATS = computed(() => [
  { title: 'fullchain.pem: certificate + chain', value: 'fullchain.pem' },
  { title: 'tls.crt: certificate (+ intermediates)', value: 'tls.crt' },
  { title: 'ca.crt: CA certificate', value: 'ca.crt' },
  { title: 'ZIP bundle (PEM files + README)', value: 'zip' },
  ...(props.hasKey !== false ? [{ title: 'tls.key: private key', value: 'tls.key' }] : []),
]);
const withKey = computed(
  () => format.value === 'tls.key' || (format.value === 'zip' && includeKey.value),
);
const canExport = computed(
  () => !withKey.value || (acknowledged.value && (!props.isCa || typed.value === props.name)),
);

async function download(): Promise<void> {
  busy.value = true;
  error.value = null;
  try {
    done.value = await apiDownload(
      `${props.path}/export`,
      {
        format: format.value,
        includeKey: withKey.value,
        ...(withKey.value && props.isCa ? { confirmName: typed.value } : {}),
      },
      `${props.name}.${format.value === 'zip' ? 'zip' : 'pem'}`,
    );
  } catch (err) {
    error.value = err;
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <v-dialog v-model="open" max-width="560">
    <v-card :title="`Export ${name}`">
      <v-card-text>
        <v-select v-model="format" :items="FORMATS" label="Format" />
        <v-checkbox
          v-if="format === 'zip' && hasKey !== false"
          v-model="includeKey"
          label="Include the private key (tls.key)"
          class="mt-2"
        />
        <template v-if="withKey">
          <v-alert
            :type="isCa ? 'error' : 'warning'"
            variant="tonal"
            class="mt-3"
            :title="isCa ? 'CA private key' : 'Private key'"
          >
            <template v-if="isCa">
              Anyone with this key can issue trusted certificates for every system that trusts this
              CA. Only export it for a backup or a migration, store it encrypted and delete the file
              afterwards.
            </template>
            <template v-else>
              The key is downloaded unencrypted. Anyone with the file can impersonate this
              certificate. Store it securely and delete it after use.
            </template>
          </v-alert>
          <v-checkbox
            v-model="acknowledged"
            label="I understand the risk"
            class="mt-2"
            data-testid="export-ack"
          />
          <v-text-field
            v-if="isCa"
            v-model="typed"
            :label="`Type ${name} to confirm`"
            autocomplete="off"
            data-testid="export-confirm-name"
          />
        </template>
        <ErrorAlert v-if="error" :error="error" class="mt-3" />
        <v-alert v-if="done" type="success" variant="tonal" density="compact" class="mt-3"
          >Downloaded {{ done }}</v-alert
        >
      </v-card-text>
      <v-card-actions>
        <v-spacer />
        <v-btn variant="text" @click="open = false">Close</v-btn>
        <v-btn
          color="primary"
          variant="flat"
          prepend-icon="mdi-download"
          :disabled="!canExport"
          :loading="busy"
          data-testid="export-download"
          @click="download"
          >Download</v-btn
        >
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>
