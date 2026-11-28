<script setup lang="ts">
import { computed, ref } from 'vue';
import { useRouter } from 'vue-router';
import { ImportedDetailSchema } from '@certdeck/shared';
import { apiVoid } from '../api/client.js';
import ConfirmDeleteDialog from '../components/ConfirmDeleteDialog.vue';
import ChainCard from '../components/detail/ChainCard.vue';
import ErrorAlert from '../components/ErrorAlert.vue';
import ExportDialog from '../components/ExportDialog.vue';
import StatusChip from '../components/StatusChip.vue';
import { resourceRoute } from '../composables/links.js';
import { useResourceDetail } from '../composables/resource-detail.js';

/** FR-IMP-4 detail (parsed as FR-CERT-2), export and delete. */
const props = defineProps<{ ns: string; name: string }>();
const router = useRouter();
const { data, error, loading, refresh } = useResourceDetail(
  () => `imported/${props.ns}/${props.name}`,
  ImportedDetailSchema,
);
const exporting = ref(false);
const deleting = ref(false);
const isCA = computed(() => data.value?.summary.isCA ?? false);
const remove = () => apiVoid('DELETE', `imported/${props.ns}/${props.name}`);
</script>

<template>
  <v-container>
    <router-link
      :to="{ name: 'imported' }"
      class="text-body-medium d-inline-flex align-center mb-2"
      style="text-decoration: none"
      ><v-icon icon="mdi-arrow-left" size="small" class="mr-1" />Imported Certificates</router-link
    >
    <div class="d-flex align-center flex-wrap ga-3 mb-4">
      <div>
        <div class="text-label-medium text-medium-emphasis">
          Imported {{ isCA ? 'CA' : 'certificate' }}
        </div>
        <h1 class="page-title">{{ name }}</h1>
        <p class="text-body-medium text-medium-emphasis mt-1">Secret in namespace {{ ns }}</p>
      </div>
      <v-spacer />
      <v-btn
        variant="tonal"
        prepend-icon="mdi-download"
        :disabled="!data?.secret.certificates"
        @click="exporting = true"
        >Export</v-btn
      >
      <v-btn
        variant="tonal"
        color="error"
        prepend-icon="mdi-delete-outline"
        @click="deleting = true"
        >Delete</v-btn
      >
      <v-btn
        variant="text"
        icon="mdi-refresh"
        :loading="loading"
        aria-label="Refresh"
        @click="refresh"
      />
    </div>
    <ErrorAlert v-if="error" :error="error" class="mb-4" />
    <v-row v-if="data">
      <v-col cols="12" lg="7">
        <ChainCard v-if="data.secret.certificates" :chain="data.secret.certificates" />
        <v-alert v-else type="warning" variant="tonal">{{
          data.secret.error ?? 'The secret contains no certificate.'
        }}</v-alert>
      </v-col>
      <v-col cols="12" lg="5">
        <v-card border>
          <v-card-title class="text-title-medium">Issuers using this secret</v-card-title>
          <v-list v-if="data.issuers.length" density="compact">
            <v-list-item
              v-for="i in data.issuers"
              :key="`${i.kind}/${i.name}`"
              :to="resourceRoute(i.kind, i.name, i.namespace)"
            >
              <v-list-item-title>{{ i.kind }} {{ i.name }}</v-list-item-title>
              <template #append><StatusChip :status="i.ready" size="x-small" /></template>
            </v-list-item>
          </v-list>
          <v-card-text v-else class="text-medium-emphasis">None.</v-card-text>
        </v-card>
      </v-col>
    </v-row>
    <ExportDialog
      v-model="exporting"
      :path="`imported/${ns}/${name}`"
      :name="name"
      :is-ca="isCA"
      :has-key="data?.summary.hasKey"
    />
    <ConfirmDeleteDialog
      v-model="deleting"
      kind="imported secret"
      :name="name"
      :namespace="ns"
      :require-typing="isCA"
      :action="remove"
      @deleted="router.push({ name: 'imported' })"
    >
      <p v-if="data?.issuers.length" class="text-body-medium">
        {{ data.issuers.length }} issuer(s) use this secret and will stop working.
      </p>
    </ConfirmDeleteDialog>
  </v-container>
</template>
