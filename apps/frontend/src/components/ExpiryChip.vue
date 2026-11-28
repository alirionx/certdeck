<script setup lang="ts">
import { computed } from 'vue';
import { daysUntil, expiryColor, formatDateTime, useNow } from '../composables/age.js';

/** FR-UI-5: expiry coloured by remaining days (< 7 d error, < 30 d warning). */
const props = defineProps<{ notAfter?: string | null }>();
const now = useNow();
const days = computed(() => daysUntil(props.notAfter, now.value));
const label = computed(() => {
  const d = days.value;
  if (d === undefined) return '–';
  if (d < 0) return `expired ${-d}d ago`;
  if (d === 0) return 'today';
  if (d < 365) return `in ${d}d`;
  const years = Math.floor(d / 365);
  const months = Math.min(11, Math.floor((d % 365) / 30.5));
  return months ? `in ${years}y ${months}mo` : `in ${years}y`;
});
</script>

<template>
  <span v-if="!notAfter" class="text-medium-emphasis">–</span>
  <v-chip
    v-else
    :color="expiryColor(days)"
    variant="tonal"
    size="small"
    :title="formatDateTime(notAfter)"
    >{{ label }}</v-chip
  >
</template>
