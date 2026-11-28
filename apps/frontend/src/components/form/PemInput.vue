<script setup lang="ts">
import { ref } from 'vue';

/** PEM by file upload or paste (§6.1). The text never leaves the browser except to the import API. */
defineProps<{ label: string; hint?: string; secret?: boolean }>();
const model = defineModel<string>({ default: '' });
const fileName = ref('');

async function onFile(files: File | File[] | null): Promise<void> {
  const f = Array.isArray(files) ? files[0] : files;
  if (!f) return;
  if (f.size > 1024 * 1024) {
    fileName.value = `${f.name} is larger than 1 MiB`;
    return;
  }
  fileName.value = f.name;
  const buf = new Uint8Array(await f.arrayBuffer());
  const text = new TextDecoder().decode(buf);
  // A binary (DER) certificate is converted to PEM so the user sees what is sent.
  model.value = text.includes('-----BEGIN')
    ? text
    : `-----BEGIN CERTIFICATE-----\n${btoa(String.fromCharCode(...buf)).replace(/(.{64})/g, '$1\n')}\n-----END CERTIFICATE-----\n`;
}
</script>

<template>
  <div>
    <div class="d-flex align-center ga-2 mb-1">
      <span class="text-body-medium">{{ label }}</span>
      <v-spacer />
      <v-file-input
        :label="fileName || 'Upload file'"
        density="compact"
        hide-details
        prepend-icon=""
        prepend-inner-icon="mdi-upload"
        accept=".pem,.crt,.cer,.key,.der,.txt"
        style="max-width: 16rem"
        @update:model-value="onFile"
      />
    </div>
    <v-textarea
      v-model="model"
      :placeholder="secret ? '-----BEGIN PRIVATE KEY-----' : '-----BEGIN CERTIFICATE-----'"
      :hint="hint"
      :persistent-hint="!!hint"
      rows="5"
      class="mono pem"
      :class="{ masked: secret }"
      autocomplete="off"
      spellcheck="false"
    />
  </div>
</template>

<style scoped>
.pem :deep(textarea) {
  font-family: var(--mono-font);
  font-size: 0.75rem;
}
/* Pasted private keys are not shown in clear text (shoulder surfing, screen sharing). */
.masked :deep(textarea) {
  -webkit-text-security: disc;
}
</style>
