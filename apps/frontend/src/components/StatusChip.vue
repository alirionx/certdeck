<script setup lang="ts">
import { computed } from 'vue';

/** FR-UI-5: Ready = success, Not ready = error, Unknown/Pending = warning. */
const props = defineProps<{ status: string; reason?: string; message?: string; size?: string }>();

const map: Record<string, { color: string; label: string; icon: string }> = {
  Ready: { color: 'success', label: 'Ready', icon: 'mdi-check-circle' },
  NotReady: { color: 'error', label: 'Not ready', icon: 'mdi-alert-circle' },
  Unknown: { color: 'warning', label: 'Unknown', icon: 'mdi-help-circle' },
  Approved: { color: 'success', label: 'Approved', icon: 'mdi-check' },
  Denied: { color: 'error', label: 'Denied', icon: 'mdi-close' },
  Pending: { color: 'warning', label: 'Pending', icon: 'mdi-timer-sand' },
  valid: { color: 'success', label: 'valid', icon: 'mdi-check-circle' },
  ready: { color: 'success', label: 'ready', icon: 'mdi-check-circle' },
  invalid: { color: 'error', label: 'invalid', icon: 'mdi-alert-circle' },
  errored: { color: 'error', label: 'errored', icon: 'mdi-alert-circle' },
  expired: { color: 'error', label: 'expired', icon: 'mdi-alert-circle' },
};
const v = computed(
  () =>
    map[props.status] ?? {
      color: 'warning',
      label: props.status || 'Unknown',
      icon: 'mdi-timer-sand',
    },
);
const title = computed(() => [props.reason, props.message].filter(Boolean).join(': '));
</script>

<template>
  <v-chip
    :color="v.color"
    variant="tonal"
    :size="size ?? 'small'"
    :prepend-icon="v.icon"
    :title="title || undefined"
    >{{ v.label }}</v-chip
  >
</template>
