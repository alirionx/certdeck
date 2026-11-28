<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { parse, stringify } from 'yaml';
import type { SolverForm, SolverType } from '@certdeck/shared';
import ListField from './ListField.vue';
import SecretPicker from './SecretPicker.vue';

/** One ACME solver (FR-ISS-3): HTTP-01 Ingress/Gateway, common DNS-01 providers, or YAML. */
const props = defineProps<{ secretNamespace: string; index: number }>();
const model = defineModel<SolverForm>({ required: true });
defineEmits<{ remove: [] }>();

const TYPES: { title: string; value: SolverType }[] = [
  { title: 'HTTP-01 via Ingress', value: 'http01-ingress' },
  { title: 'HTTP-01 via Gateway API', value: 'http01-gateway' },
  { title: 'DNS-01 Cloudflare', value: 'dns01-cloudflare' },
  { title: 'DNS-01 Route53', value: 'dns01-route53' },
  { title: 'DNS-01 Azure DNS', value: 'dns01-azuredns' },
  { title: 'DNS-01 Google Cloud DNS', value: 'dns01-clouddns' },
  { title: 'DNS-01 RFC2136', value: 'dns01-rfc2136' },
  { title: 'Webhook / other (YAML)', value: 'other' },
];

const emptySelector = () => ({ dnsZones: [], dnsNames: [] });
const ref0 = () => ({ name: '', key: '' });
function blank(type: SolverType): SolverForm {
  switch (type) {
    case 'http01-ingress':
      return { type, ingressClassName: '', selector: emptySelector() };
    case 'http01-gateway':
      return {
        type,
        parentRefs: [{ name: '', namespace: '', sectionName: '' }],
        selector: emptySelector(),
      };
    case 'dns01-cloudflare':
      return {
        type,
        email: '',
        apiTokenSecretRef: { name: '', key: 'api-token' },
        selector: emptySelector(),
      };
    case 'dns01-route53':
      return {
        type,
        region: '',
        hostedZoneID: '',
        role: '',
        accessKeyIDSecretRef: ref0(),
        secretAccessKeySecretRef: { name: '', key: 'secret-access-key' },
        selector: emptySelector(),
      };
    case 'dns01-azuredns':
      return {
        type,
        subscriptionID: '',
        resourceGroupName: '',
        hostedZoneName: '',
        environment: '',
        managedIdentityClientID: '',
        clientID: '',
        tenantID: '',
        clientSecretSecretRef: ref0(),
        selector: emptySelector(),
      };
    case 'dns01-clouddns':
      return {
        type,
        project: '',
        serviceAccountSecretRef: { name: '', key: 'key.json' },
        selector: emptySelector(),
      };
    case 'dns01-rfc2136':
      return {
        type,
        nameserver: '',
        tsigKeyName: '',
        tsigAlgorithm: 'HMACSHA512',
        tsigSecretSecretRef: { name: '', key: 'tsig-secret' },
        selector: emptySelector(),
      };
    case 'other':
      return {
        type,
        solver: {
          dns01: { webhook: { groupName: 'acme.example.com', solverName: 'example', config: {} } },
        },
      };
  }
}

const type = computed({
  get: () => model.value.type,
  set: (t: SolverType) => (model.value = blank(t)),
});
// The model is a discriminated union; the template narrows on `m.type`.
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- narrowing in templates is not supported by vue-tsc
const m = computed<any>(() => model.value);

// "other": edit the solver as YAML.
const yamlText = ref('');
const yamlError = ref('');
watch(
  () => model.value,
  (v) => {
    if (v.type === 'other') {
      const current = (() => {
        try {
          return JSON.stringify(parse(yamlText.value));
        } catch {
          return '';
        }
      })();
      if (current !== JSON.stringify(v.solver)) yamlText.value = stringify(v.solver);
    }
  },
  { immediate: true, deep: true },
);
function onYaml(text: string): void {
  yamlText.value = text;
  try {
    const v: unknown = parse(text);
    if (!v || typeof v !== 'object' || Array.isArray(v))
      throw new Error('The solver must be a YAML object');
    yamlError.value = '';
    model.value = { type: 'other', solver: v as Record<string, unknown> };
  } catch (err) {
    yamlError.value = (err as Error).message;
  }
}
void props;
</script>

<template>
  <v-card border class="mb-3">
    <v-card-title class="d-flex align-center text-title-small">
      Solver {{ index + 1 }}
      <v-spacer />
      <v-btn
        icon="mdi-delete-outline"
        variant="text"
        size="small"
        aria-label="Remove solver"
        @click="$emit('remove')"
      />
    </v-card-title>
    <v-card-text>
      <v-select v-model="type" :items="TYPES" label="Solver type" class="mb-3" />

      <template v-if="m.type === 'http01-ingress'">
        <v-text-field v-model="m.ingressClassName" label="Ingress class name" placeholder="nginx" />
      </template>

      <template v-else-if="m.type === 'http01-gateway'">
        <div v-for="(p, i) in m.parentRefs" :key="i" class="d-flex ga-2 mb-2">
          <v-text-field v-model="p.name" label="Gateway name" />
          <v-text-field v-model="p.namespace" label="Gateway namespace" />
          <v-text-field v-model="p.sectionName" label="Listener (sectionName)" />
          <v-btn
            icon="mdi-close"
            variant="text"
            size="small"
            aria-label="Remove parent reference"
            :disabled="m.parentRefs.length < 2"
            @click="m.parentRefs.splice(i, 1)"
          />
        </div>
        <v-btn
          size="small"
          variant="text"
          prepend-icon="mdi-plus"
          @click="m.parentRefs.push({ name: '', namespace: '', sectionName: '' })"
          >Parent reference</v-btn
        >
      </template>

      <template v-else-if="m.type === 'dns01-cloudflare'">
        <v-text-field v-model="m.email" label="Cloudflare account email (optional)" class="mb-3" />
        <div class="d-flex ga-2">
          <SecretPicker
            v-model="m.apiTokenSecretRef.name"
            :namespace="secretNamespace"
            label="API token secret"
            :create-key="m.apiTokenSecretRef.key"
            class="flex-grow-1"
          />
          <v-text-field v-model="m.apiTokenSecretRef.key" label="Key" style="max-width: 10rem" />
        </div>
      </template>

      <template v-else-if="m.type === 'dns01-route53'">
        <v-row density="compact">
          <v-col cols="12" md="4"><v-text-field v-model="m.region" label="Region" /></v-col>
          <v-col cols="12" md="4"
            ><v-text-field v-model="m.hostedZoneID" label="Hosted zone ID (optional)"
          /></v-col>
          <v-col cols="12" md="4"
            ><v-text-field v-model="m.role" label="IAM role ARN (optional)"
          /></v-col>
        </v-row>
        <p class="text-body-small text-medium-emphasis my-2">
          Leave the key secrets empty to use ambient credentials (IRSA / instance profile).
        </p>
        <div class="d-flex ga-2 mb-2">
          <SecretPicker
            v-model="m.accessKeyIDSecretRef.name"
            :namespace="secretNamespace"
            label="Access key ID secret"
            :create-key="m.accessKeyIDSecretRef.key || 'access-key-id'"
            class="flex-grow-1"
          />
          <v-text-field v-model="m.accessKeyIDSecretRef.key" label="Key" style="max-width: 10rem" />
        </div>
        <div class="d-flex ga-2">
          <SecretPicker
            v-model="m.secretAccessKeySecretRef.name"
            :namespace="secretNamespace"
            label="Secret access key secret"
            :create-key="m.secretAccessKeySecretRef.key"
            class="flex-grow-1"
          />
          <v-text-field
            v-model="m.secretAccessKeySecretRef.key"
            label="Key"
            style="max-width: 10rem"
          />
        </div>
      </template>

      <template v-else-if="m.type === 'dns01-azuredns'">
        <v-row density="compact">
          <v-col cols="12" md="6"
            ><v-text-field v-model="m.subscriptionID" label="Subscription ID"
          /></v-col>
          <v-col cols="12" md="6"
            ><v-text-field v-model="m.resourceGroupName" label="Resource group"
          /></v-col>
          <v-col cols="12" md="6"
            ><v-text-field v-model="m.hostedZoneName" label="Hosted zone name"
          /></v-col>
          <v-col cols="12" md="6"
            ><v-text-field
              v-model="m.environment"
              label="Environment (optional)"
              placeholder="AzurePublicCloud"
          /></v-col>
          <v-col cols="12" md="6"
            ><v-text-field v-model="m.managedIdentityClientID" label="Managed identity client ID"
          /></v-col>
        </v-row>
        <p class="text-body-small text-medium-emphasis my-2">Or a service principal:</p>
        <v-row density="compact">
          <v-col cols="12" md="6"><v-text-field v-model="m.clientID" label="Client ID" /></v-col>
          <v-col cols="12" md="6"><v-text-field v-model="m.tenantID" label="Tenant ID" /></v-col>
        </v-row>
        <div class="d-flex ga-2 mt-2">
          <SecretPicker
            v-model="m.clientSecretSecretRef.name"
            :namespace="secretNamespace"
            label="Client secret"
            :create-key="m.clientSecretSecretRef.key || 'client-secret'"
            class="flex-grow-1"
          />
          <v-text-field
            v-model="m.clientSecretSecretRef.key"
            label="Key"
            style="max-width: 10rem"
          />
        </div>
      </template>

      <template v-else-if="m.type === 'dns01-clouddns'">
        <v-text-field v-model="m.project" label="GCP project" class="mb-3" />
        <div class="d-flex ga-2">
          <SecretPicker
            v-model="m.serviceAccountSecretRef.name"
            :namespace="secretNamespace"
            label="Service account key secret (optional)"
            :create-key="m.serviceAccountSecretRef.key"
            class="flex-grow-1"
          />
          <v-text-field
            v-model="m.serviceAccountSecretRef.key"
            label="Key"
            style="max-width: 10rem"
          />
        </div>
      </template>

      <template v-else-if="m.type === 'dns01-rfc2136'">
        <v-row density="compact">
          <v-col cols="12" md="6"
            ><v-text-field v-model="m.nameserver" label="Nameserver (host:port)"
          /></v-col>
          <v-col cols="12" md="3"
            ><v-text-field v-model="m.tsigKeyName" label="TSIG key name"
          /></v-col>
          <v-col cols="12" md="3">
            <v-select
              v-model="m.tsigAlgorithm"
              :items="['HMACMD5', 'HMACSHA1', 'HMACSHA256', 'HMACSHA512']"
              label="TSIG algorithm"
            />
          </v-col>
        </v-row>
        <div class="d-flex ga-2 mt-2">
          <SecretPicker
            v-model="m.tsigSecretSecretRef.name"
            :namespace="secretNamespace"
            label="TSIG secret"
            :create-key="m.tsigSecretSecretRef.key"
            class="flex-grow-1"
          />
          <v-text-field v-model="m.tsigSecretSecretRef.key" label="Key" style="max-width: 10rem" />
        </div>
      </template>

      <template v-else-if="m.type === 'other'">
        <v-textarea
          :model-value="yamlText"
          label="Solver (YAML)"
          rows="8"
          class="mono"
          :error-messages="yamlError"
          @update:model-value="onYaml"
        />
      </template>

      <template v-if="m.type !== 'other' && m.selector">
        <div class="text-body-medium mt-4 mb-2">Selector (optional): use this solver only for</div>
        <v-row density="compact">
          <v-col cols="12" md="6"
            ><ListField v-model="m.selector.dnsZones" label="DNS zones"
          /></v-col>
          <v-col cols="12" md="6"
            ><ListField v-model="m.selector.dnsNames" label="DNS names"
          /></v-col>
        </v-row>
      </template>
    </v-card-text>
  </v-card>
</template>
