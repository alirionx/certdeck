<script setup lang="ts">
import { computed, ref } from 'vue';
import { useRouter } from 'vue-router';
import { OrderDetailSchema } from '@certdeck/shared';
import { apiVoid } from '../api/client.js';
import ConfirmDeleteDialog from '../components/ConfirmDeleteDialog.vue';
import DetailPage from '../components/detail/DetailPage.vue';
import InfoRows from '../components/detail/InfoRows.vue';
import MetadataCard from '../components/detail/MetadataCard.vue';
import RelatedCard from '../components/detail/RelatedCard.vue';
import StatusChip from '../components/StatusChip.vue';
import { resourceRoute } from '../composables/links.js';
import { useResourceDetail } from '../composables/resource-detail.js';

/** FR-ACME-1: order detail with its challenges. */
const props = defineProps<{ ns: string; name: string }>();
const { data, error, loading, refresh } = useResourceDetail(
  () => `acme/orders/${props.ns}/${props.name}`,
  OrderDetailSchema,
);
const s = computed(() => data.value?.summary);
const router = useRouter();
const deleting = ref(false);
const remove = () => apiVoid('DELETE', `acme/orders/${props.ns}/${props.name}`);
const rows = computed(() => [
  { label: 'State', slot: 'state' },
  { label: 'Reason', value: s.value?.reason ?? null },
  { label: 'URL', value: s.value?.url ?? null },
  { label: 'DNS names', value: s.value?.dnsNames.join(', ') || null },
  { label: 'Issuer', value: s.value ? `${s.value.issuerRef.kind}/${s.value.issuerRef.name}` : '' },
]);
</script>

<template>
  <DetailPage
    kind="Order"
    :name="name"
    :namespace="ns"
    :back="{ to: { name: 'orders' }, label: 'ACME Orders' }"
    :object="data?.object"
    :error="error"
    :loading="loading"
    @refresh="refresh"
  >
    <template #actions>
      <v-btn
        variant="tonal"
        color="error"
        prepend-icon="mdi-delete-outline"
        title="Delete to force cert-manager to retry"
        @click="deleting = true"
        >Delete</v-btn
      >
    </template>
    <v-row v-if="data">
      <v-col cols="12" lg="6">
        <v-card border class="mb-4">
          <v-card-title class="text-title-medium">Order</v-card-title>
          <InfoRows :rows="rows">
            <template #state><StatusChip :status="s?.state ?? 'pending'" /></template>
          </InfoRows>
        </v-card>
        <RelatedCard :items="data.related" class="mb-4" />
        <MetadataCard :object="data.object" />
      </v-col>
      <v-col cols="12" lg="6">
        <v-card border>
          <v-card-title class="text-title-medium">Challenges</v-card-title>
          <v-list v-if="data.challenges.length" density="compact">
            <v-list-item
              v-for="c in data.challenges"
              :key="c.name"
              :to="resourceRoute('Challenge', c.name, c.namespace)"
            >
              <v-list-item-title>{{ c.dnsName }} · {{ c.solver ?? c.type }}</v-list-item-title>
              <v-list-item-subtitle>{{ c.reason ?? c.name }}</v-list-item-subtitle>
              <template #append
                ><StatusChip :status="c.state ?? 'pending'" size="x-small"
              /></template>
            </v-list-item>
          </v-list>
          <v-card-text v-else class="text-medium-emphasis">No challenges.</v-card-text>
        </v-card>
      </v-col>
    </v-row>
    <ConfirmDeleteDialog
      v-model="deleting"
      kind="Order"
      :name="name"
      :namespace="ns"
      :action="remove"
      @deleted="router.push({ name: 'orders' })"
    >
      <p class="text-body-small text-medium-emphasis">
        cert-manager creates a new order on its next attempt (FR-ACME-2).
      </p>
    </ConfirmDeleteDialog>
  </DetailPage>
</template>
