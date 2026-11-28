<script setup lang="ts">
import { ref, watch } from 'vue';

/** Editor for labels / annotations maps. */
const props = defineProps<{ label: string }>();
const model = defineModel<Record<string, string>>({ default: () => ({}) });
const rows = ref<{ k: string; v: string }[]>([]);

watch(
  model,
  (m) => {
    const current = Object.fromEntries(rows.value.filter((r) => r.k).map((r) => [r.k, r.v]));
    if (JSON.stringify(current) !== JSON.stringify(m ?? {})) {
      rows.value = Object.entries(m ?? {}).map(([k, v]) => ({ k, v }));
    }
  },
  { immediate: true },
);
function sync(): void {
  model.value = Object.fromEntries(
    rows.value.filter((r) => r.k.trim()).map((r) => [r.k.trim(), r.v]),
  );
}
void props;
</script>

<template>
  <div>
    <div class="text-body-medium mb-2">{{ label }}</div>
    <div v-for="(r, i) in rows" :key="i" class="d-flex ga-2 mb-2">
      <v-text-field v-model="r.k" label="Key" @update:model-value="sync" />
      <v-text-field v-model="r.v" label="Value" @update:model-value="sync" />
      <v-btn
        icon="mdi-close"
        variant="text"
        size="small"
        :aria-label="`Remove ${r.k}`"
        @click="
          rows.splice(i, 1);
          sync();
        "
      />
    </div>
    <v-btn size="small" variant="text" prepend-icon="mdi-plus" @click="rows.push({ k: '', v: '' })"
      >Add</v-btn
    >
  </div>
</template>
