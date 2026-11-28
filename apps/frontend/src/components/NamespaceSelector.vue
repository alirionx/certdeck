<script setup lang="ts">
import { onMounted } from 'vue';
import { useNamespacesStore } from '../stores/namespaces.js';

const store = useNamespacesStore();
onMounted(() => void store.load());
</script>

<template>
  <v-autocomplete
    v-model="store.selected"
    :items="store.available"
    multiple
    chips
    closable-chips
    clearable
    placeholder="All namespaces"
    prepend-inner-icon="mdi-folder-outline"
    aria-label="Namespaces"
    density="compact"
    hide-details
    class="ns-selector"
    data-testid="namespace-selector"
  >
    <template #chip="{ props, item, index }">
      <v-chip v-if="index < 2" v-bind="props" size="small">{{ item }}</v-chip>
      <span v-else-if="index === 2" class="text-medium-emphasis text-body-small"
        >+{{ store.selected.length - 2 }}</span
      >
    </template>
  </v-autocomplete>
</template>

<style scoped>
.ns-selector {
  min-width: 16rem;
  max-width: 26rem;
}
</style>
