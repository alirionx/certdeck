<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { ImportResultSchema, type ImportResult } from '@certdeck/shared';
import { api } from '../api/client.js';
import CertificateInfoCard from '../components/detail/CertificateInfoCard.vue';
import ErrorAlert from '../components/ErrorAlert.vue';
import PemInput from '../components/form/PemInput.vue';
import PageHeader from '../components/PageHeader.vue';
import { resourceRoute } from '../composables/links.js';
import { useNamespacesStore } from '../stores/namespaces.js';
import { useSystemStore } from '../stores/system.js';

/**
 * §6.2 import of a CA (FR-IMP-1) or a certificate (FR-IMP-2). Step 1 analyses on the server
 * (dry run), step 2 writes after the user confirmed every warning.
 */
const props = defineProps<{ kind: 'ca' | 'certificate' }>();
const isCA = computed(() => props.kind === 'ca');
const router = useRouter();
const namespaces = useNamespacesStore();
const system = useSystemStore();
const crn = computed(() => system.status?.clusterResourceNamespace ?? 'cert-manager');

const namespace = ref(namespaces.selected[0] ?? 'default');
const name = ref('');
const certificate = ref('');
const chain = ref('');
const privateKey = ref('');
const passphrase = ref('');
const issuerKind = ref<'' | 'Issuer' | 'ClusterIssuer'>(isCA.value ? 'ClusterIssuer' : '');
const issuerName = ref('');
const confirmed = ref<string[]>([]);
const analysis = ref<ImportResult | null>(null);
const done = ref<ImportResult | null>(null);
const busy = ref<'analyze' | 'import' | null>(null);
const error = ref<unknown>(null);

onMounted(() => {
  if (!namespaces.available.length) void namespaces.load();
});
// FR-ISS-5: a ClusterIssuer reads its secret from the cluster resource namespace.
watch(
  issuerKind,
  (k) => {
    if (k === 'ClusterIssuer') namespace.value = crn.value;
  },
  { immediate: true },
);
watch([namespace, name, certificate, chain, privateKey, passphrase, issuerKind, issuerName], () => {
  analysis.value = null;
  confirmed.value = [];
});

function formData(dryRun: boolean): FormData {
  const fd = new FormData();
  fd.set('namespace', namespace.value);
  fd.set('name', name.value);
  fd.set('certificate', certificate.value);
  fd.set('chain', chain.value);
  fd.set('privateKey', privateKey.value);
  fd.set('passphrase', passphrase.value);
  fd.set('dryRun', String(dryRun));
  fd.set('confirm', confirmed.value.join(','));
  if (isCA.value && issuerKind.value) {
    fd.set('issuerKind', issuerKind.value);
    fd.set('issuerName', issuerName.value || name.value);
  }
  return fd;
}

async function run(dryRun: boolean): Promise<void> {
  busy.value = dryRun ? 'analyze' : 'import';
  error.value = null;
  try {
    const r = await api('POST', `import/${props.kind}`, ImportResultSchema, formData(dryRun));
    if (dryRun) analysis.value = r;
    else if (r.secret.written) done.value = r;
    else analysis.value = r;
  } catch (err) {
    error.value = err;
  } finally {
    busy.value = null;
  }
}

// Warnings that block the import until confirmed (FR-IMP-1, FR-IMP-5).
const needsConfirm = computed(
  () =>
    analysis.value?.warnings.filter(
      (w) => w.code !== 'CHAIN_ORDER' && w.code !== 'NOT_YET_VALID',
    ) ?? [],
);
const allConfirmed = computed(() =>
  needsConfirm.value.every((w) => confirmed.value.includes(w.code)),
);
const canAnalyze = computed(
  () =>
    !!name.value && !!namespace.value && !!certificate.value && (!isCA.value || !!privateKey.value),
);
</script>

<template>
  <v-container>
    <router-link
      :to="{ name: isCA ? 'cas' : 'imported' }"
      class="text-body-medium d-inline-flex align-center mb-2"
      style="text-decoration: none"
      ><v-icon icon="mdi-arrow-left" size="small" class="mr-1" />{{
        isCA ? 'CAs' : 'Imported Certificates'
      }}</router-link
    >
    <PageHeader
      :title="isCA ? 'Import CA' : 'Import certificate'"
      :subtitle="
        isCA
          ? 'Store an existing CA key pair as TLS secret and optionally create a CA issuer for it'
          : 'Store an existing certificate (with or without key) as secret'
      "
    >
      <v-btn variant="text" :to="{ name: isCA ? 'import-certificate' : 'import-ca' }">{{
        isCA ? 'Import a certificate instead' : 'Import a CA instead'
      }}</v-btn>
    </PageHeader>

    <v-alert
      v-if="done"
      type="success"
      variant="tonal"
      class="mb-4"
      data-testid="import-done"
      title="Imported"
    >
      Secret {{ done.secret.namespace }}/{{ done.secret.name }} ({{ done.secret.type }}) was
      written.
      <template v-if="done.issuer?.written">
        {{ done.issuer.kind }} {{ done.issuer.name }} was created.</template
      >
      <div class="d-flex ga-2 mt-3">
        <v-btn
          variant="flat"
          color="success"
          :to="{
            name: 'imported-detail',
            params: { ns: done.secret.namespace, name: done.secret.name },
          }"
          >Open import</v-btn
        >
        <v-btn
          v-if="done.issuer?.written"
          variant="tonal"
          :to="
            resourceRoute(
              done.issuer.kind,
              done.issuer.name,
              done.issuer.kind === 'Issuer' ? done.secret.namespace : undefined,
            )!
          "
          >Open issuer</v-btn
        >
        <v-btn variant="text" @click="router.go(0)">Import another</v-btn>
      </div>
    </v-alert>

    <v-row v-else>
      <v-col cols="12" lg="7">
        <v-card border class="mb-4">
          <v-card-title class="text-title-medium">Target secret</v-card-title>
          <v-card-text>
            <v-row density="compact">
              <v-col cols="12" md="6">
                <v-autocomplete
                  v-model="namespace"
                  :items="namespaces.available"
                  label="Namespace"
                  :disabled="issuerKind === 'ClusterIssuer'"
                />
              </v-col>
              <v-col cols="12" md="6"><v-text-field v-model="name" label="Secret name" /></v-col>
            </v-row>
            <template v-if="isCA">
              <v-radio-group v-model="issuerKind" inline hide-details class="mt-2">
                <v-radio value="ClusterIssuer" label="Create a ClusterIssuer" />
                <v-radio value="Issuer" label="Create an Issuer" />
                <v-radio value="" label="Secret only" />
              </v-radio-group>
              <v-text-field
                v-if="issuerKind"
                v-model="issuerName"
                label="Issuer name"
                :placeholder="name || 'same as the secret'"
                class="mt-3"
              />
              <p
                v-if="issuerKind === 'ClusterIssuer'"
                class="text-body-small text-medium-emphasis mt-2"
              >
                ClusterIssuer secrets live in the cluster resource namespace ({{ crn }}).
              </p>
            </template>
          </v-card-text>
        </v-card>
        <v-card border>
          <v-card-title class="text-title-medium">Key material (PEM)</v-card-title>
          <v-card-text class="d-flex flex-column ga-4">
            <PemInput v-model="certificate" :label="isCA ? 'CA certificate' : 'Certificate'" />
            <PemInput
              v-model="chain"
              label="Chain (optional)"
              hint="Intermediates and root, in order"
            />
            <PemInput
              v-model="privateKey"
              :label="isCA ? 'Private key' : 'Private key (optional)'"
              secret
              hint="PKCS#1, PKCS#8 or SEC1; never shown again"
            />
            <v-text-field
              v-model="passphrase"
              label="Passphrase (encrypted keys only)"
              type="password"
              autocomplete="off"
            />
          </v-card-text>
        </v-card>
      </v-col>

      <v-col cols="12" lg="5">
        <div class="sticky">
          <v-card border>
            <v-card-title class="text-title-medium">Check and import</v-card-title>
            <v-card-text>
              <ErrorAlert v-if="error" :error="error" class="mb-3" />
              <template v-if="analysis">
                <v-alert
                  v-if="analysis.keyMatches"
                  type="success"
                  variant="tonal"
                  density="compact"
                  class="mb-2"
                  >The private key matches the certificate.</v-alert
                >
                <v-alert
                  v-else-if="!analysis.hasPrivateKey"
                  type="info"
                  variant="tonal"
                  density="compact"
                  class="mb-2"
                  >No key: imported as trust secret (ca.crt only, type Opaque).</v-alert
                >
                <v-alert
                  v-for="w in analysis.warnings"
                  :key="w.code"
                  type="warning"
                  variant="tonal"
                  density="compact"
                  class="mb-2"
                >
                  {{ w.message }}
                  <v-checkbox
                    v-if="needsConfirm.some((n) => n.code === w.code)"
                    v-model="confirmed"
                    :value="w.code"
                    :label="
                      w.code === 'SECRET_EXISTS' ? 'Overwrite the existing secret' : 'Import anyway'
                    "
                    hide-details
                    density="compact"
                  />
                </v-alert>
                <CertificateInfoCard
                  :cert="analysis.certificate"
                  title="Certificate"
                  class="mb-2"
                />
                <p v-if="analysis.chain.length" class="text-body-small text-medium-emphasis">
                  Chain: {{ analysis.chain.map((c) => c.commonName ?? c.subject).join(' → ') }}
                </p>
              </template>
              <p v-else class="text-body-medium text-medium-emphasis">
                Check validates the certificate, the key match, the chain and the expiry on the
                server. Nothing is written yet.
              </p>
            </v-card-text>
            <v-card-actions>
              <v-spacer />
              <v-btn
                variant="tonal"
                :disabled="!canAnalyze"
                :loading="busy === 'analyze'"
                data-testid="import-check"
                @click="run(true)"
                >Check</v-btn
              >
              <v-btn
                color="primary"
                variant="flat"
                :disabled="!analysis || !allConfirmed"
                :loading="busy === 'import'"
                data-testid="import-submit"
                @click="run(false)"
                >Import</v-btn
              >
            </v-card-actions>
          </v-card>
        </div>
      </v-col>
    </v-row>
  </v-container>
</template>

<style scoped>
.sticky {
  position: sticky;
  top: 80px;
}
</style>
