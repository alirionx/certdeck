<script setup lang="ts">
// Logo: a certificate card with a seal, in the accent colour.
defineProps<{ size?: number }>();
</script>

<template>
  <svg :width="size ?? 36" :height="size ?? 36" viewBox="0 0 32 32" aria-hidden="true">
    <rect width="32" height="32" rx="9" fill="rgb(var(--v-theme-primary))" />
    <rect
      x="7.5"
      y="8.5"
      width="17"
      height="12.5"
      rx="2"
      fill="none"
      stroke="rgb(var(--v-theme-on-primary))"
      stroke-width="2.2"
    />
    <path
      d="M11 12.5h10M11 15.8h5.5"
      stroke="rgb(var(--v-theme-on-primary))"
      stroke-width="2"
      stroke-linecap="round"
      opacity="0.6"
    />
    <circle cx="21" cy="21.5" r="3.8" fill="rgb(var(--v-theme-on-primary))" />
    <path d="m19.2 24.4-1 3.4 2.8-1.3 2.8 1.3-1-3.4" fill="rgb(var(--v-theme-on-primary))" />
  </svg>
</template>
