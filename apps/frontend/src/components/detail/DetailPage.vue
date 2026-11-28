<script setup lang="ts">
import { ref } from 'vue';
import type { RouteLocationRaw } from 'vue-router';
import type { KubeObject } from '@certdeck/shared';
import ErrorAlert from '../ErrorAlert.vue';
import StatusChip from '../StatusChip.vue';
import EventsCard from './EventsCard.vue';
import YamlTab from './YamlTab.vue';

/**
 * Layout of every detail view (FR-GEN-2, FR-GEN-3): header with back link, status and actions,
 * then Overview / YAML / Events tabs.
 */
const props = defineProps<{
  kind: string;
  name: string;
  namespace?: string;
  back: { to: RouteLocationRaw; label: string };
  object?: KubeObject | null;
  ready?: string;
  readyReason?: string;
  readyMessage?: string;
  error?: unknown;
  loading?: boolean;
  /** Offers "Edit YAML" (FR-GEN-3). */
  editable?: boolean;
  /** Not ready because work is in progress (e.g. issuing): shown as info, not as an error. */
  transient?: boolean;
}>();
defineEmits<{ refresh: [] }>();
const tab = ref('overview');
void props;
</script>

<template>
  <v-container>
    <router-link :to="back.to" class="text-body-medium d-inline-flex align-center mb-2 back-link">
      <v-icon icon="mdi-arrow-left" size="small" class="mr-1" />{{ back.label }}
    </router-link>
    <div class="d-flex align-center flex-wrap ga-3 mb-4">
      <div>
        <div class="text-label-medium text-medium-emphasis">{{ kind }}</div>
        <h1 class="page-title d-flex align-center ga-3 flex-wrap">
          <span class="name">{{ name }}</span>
          <StatusChip v-if="ready" :status="ready" :reason="readyReason" :message="readyMessage" />
        </h1>
        <p v-if="namespace" class="text-body-medium text-medium-emphasis mt-1">
          Namespace {{ namespace }}
        </p>
      </div>
      <v-spacer />
      <slot name="actions" />
      <v-btn
        variant="text"
        icon="mdi-refresh"
        :loading="loading"
        title="Refresh"
        aria-label="Refresh"
        @click="$emit('refresh')"
      />
    </div>
    <ErrorAlert v-if="error" :error="error" class="mb-4" />
    <v-alert
      v-if="ready === 'NotReady' && readyMessage"
      :type="transient ? 'info' : 'error'"
      variant="tonal"
      density="compact"
      class="mb-4"
      :title="readyReason"
      >{{ readyMessage }}</v-alert
    >
    <template v-if="object">
      <v-tabs v-model="tab" class="mb-4">
        <v-tab value="overview">Overview</v-tab>
        <v-tab value="yaml">YAML</v-tab>
        <v-tab value="events">Events</v-tab>
        <slot name="tabs" />
      </v-tabs>
      <v-window v-model="tab">
        <v-window-item value="overview">
          <slot />
        </v-window-item>
        <v-window-item value="yaml">
          <slot name="yaml">
            <YamlTab :object="object" :editable="editable" @saved="$emit('refresh')" />
          </slot>
        </v-window-item>
        <v-window-item value="events">
          <EventsCard :kind="kind" :name="name" :namespace="namespace" />
        </v-window-item>
        <slot name="windows" />
      </v-window>
    </template>
    <v-progress-linear v-else-if="!error" indeterminate />
  </v-container>
</template>

<style scoped>
.back-link {
  text-decoration: none;
}
.name {
  word-break: break-all;
}
</style>
