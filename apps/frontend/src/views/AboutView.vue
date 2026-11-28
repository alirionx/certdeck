<script setup lang="ts">
import { computed } from 'vue';
import PageHeader from '../components/PageHeader.vue';
import ErrorAlert from '../components/ErrorAlert.vue';
import { formatDateTime } from '../composables/age.js';
import { useSystemStore } from '../stores/system.js';

/** Settings → About/System: what FR-CM-3 reports. */
const system = useSystemStore();
const rows = computed(() => {
  const s = system.status;
  if (!s) return [];
  return [
    { label: 'certdeck version', value: s.appVersion },
    { label: 'Mode', value: s.mode === 'in-cluster' ? 'In-cluster' : 'Local (kubeconfig)' },
    { label: 'Authentication', value: s.authEnabled ? 'Enabled' : 'Disabled' },
    {
      label: 'cert-manager',
      value: s.certManager.installed
        ? `Installed${s.certManager.version ? ` (${s.certManager.version})` : ''}`
        : 'Not installed',
    },
    { label: 'Last check', value: formatDateTime(s.certManager.checkedAt) },
    { label: 'Cluster resource namespace', value: s.clusterResourceNamespace },
    { label: 'Expiry warning', value: `${s.expiryWarningDays} days` },
  ];
});
</script>

<template>
  <v-container>
    <PageHeader title="About / System" subtitle="Runtime information of this certdeck instance">
      <v-btn
        variant="tonal"
        prepend-icon="mdi-refresh"
        :loading="system.rechecking"
        @click="system.recheck()"
        >Re-check cert-manager</v-btn
      >
    </PageHeader>
    <ErrorAlert v-if="system.error" :error="system.error" class="mb-4" />
    <v-card border max-width="720">
      <v-table density="comfortable">
        <tbody>
          <tr v-for="r in rows" :key="r.label">
            <th class="text-medium-emphasis font-weight-medium" style="width: 40%">
              {{ r.label }}
            </th>
            <td>{{ r.value }}</td>
          </tr>
        </tbody>
      </v-table>
    </v-card>
  </v-container>
</template>
