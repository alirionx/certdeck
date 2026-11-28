<script setup lang="ts">
/** String list as chips (DNS names, IPs, …); Enter, comma or space adds an entry. */
defineProps<{ label: string; hint?: string; errorMessages?: string | string[] }>();
const model = defineModel<string[]>({ default: () => [] });

function normalize(v: string[]): void {
  model.value = [
    ...new Set(
      v
        .flatMap((s) => s.split(/[\s,]+/))
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  ];
}
</script>

<template>
  <v-combobox
    :model-value="model"
    :label="label"
    :hint="hint"
    :persistent-hint="!!hint"
    :error-messages="errorMessages"
    multiple
    chips
    closable-chips
    :delimiters="[',', ' ']"
    @update:model-value="normalize"
  />
</template>
