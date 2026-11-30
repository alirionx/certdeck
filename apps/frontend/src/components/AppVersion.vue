<script setup lang="ts">
import { computed } from 'vue';

/** FR-UI-8: the running certdeck version, small and out of the way; links to About/System. */
const props = defineProps<{ version?: string }>();
// Release builds carry a bare semver (0.1.1); show it the way tags are written.
const label = computed(() =>
  props.version ? (/^\d/.test(props.version) ? `v${props.version}` : props.version) : '',
);
</script>

<template>
  <router-link
    v-if="label"
    :to="{ name: 'about' }"
    class="app-version text-body-small"
    title="About certdeck"
    data-testid="app-version"
    >certdeck {{ label }}</router-link
  >
</template>

<style scoped>
.app-version {
  display: block;
  padding: 0 28px 16px;
  color: rgba(var(--v-theme-on-surface), var(--v-medium-emphasis-opacity));
  text-decoration: none;
}
.app-version:hover,
.app-version:focus-visible {
  text-decoration: underline;
}
</style>
