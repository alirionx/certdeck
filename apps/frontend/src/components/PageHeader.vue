<script setup lang="ts">
/** Page title row as in capi-navigator: title + subtitle left, actions right. */
defineProps<{ title: string; subtitle?: string }>();
</script>

<template>
  <div class="d-flex align-center flex-wrap ga-3 mb-6">
    <div>
      <slot name="prepend" />
      <h1 class="page-title">{{ title }}</h1>
      <p v-if="subtitle || $slots.subtitle" class="text-body-medium text-medium-emphasis mt-1">
        <slot name="subtitle">{{ subtitle }}</slot>
      </p>
    </div>
    <v-spacer />
    <slot />
  </div>
</template>
