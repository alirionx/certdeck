<script setup lang="ts">
import { ref } from 'vue';
import { DashboardSchema, type Dashboard } from '@certdeck/shared';
import { getJson } from '../api/client.js';
import ErrorAlert from '../components/ErrorAlert.vue';
import ExpiryChip from '../components/ExpiryChip.vue';
import PageHeader from '../components/PageHeader.vue';
import StatusChip from '../components/StatusChip.vue';
import { formatDateTime } from '../composables/age.js';
import { resourceRoute } from '../composables/links.js';
import { usePolling } from '../composables/polling.js';

/** §4.2: tiles, expiring soon and problems. */
const data = ref<Dashboard | null>(null);
const error = ref<unknown>(null);
const { loading, refresh } = usePolling(async () => {
  try {
    data.value = await getJson('dashboard', DashboardSchema);
    error.value = null;
  } catch (err) {
    error.value = err;
  }
});

function importedRoute(ns: string, name: string) {
  return { name: 'imported-detail', params: { ns, name } };
}
</script>

<template>
  <v-container>
    <PageHeader title="Dashboard" subtitle="Certificates, issuers and problems at a glance">
      <v-btn
        variant="text"
        icon="mdi-refresh"
        :loading="loading"
        aria-label="Refresh"
        title="Refresh"
        @click="refresh"
      />
    </PageHeader>
    <ErrorAlert v-if="error" :error="error" class="mb-4" />
    <template v-if="data">
      <v-row class="mb-2">
        <v-col cols="12" sm="6" lg="3">
          <v-card
            border
            :to="{ name: 'certificates' }"
            class="tile"
            data-testid="tile-certificates"
          >
            <v-card-text>
              <div class="tile-label">Certificates</div>
              <div class="tile-value">{{ data.certificates.total }}</div>
              <div class="d-flex ga-2 mt-1">
                <v-chip size="small" color="success" variant="tonal"
                  >{{ data.certificates.ready }} ready</v-chip
                >
                <v-chip v-if="data.certificates.notReady" size="small" color="error" variant="tonal"
                  >{{ data.certificates.notReady }} not ready</v-chip
                >
              </div>
            </v-card-text>
          </v-card>
        </v-col>
        <v-col cols="12" sm="6" lg="3">
          <v-card border :to="{ name: 'issuers' }" class="tile">
            <v-card-text>
              <div class="tile-label">Issuers</div>
              <div class="tile-value">{{ data.issuers }}</div>
              <div class="text-body-small text-medium-emphasis mt-1">namespaced</div>
            </v-card-text>
          </v-card>
        </v-col>
        <v-col cols="12" sm="6" lg="3">
          <v-card border :to="{ name: 'clusterissuers' }" class="tile">
            <v-card-text>
              <div class="tile-label">Cluster Issuers</div>
              <div class="tile-value">{{ data.clusterIssuers }}</div>
              <div class="text-body-small text-medium-emphasis mt-1">cluster-wide</div>
            </v-card-text>
          </v-card>
        </v-col>
        <v-col cols="12" sm="6" lg="3">
          <v-card border :to="{ name: 'certificaterequests' }" class="tile">
            <v-card-text>
              <div class="tile-label">Pending requests</div>
              <div class="tile-value" :class="{ 'text-warning': data.pendingRequests > 0 }">
                {{ data.pendingRequests }}
              </div>
              <div class="text-body-small text-medium-emphasis mt-1">awaiting approval</div>
            </v-card-text>
          </v-card>
        </v-col>
      </v-row>

      <v-row>
        <v-col cols="12" lg="6">
          <v-card border>
            <v-card-item
              title="Expiring soon"
              :subtitle="`Within ${data.expiryWarningDays} days, sorted by expiry`"
              prepend-icon="mdi-clock-alert-outline"
            />
            <v-list v-if="data.expiringSoon.length" density="compact" data-testid="expiring-soon">
              <v-list-item
                v-for="e in data.expiringSoon"
                :key="`${e.source}/${e.namespace}/${e.name}`"
                :to="
                  e.source === 'certificate'
                    ? resourceRoute('Certificate', e.name, e.namespace)
                    : importedRoute(e.namespace, e.name)
                "
              >
                <v-list-item-title>{{ e.name }}</v-list-item-title>
                <v-list-item-subtitle
                  >{{ e.namespace }}{{ e.source === 'imported' ? ' · imported' : '' }} ·
                  {{ formatDateTime(e.notAfter) }}</v-list-item-subtitle
                >
                <template #append><ExpiryChip :not-after="e.notAfter" /></template>
              </v-list-item>
            </v-list>
            <v-card-text v-else class="text-medium-emphasis">Nothing expires soon.</v-card-text>
          </v-card>
        </v-col>
        <v-col cols="12" lg="6">
          <v-card border>
            <v-card-item
              title="Problems"
              subtitle="Certificates and issuers that are not ready"
              prepend-icon="mdi-alert-outline"
            />
            <v-list
              v-if="data.problems.length"
              density="compact"
              lines="two"
              data-testid="problems"
            >
              <v-list-item
                v-for="p in data.problems"
                :key="`${p.kind}/${p.namespace}/${p.name}`"
                :to="resourceRoute(p.kind, p.name, p.namespace)"
              >
                <v-list-item-title>
                  <v-chip size="x-small" variant="outlined" class="mr-2">{{ p.kind }}</v-chip>{{
                    p.name
                  }}
                  <span v-if="p.namespace" class="text-body-small text-medium-emphasis ml-1">{{
                    p.namespace
                  }}</span>
                </v-list-item-title>
                <v-list-item-subtitle class="problem-message"
                  >{{ p.reason }}{{ p.message ? `: ${p.message}` : '' }}</v-list-item-subtitle
                >
                <template #append><StatusChip :status="p.ready" size="x-small" /></template>
              </v-list-item>
            </v-list>
            <v-card-text v-else class="text-medium-emphasis"
              >No problems. Everything is ready.</v-card-text
            >
          </v-card>
        </v-col>
      </v-row>
    </template>
    <v-progress-linear v-else-if="!error" indeterminate />
  </v-container>
</template>

<style scoped>
.tile-label {
  font-size: 0.8125rem;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.06em !important;
  opacity: 0.75;
}
.tile-value {
  font-size: 2.25rem;
  font-weight: 700;
  line-height: 1.2;
}
.problem-message {
  white-space: normal !important;
  -webkit-line-clamp: 3 !important;
}
</style>
