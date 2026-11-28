<script setup lang="ts">
import { ref } from 'vue';

/** Preformatted text with a copy button (install commands, kubectl snippets). */
const props = defineProps<{ text: string; label?: string }>();
const copied = ref(false);

async function copy(): Promise<void> {
  await navigator.clipboard?.writeText(props.text);
  copied.value = true;
  setTimeout(() => (copied.value = false), 1500);
}
</script>

<template>
  <div class="copy-block">
    <pre class="pa-3 pr-12" :aria-label="label">{{ text }}</pre>
    <v-btn
      class="copy-btn"
      size="small"
      variant="text"
      :icon="copied ? 'mdi-check' : 'mdi-content-copy'"
      :aria-label="copied ? 'Copied' : 'Copy to clipboard'"
      :title="copied ? 'Copied' : 'Copy to clipboard'"
      @click="copy"
    />
  </div>
</template>

<style scoped>
.copy-block {
  position: relative;
  border-radius: 8px;
  background: rgb(var(--v-theme-surface-variant));
}
pre {
  overflow-x: auto;
  font-size: 0.8125rem;
  line-height: 1.5;
}
.copy-btn {
  position: absolute;
  top: 4px;
  right: 4px;
}
</style>
