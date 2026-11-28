<script setup lang="ts">
import type { RelatedRef } from '@certdeck/shared';
import { resourceRoute } from '../../composables/links.js';
import StatusChip from '../StatusChip.vue';

/** FR-GEN-2: related resources as links. */
defineProps<{ items: RelatedRef[] }>();
</script>

<template>
  <v-card border>
    <v-card-title class="text-title-medium">Related resources</v-card-title>
    <v-list v-if="items.length" density="compact">
      <v-list-item v-for="r in items" :key="`${r.kind}/${r.namespace}/${r.name}`">
        <template #prepend>
          <v-chip size="x-small" variant="outlined" class="mr-3 kind-chip">{{ r.kind }}</v-chip>
        </template>
        <router-link
          v-if="resourceRoute(r.kind, r.name, r.namespace)"
          :to="resourceRoute(r.kind, r.name, r.namespace)!"
          >{{ r.name }}</router-link
        >
        <span v-else>{{ r.name }}</span>
        <span v-if="r.namespace" class="text-medium-emphasis text-body-small ml-2">{{
          r.namespace
        }}</span>
        <template #append>
          <div class="d-flex ga-2 align-center">
            <span v-if="r.detail" class="text-body-small text-medium-emphasis">{{ r.detail }}</span>
            <StatusChip v-if="r.ready" :status="r.ready" size="x-small" />
            <v-chip v-if="r.exists === false" size="x-small" color="error" variant="tonal"
              >missing</v-chip
            >
          </div>
        </template>
      </v-list-item>
    </v-list>
    <v-card-text v-else class="text-medium-emphasis">None.</v-card-text>
  </v-card>
</template>

<style scoped>
.kind-chip {
  min-width: 7.5rem;
  justify-content: center;
}
</style>
