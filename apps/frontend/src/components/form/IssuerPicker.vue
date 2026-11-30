<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { IssuerListSchema, type IssuerSummary } from '@certdeck/shared';
import { getJson } from '../../api/client.js';

/** FR-CERT-3: pick an Issuer of the namespace or a ClusterIssuer. */
const props = defineProps<{
  namespace: string;
  errorMessages?: string | string[];
  label?: string;
  onlyCA?: boolean;
}>();
const model = defineModel<{ name: string; kind: string; group: string }>({ required: true });
const issuers = ref<IssuerSummary[]>([]);
const clusterIssuers = ref<IssuerSummary[]>([]);
const loading = ref(false);

// The namespace changes while the user types it; only the newest request may set the lists,
// otherwise a slow earlier response would show the issuers of another namespace.
let seq = 0;
async function load(): Promise<void> {
  const mine = ++seq;
  loading.value = true;
  try {
    const [ns, cl] = await Promise.all([
      props.namespace
        ? getJson(`issuers?namespace=${encodeURIComponent(props.namespace)}`, IssuerListSchema)
        : Promise.resolve({ items: [] }),
      getJson('clusterissuers', IssuerListSchema),
    ]);
    if (mine !== seq) return;
    issuers.value = ns.items;
    clusterIssuers.value = cl.items;
  } catch {
    // The picker stays usable with what it has; the form's server validation reports problems.
    if (mine === seq) issuers.value = [];
  } finally {
    if (mine === seq) loading.value = false;
  }
}
watch(
  () => props.namespace,
  () => void load(),
  { immediate: true },
);

const items = computed(() =>
  [...clusterIssuers.value, ...issuers.value]
    .filter((i) => !props.onlyCA || i.type === 'CA')
    .map((i) => ({
      title: i.name,
      value: `${i.kind}/${i.name}`,
      subtitle: `${i.kind} · ${i.type}${i.ready === 'Ready' ? '' : ' · not ready'}`,
    })),
);
const selected = computed({
  get: () => (model.value.name ? `${model.value.kind}/${model.value.name}` : null),
  set: (v: string | null) => {
    if (!v) return;
    const [kind, ...rest] = v.split('/');
    model.value = { name: rest.join('/'), kind: kind!, group: 'cert-manager.io' };
  },
});
</script>

<template>
  <v-autocomplete
    v-model="selected"
    :items="items"
    :label="label ?? 'Issuer'"
    :loading="loading"
    :error-messages="errorMessages"
    item-title="title"
    item-value="value"
    no-data-text="No issuers found"
  >
    <template #item="{ props: p, item }">
      <v-list-item v-bind="p" :subtitle="item.subtitle" />
    </template>
  </v-autocomplete>
</template>
