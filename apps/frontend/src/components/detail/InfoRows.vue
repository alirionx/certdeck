<script setup lang="ts">
/** Label/value table used by the detail cards. */
defineProps<{
  rows: { label: string; value?: string | number | null; mono?: boolean; slot?: string }[];
}>();
</script>

<template>
  <v-table density="compact" class="info-rows">
    <tbody>
      <tr v-for="r in rows" :key="r.label">
        <th class="text-medium-emphasis font-weight-medium">{{ r.label }}</th>
        <td :class="{ mono: r.mono }">
          <slot v-if="r.slot" :name="r.slot" :row="r" />
          <template v-else>{{ r.value ?? '–' }}</template>
        </td>
      </tr>
    </tbody>
  </v-table>
</template>

<style scoped>
.info-rows th {
  width: 34%;
  min-width: 9rem;
  vertical-align: top;
  padding-top: 8px !important;
}
.info-rows td {
  word-break: break-word;
  padding-top: 6px !important;
  padding-bottom: 6px !important;
}
</style>
