<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { stringify } from 'yaml';
import {
  CA_DEFAULT_DURATION,
  CA_KEY_OPTIONS,
  CaWizardFormSchema,
  CertificateDetailSchema,
  CreateCaResultSchema,
  IssuerDetailSchema,
  buildCaObjects,
  type CaWizardForm,
  type CreateCaResult,
} from '@certdeck/shared';
import { api, getJson } from '../api/client.js';
import ErrorAlert from '../components/ErrorAlert.vue';
import IssuerPicker from '../components/form/IssuerPicker.vue';
import PageHeader from '../components/PageHeader.vue';
import StatusChip from '../components/StatusChip.vue';
import YamlViewer from '../components/YamlViewer.vue';
import { useFormErrors } from '../composables/form-errors.js';
import { useNamespacesStore } from '../stores/namespaces.js';
import { useSystemStore } from '../stores/system.js';

/** §5 CA wizard: scope, type, subject and key, review (editable YAML), then progress (FR-CA-5). */
const route = useRoute();
const namespaces = useNamespacesStore();
const system = useSystemStore();
const crn = computed(() => system.status?.clusterResourceNamespace ?? 'cert-manager');
const step = ref(1);

const form = ref<CaWizardForm>({
  scope: route.query.scope === 'namespaced' ? 'namespaced' : 'cluster',
  namespace:
    typeof route.query.namespace === 'string'
      ? route.query.namespace
      : (namespaces.selected[0] ?? 'default'),
  type: 'root',
  name: '',
  commonName: '',
  organization: '',
  organizationalUnit: '',
  country: '',
  locality: '',
  key: 'ECDSA-256',
  renewBefore: '',
});
const parentRef = ref({ name: '', kind: 'ClusterIssuer', group: 'cert-manager.io' });
watch(parentRef, (p) => {
  form.value.parent = p.name
    ? { kind: p.kind as 'Issuer' | 'ClusterIssuer', name: p.name }
    : undefined;
});
const touched = ref(false);
const { errors, valid } = useFormErrors(CaWizardFormSchema, form, touched);
const duration = computed({
  get: () => form.value.duration ?? '',
  set: (v: string) => {
    form.value.duration = v || undefined;
  },
});

onMounted(() => {
  if (!namespaces.available.length) void namespaces.load();
});

const KEYS = Object.keys(CA_KEY_OPTIONS).map((k) => ({
  title:
    k === 'ECDSA-256'
      ? 'ECDSA P-256 (recommended)'
      : k === 'ECDSA-384'
        ? 'ECDSA P-384'
        : k.replace('-', ' '),
  value: k,
}));

const yaml = ref('');
function toReview(): void {
  touched.value = true;
  if (!valid.value) return;
  yaml.value = buildCaObjects(form.value, crn.value)
    .objects.map((o) => stringify(o, { lineWidth: 0 }))
    .join('---\n');
  step.value = 4;
}

// Steps 1-3 each check their own fields before moving on.
const stepFields: Record<number, string[]> = {
  1: ['namespace'],
  2: ['parent'],
  3: ['name', 'commonName', 'country', 'duration', 'renewBefore'],
};
function next(): void {
  touched.value = true;
  if (step.value === 3) return toReview();
  if (stepFields[step.value]!.some((f) => errors.value[f])) return;
  step.value++;
}

const busy = ref<'validate' | 'create' | null>(null);
const error = ref<unknown>(null);
const validated = ref(false);
const result = ref<CreateCaResult | null>(null);
watch(yaml, () => (validated.value = false));

async function submit(dryRun: boolean): Promise<void> {
  busy.value = dryRun ? 'validate' : 'create';
  error.value = null;
  try {
    const r = await api('POST', 'cas', CreateCaResultSchema, {
      name: form.value.name,
      yaml: yaml.value,
      dryRun,
    });
    if (dryRun) validated.value = true;
    else {
      result.value = r;
      step.value = 5;
      startProgress();
    }
  } catch (err) {
    error.value = err;
  } finally {
    busy.value = null;
  }
}

// FR-CA-5: wait for the CA certificate and the issuer to become Ready.
const certState = ref<{ ready: string; reason?: string; message?: string } | null>(null);
const issuerState = ref<{ ready: string; reason?: string; message?: string } | null>(null);
let timer: ReturnType<typeof setInterval> | undefined;
const certNs = computed(() => (form.value.scope === 'cluster' ? crn.value : form.value.namespace));
const scopeParam = computed(() =>
  form.value.scope === 'cluster' ? 'cluster' : form.value.namespace,
);
const finished = computed(
  () => certState.value?.ready === 'Ready' && issuerState.value?.ready === 'Ready',
);
const failed = computed(
  () =>
    (certState.value?.ready === 'NotReady' &&
      !['DoesNotExist', 'InProgress', 'Pending'].includes(certState.value.reason ?? '')) ||
    certState.value?.reason === 'Failed',
);

async function poll(): Promise<void> {
  try {
    const c = await getJson(
      `certificates/${certNs.value}/${form.value.name}-ca`,
      CertificateDetailSchema,
    );
    certState.value = {
      ready: c.summary.ready,
      reason: c.summary.readyReason,
      message: c.summary.readyMessage,
    };
    const i = await getJson(
      form.value.scope === 'cluster'
        ? `clusterissuers/${form.value.name}`
        : `issuers/${form.value.namespace}/${form.value.name}`,
      IssuerDetailSchema,
    );
    issuerState.value = {
      ready: i.summary.ready,
      reason: i.summary.readyReason,
      message: i.summary.readyMessage,
    };
    if (finished.value && timer) clearInterval(timer);
  } catch {
    // Objects may not be visible yet; keep polling.
  }
}
function startProgress(): void {
  void poll();
  timer = setInterval(() => void poll(), 2000);
}
onBeforeUnmount(() => timer && clearInterval(timer));
</script>

<template>
  <v-container>
    <router-link
      :to="{ name: 'cas' }"
      class="text-body-medium d-inline-flex align-center mb-2"
      style="text-decoration: none"
      ><v-icon icon="mdi-arrow-left" size="small" class="mr-1" />CAs</router-link
    >
    <PageHeader
      title="New CA"
      subtitle="cert-manager generates and keeps the CA key; certdeck creates the resources"
    />
    <v-stepper
      v-model="step"
      :items="['Scope', 'Type', 'Subject and key', 'Review', 'Create']"
      hide-actions
      flat
      border
    >
      <template #[`item.1`]>
        <v-radio-group v-model="form.scope">
          <v-radio
            value="cluster"
            label="Cluster-wide: ClusterIssuer, usable from every namespace"
          />
          <v-radio value="namespaced" label="Namespaced: Issuer, usable in one namespace" />
        </v-radio-group>
        <v-autocomplete
          v-if="form.scope === 'namespaced'"
          v-model="form.namespace"
          :items="namespaces.available"
          label="Namespace"
          :error-messages="errors.namespace"
          style="max-width: 24rem"
        />
        <v-alert v-else type="info" variant="tonal" density="compact" class="mt-2">
          The CA certificate and its secret are created in the cluster resource namespace
          <strong>{{ crn }}</strong>.
        </v-alert>
      </template>

      <template #[`item.2`]>
        <v-radio-group v-model="form.type">
          <v-radio value="root" label="Root CA (self-signed)" />
          <v-radio value="intermediate" label="Intermediate CA (signed by an existing CA issuer)" />
        </v-radio-group>
        <IssuerPicker
          v-if="form.type === 'intermediate'"
          v-model="parentRef"
          :namespace="form.scope === 'namespaced' ? (form.namespace ?? '') : ''"
          only-ca
          label="Signing CA issuer"
          :error-messages="errors.parent"
          style="max-width: 32rem"
        />
      </template>

      <template #[`item.3`]>
        <v-row density="compact">
          <v-col cols="12" md="6">
            <v-text-field
              v-model="form.name"
              label="CA name"
              hint="Name of the issuer; the certificate and secret get the suffix -ca"
              persistent-hint
              :error-messages="errors.name"
            />
          </v-col>
          <v-col cols="12" md="6"
            ><v-text-field
              v-model="form.commonName"
              label="Common name"
              :error-messages="errors.commonName"
          /></v-col>
          <v-col cols="12" md="6"
            ><v-text-field v-model="form.organization" label="Organization"
          /></v-col>
          <v-col cols="12" md="6"
            ><v-text-field v-model="form.organizationalUnit" label="Organizational unit"
          /></v-col>
          <v-col cols="12" md="3"
            ><v-text-field
              v-model="form.country"
              label="Country"
              placeholder="DE"
              :error-messages="errors.country"
          /></v-col>
          <v-col cols="12" md="3"><v-text-field v-model="form.locality" label="Locality" /></v-col>
          <v-col cols="12" md="6"
            ><v-select v-model="form.key" :items="KEYS" label="Key algorithm"
          /></v-col>
          <v-col cols="12" md="6">
            <v-text-field
              v-model="duration"
              label="Duration"
              :placeholder="CA_DEFAULT_DURATION[form.type]"
              :hint="`Default ${CA_DEFAULT_DURATION[form.type]} (${form.type === 'root' ? '10' : '5'} years)`"
              persistent-hint
              :error-messages="errors.duration"
            />
          </v-col>
          <v-col cols="12" md="6">
            <v-text-field
              v-model="form.renewBefore"
              label="Renew before"
              placeholder="720h"
              hint="Default: one third of the duration"
              persistent-hint
              :error-messages="errors.renewBefore"
            />
          </v-col>
        </v-row>
      </template>

      <template #[`item.4`]>
        <p class="text-body-medium mb-2">
          These objects will be created. You can edit them before applying (for example to add name
          constraints).
        </p>
        <YamlViewer
          v-model="yaml"
          :readonly="false"
          height="460px"
          :filename="`${form.name}-ca.yaml`"
        />
        <ErrorAlert v-if="error" :error="error" class="mt-3" />
        <v-alert v-else-if="validated" type="success" variant="tonal" density="compact" class="mt-3"
          >Validation passed (server-side dry run).</v-alert
        >
      </template>

      <template #[`item.5`]>
        <v-list v-if="result" density="compact" class="mb-2">
          <v-list-item
            v-for="c in result.created"
            :key="`${c.kind}/${c.name}`"
            prepend-icon="mdi-check"
            :title="`${c.kind} ${c.namespace ? `${c.namespace}/` : ''}${c.name}`"
            subtitle="created"
          />
          <v-list-item
            v-for="c in result.reused"
            :key="`r-${c.kind}/${c.name}`"
            prepend-icon="mdi-recycle"
            :title="`${c.kind} ${c.name}`"
            subtitle="already existed, reused"
          />
        </v-list>
        <v-list density="compact" data-testid="ca-progress">
          <v-list-item title="CA certificate issued by cert-manager">
            <template #prepend>
              <v-progress-circular
                v-if="certState?.ready !== 'Ready'"
                indeterminate
                size="20"
                width="2"
                class="mr-4"
              />
              <v-icon v-else icon="mdi-check-circle" color="success" />
            </template>
            <template #append
              ><StatusChip
                v-if="certState"
                :status="certState.ready"
                :reason="certState.reason"
                :message="certState.message"
            /></template>
          </v-list-item>
          <v-list-item title="CA issuer ready">
            <template #prepend>
              <v-progress-circular
                v-if="issuerState?.ready !== 'Ready'"
                indeterminate
                size="20"
                width="2"
                class="mr-4"
              />
              <v-icon v-else icon="mdi-check-circle" color="success" />
            </template>
            <template #append
              ><StatusChip
                v-if="issuerState"
                :status="issuerState.ready"
                :reason="issuerState.reason"
                :message="issuerState.message"
            /></template>
          </v-list-item>
        </v-list>
        <v-alert
          v-if="failed"
          type="error"
          variant="tonal"
          class="mt-3"
          :title="certState?.reason"
          >{{ certState?.message }}</v-alert
        >
        <v-alert v-if="finished" type="success" variant="tonal" class="mt-3" data-testid="ca-ready">
          The CA is ready. Certificates can now use the
          {{ form.scope === 'cluster' ? 'ClusterIssuer' : 'Issuer' }}
          <strong>{{ form.name }}</strong>.
        </v-alert>
      </template>
    </v-stepper>

    <div class="d-flex ga-2 mt-4">
      <v-btn
        v-if="step > 1 && step < 5"
        variant="text"
        prepend-icon="mdi-chevron-left"
        @click="step--"
        >Back</v-btn
      >
      <v-spacer />
      <template v-if="step < 4">
        <v-btn
          color="primary"
          variant="flat"
          append-icon="mdi-chevron-right"
          data-testid="wizard-next"
          @click="next"
          >Next</v-btn
        >
      </template>
      <template v-else-if="step === 4">
        <v-btn variant="tonal" :loading="busy === 'validate'" @click="submit(true)">Validate</v-btn>
        <v-btn
          color="primary"
          variant="flat"
          :loading="busy === 'create'"
          data-testid="wizard-create"
          @click="submit(false)"
          >Create CA</v-btn
        >
      </template>
      <template v-else>
        <v-btn variant="tonal" :to="{ name: 'certificate-new' }" :disabled="!finished"
          >Issue a certificate</v-btn
        >
        <v-btn
          color="primary"
          variant="flat"
          :to="{ name: 'ca', params: { scope: scopeParam, name: form.name } }"
          >Open CA</v-btn
        >
      </template>
    </div>
  </v-container>
</template>
