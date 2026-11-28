<script setup lang="ts">
import { computed, ref } from 'vue';
import { useRouter } from 'vue-router';
import { ChallengeDetailSchema } from '@certdeck/shared';
import { apiVoid } from '../api/client.js';
import ConfirmDeleteDialog from '../components/ConfirmDeleteDialog.vue';
import DetailPage from '../components/detail/DetailPage.vue';
import InfoRows from '../components/detail/InfoRows.vue';
import MetadataCard from '../components/detail/MetadataCard.vue';
import RelatedCard from '../components/detail/RelatedCard.vue';
import StatusChip from '../components/StatusChip.vue';
import { useResourceDetail } from '../composables/resource-detail.js';

/** FR-ACME-1: challenge detail. */
const props = defineProps<{ ns: string; name: string }>();
const { data, error, loading, refresh } = useResourceDetail(
  () => `acme/challenges/${props.ns}/${props.name}`,
  ChallengeDetailSchema,
);
const s = computed(() => data.value?.summary);
const router = useRouter();
const deleting = ref(false);
const remove = () => apiVoid('DELETE', `acme/challenges/${props.ns}/${props.name}`);
const rows = computed(() => [
  { label: 'State', slot: 'state' },
  { label: 'Reason', value: s.value?.reason ?? null },
  { label: 'DNS name', value: s.value?.dnsName ?? null },
  { label: 'Type', value: s.value?.type ?? null },
  { label: 'Solver', value: s.value?.solver ?? null },
  { label: 'Presented', value: s.value?.presented ? 'yes' : 'no' },
  { label: 'Processing', value: s.value?.processing ? 'yes' : 'no' },
  { label: 'URL', value: s.value?.url ?? null },
]);
</script>

<template>
  <DetailPage
    kind="Challenge"
    :name="name"
    :namespace="ns"
    :back="{ to: { name: 'challenges' }, label: 'ACME Challenges' }"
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
          <v-card-title class="text-title-medium">Challenge</v-card-title>
          <InfoRows :rows="rows">
            <template #state><StatusChip :status="s?.state ?? 'pending'" /></template>
          </InfoRows>
        </v-card>
      </v-col>
      <v-col cols="12" lg="6">
        <RelatedCard :items="data.related" class="mb-4" />
        <MetadataCard :object="data.object" />
      </v-col>
    </v-row>
    <ConfirmDeleteDialog
      v-model="deleting"
      kind="Challenge"
      :name="name"
      :namespace="ns"
      :action="remove"
      @deleted="router.push({ name: 'challenges' })"
    >
      <p class="text-body-small text-medium-emphasis">
        cert-manager creates a new challenge on its next attempt (FR-ACME-2).
      </p>
    </ConfirmDeleteDialog>
  </DetailPage>
</template>
