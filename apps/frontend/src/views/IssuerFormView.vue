<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { stringify } from 'yaml';
import {
  ACME_SERVERS,
  IssuerDetailSchema,
  IssuerFormSchema,
  KubeObjectSchema,
  buildIssuer,
  issuerTemplate,
  issuerToForm,
  type IssuerForm,
  type KubeObject,
  type SolverForm,
} from '@certdeck/shared';
import { api, getJson } from '../api/client.js';
import ErrorAlert from '../components/ErrorAlert.vue';
import SecretPicker from '../components/form/SecretPicker.vue';
import SolverEditor from '../components/form/SolverEditor.vue';
import PageHeader from '../components/PageHeader.vue';
import YamlCreateDialog from '../components/YamlCreateDialog.vue';
import YamlViewer from '../components/YamlViewer.vue';
import { useFormErrors } from '../composables/form-errors.js';
import { resourceRoute } from '../composables/links.js';
import { useNamespacesStore } from '../stores/namespaces.js';
import { useSystemStore } from '../stores/system.js';

/** FR-ISS-3 form for SelfSigned, CA and ACME issuers; FR-ISS-4 YAML templates for the rest. */
const props = defineProps<{ cluster?: boolean; ns?: string; name?: string }>();
const editing = computed(() => !!props.name);
const kind = computed(() => (props.cluster ? 'ClusterIssuer' : 'Issuer'));
const router = useRouter();
const namespaces = useNamespacesStore();
const system = useSystemStore();

type FormModel = {
  type: 'SelfSigned' | 'CA' | 'ACME';
  kind: 'Issuer' | 'ClusterIssuer';
  name: string;
  namespace: string;
  secretName: string;
  server: string;
  email: string;
  privateKeySecretName: string;
  solvers: SolverForm[];
};
const model = ref<FormModel>({
  type: 'ACME',
  kind: kind.value,
  name: '',
  namespace: props.cluster ? '' : (props.ns ?? namespaces.selected[0] ?? 'default'),
  secretName: '',
  server: ACME_SERVERS['letsencrypt-staging'],
  email: '',
  privateKeySecretName: '',
  solvers: [
    { type: 'http01-ingress', ingressClassName: '', selector: { dnsZones: [], dnsNames: [] } },
  ],
});
const existing = ref<KubeObject | undefined>();
const loadError = ref<unknown>(null);
const error = ref<unknown>(null);
const touched = ref(false);
const busy = ref<'validate' | 'save' | null>(null);
const validated = ref(false);
const keyNameTouched = ref(false);
const yamlDialog = ref(false);
const yamlTemplate = ref('');

/** The form model narrowed to what the builder for the chosen type takes. */
const form = computed<IssuerForm>(() => {
  const m = model.value;
  const base = { kind: m.kind, name: m.name, namespace: m.namespace };
  if (m.type === 'SelfSigned') return { type: 'SelfSigned', ...base };
  if (m.type === 'CA') return { type: 'CA', ...base, secretName: m.secretName };
  return {
    type: 'ACME',
    ...base,
    server: m.server,
    email: m.email,
    privateKeySecretName: m.privateKeySecretName,
    solvers: m.solvers,
  };
});
const { errors, valid } = useFormErrors(IssuerFormSchema, form, touched);

// FR-ISS-5: ClusterIssuer secrets live in the cluster resource namespace.
const secretNamespace = computed(() =>
  props.cluster
    ? (system.status?.clusterResourceNamespace ?? 'cert-manager')
    : model.value.namespace,
);

const preset = computed({
  get: () =>
    Object.entries(ACME_SERVERS).find(([, url]) => url === model.value.server)?.[0] ?? 'custom',
  set: (v: string) => {
    if (v in ACME_SERVERS) model.value.server = ACME_SERVERS[v as keyof typeof ACME_SERVERS];
    else model.value.server = '';
  },
});

onMounted(async () => {
  if (!namespaces.available.length) await namespaces.load();
  if (!props.name) return;
  try {
    const d = await getJson(
      props.cluster ? `clusterissuers/${props.name}` : `issuers/${props.ns}/${props.name}`,
      IssuerDetailSchema,
    );
    existing.value = d.object;
    const f = issuerToForm(d.object);
    if (!f) {
      loadError.value = new Error(
        'This issuer type has no form. Use the YAML tab of the issuer to edit it.',
      );
      return;
    }
    keyNameTouched.value = true;
    model.value = {
      ...model.value,
      type: f.type,
      name: f.name,
      namespace: f.namespace ?? '',
      ...(f.type === 'CA' ? { secretName: f.secretName } : {}),
      ...(f.type === 'ACME'
        ? {
            server: f.server,
            email: f.email ?? '',
            privateKeySecretName: f.privateKeySecretName,
            solvers: f.solvers,
          }
        : {}),
    };
  } catch (err) {
    loadError.value = err;
  }
});

watch(
  () => model.value.name,
  (n) => {
    if (!keyNameTouched.value && !editing.value)
      model.value.privateKeySecretName = n ? `${n}-account-key` : '';
  },
);
watch(model, () => (validated.value = false), { deep: true });

const preview = computed(() => {
  try {
    return stringify(buildIssuer(form.value, existing.value), { lineWidth: 0 });
  } catch {
    return '# Fill in the required fields to see the resulting issuer.';
  }
});
const previewModel = ref('');
watch(preview, (v) => (previewModel.value = v), { immediate: true });

function openTemplate(t: 'Vault' | 'Venafi' | 'External'): void {
  yamlTemplate.value = issuerTemplate(t, kind.value, model.value.namespace || 'default');
  yamlDialog.value = true;
}

async function submit(dryRun: boolean): Promise<void> {
  touched.value = true;
  if (!valid.value) return;
  busy.value = dryRun ? 'validate' : 'save';
  error.value = null;
  try {
    const obj = buildIssuer(form.value, existing.value);
    const q = dryRun ? '?dryRun=true' : '';
    const path = props.cluster
      ? editing.value
        ? `clusterissuers/${props.name}`
        : 'clusterissuers'
      : editing.value
        ? `issuers/${props.ns}/${props.name}`
        : 'issuers';
    const saved = await api(editing.value ? 'PUT' : 'POST', `${path}${q}`, KubeObjectSchema, obj);
    if (dryRun) validated.value = true;
    else
      await router.push(resourceRoute(kind.value, saved.metadata.name, saved.metadata.namespace)!);
  } catch (err) {
    error.value = err;
  } finally {
    busy.value = null;
  }
}
</script>

<template>
  <v-container>
    <router-link
      :to="
        editing ? resourceRoute(kind, name!, ns)! : { name: cluster ? 'clusterissuers' : 'issuers' }
      "
      class="text-body-medium d-inline-flex align-center mb-2"
      style="text-decoration: none"
      ><v-icon icon="mdi-arrow-left" size="small" class="mr-1" />{{
        editing ? name : cluster ? 'Cluster Issuers' : 'Issuers'
      }}</router-link
    >
    <PageHeader
      :title="editing ? `Edit ${kind} ${name}` : `New ${cluster ? 'cluster issuer' : 'issuer'}`"
    >
      <v-menu v-if="!editing">
        <template #activator="{ props: p }">
          <v-btn
            v-bind="p"
            variant="tonal"
            prepend-icon="mdi-code-braces"
            append-icon="mdi-chevron-down"
            >Other types (YAML)</v-btn
          >
        </template>
        <v-list density="compact">
          <v-list-item title="Vault" @click="openTemplate('Vault')" />
          <v-list-item title="Venafi" @click="openTemplate('Venafi')" />
          <v-list-item title="External issuer" @click="openTemplate('External')" />
        </v-list>
      </v-menu>
    </PageHeader>
    <ErrorAlert v-if="loadError" :error="loadError" />
    <v-row v-else>
      <v-col cols="12" lg="7">
        <v-card border class="mb-4">
          <v-card-title class="text-title-medium">Basics</v-card-title>
          <v-card-text>
            <v-row density="compact">
              <v-col cols="12" :md="cluster ? 12 : 6">
                <v-text-field
                  v-model="model.name"
                  label="Name"
                  :disabled="editing"
                  :error-messages="errors.name"
                />
              </v-col>
              <v-col v-if="!cluster" cols="12" md="6">
                <v-autocomplete
                  v-model="model.namespace"
                  :items="namespaces.available"
                  label="Namespace"
                  :disabled="editing"
                  :error-messages="errors.namespace"
                />
              </v-col>
            </v-row>
            <v-btn-toggle
              v-model="model.type"
              mandatory
              color="primary"
              variant="outlined"
              divided
              class="mt-3"
            >
              <v-btn value="SelfSigned">SelfSigned</v-btn>
              <v-btn value="CA">CA</v-btn>
              <v-btn value="ACME">ACME</v-btn>
            </v-btn-toggle>
          </v-card-text>
        </v-card>

        <v-card v-if="model.type === 'SelfSigned'" border class="mb-4">
          <v-card-text class="text-body-medium">
            A SelfSigned issuer signs every certificate with its own key. It is mainly used to
            bootstrap a CA: use the CA wizard to create a root CA and a CA issuer in one step.
          </v-card-text>
        </v-card>

        <v-card v-if="model.type === 'CA'" border class="mb-4">
          <v-card-title class="text-title-medium">CA key pair</v-card-title>
          <v-card-text>
            <SecretPicker
              v-model="model.secretName"
              :namespace="secretNamespace"
              type="kubernetes.io/tls"
              label="TLS secret with the CA certificate and key"
              :error-messages="errors.secretName"
              :hint="
                cluster
                  ? `ClusterIssuer secrets must live in the cluster resource namespace (${secretNamespace})`
                  : undefined
              "
            />
            <div class="d-flex ga-2 mt-4">
              <v-btn
                variant="tonal"
                prepend-icon="mdi-shield-plus-outline"
                :to="{
                  name: 'ca-new',
                  query: { scope: cluster ? 'cluster' : 'namespaced', namespace: model.namespace },
                }"
                >Create a new CA with the wizard</v-btn
              >
              <v-btn
                variant="text"
                prepend-icon="mdi-file-import-outline"
                :to="{ name: 'import-ca' }"
                >Import an existing CA</v-btn
              >
            </div>
          </v-card-text>
        </v-card>

        <template v-if="model.type === 'ACME'">
          <v-card border class="mb-4">
            <v-card-title class="text-title-medium">ACME account</v-card-title>
            <v-card-text>
              <v-row density="compact">
                <v-col cols="12" md="5">
                  <v-select
                    v-model="preset"
                    :items="[
                      { title: 'Let’s Encrypt production', value: 'letsencrypt-production' },
                      { title: 'Let’s Encrypt staging', value: 'letsencrypt-staging' },
                      { title: 'Custom URL', value: 'custom' },
                    ]"
                    label="Server"
                  />
                </v-col>
                <v-col cols="12" md="7">
                  <v-text-field
                    v-model="model.server"
                    label="Server URL"
                    :disabled="preset !== 'custom'"
                    :error-messages="errors.server"
                  />
                </v-col>
                <v-col cols="12" md="6">
                  <v-text-field
                    v-model="model.email"
                    label="Email"
                    hint="Expiry and account notices from the CA"
                    persistent-hint
                    :error-messages="errors.email"
                  />
                </v-col>
                <v-col cols="12" md="6">
                  <v-text-field
                    v-model="model.privateKeySecretName"
                    label="Account key secret name"
                    hint="cert-manager creates it"
                    persistent-hint
                    :error-messages="errors.privateKeySecretName"
                    @update:model-value="keyNameTouched = true"
                  />
                </v-col>
              </v-row>
            </v-card-text>
          </v-card>
          <div class="d-flex align-center mb-2">
            <h2 class="text-title-medium">Solvers</h2>
            <v-spacer />
            <v-btn
              size="small"
              variant="tonal"
              prepend-icon="mdi-plus"
              @click="
                model.solvers.push({
                  type: 'http01-ingress',
                  ingressClassName: '',
                  selector: { dnsZones: [], dnsNames: [] },
                })
              "
              >Add solver</v-btn
            >
          </div>
          <v-alert
            v-if="errors.solvers"
            type="error"
            variant="tonal"
            density="compact"
            class="mb-2"
            >{{ errors.solvers }}</v-alert
          >
          <SolverEditor
            v-for="(_, i) in model.solvers"
            :key="i"
            v-model="model.solvers[i]!"
            :index="i"
            :secret-namespace="secretNamespace"
            @remove="model.solvers.splice(i, 1)"
          />
          <p v-if="cluster" class="text-body-small text-medium-emphasis">
            Credential secrets of a ClusterIssuer are read from the cluster resource namespace ({{
              secretNamespace
            }}).
          </p>
        </template>
      </v-col>

      <v-col cols="12" lg="5">
        <div class="sticky">
          <v-card border>
            <v-card-title class="text-title-medium">Resulting {{ kind }}</v-card-title>
            <v-card-text>
              <YamlViewer
                v-model="previewModel"
                height="440px"
                :filename="`${model.name || 'issuer'}.yaml`"
              />
              <ErrorAlert v-if="error" :error="error" class="mt-3" />
              <v-alert
                v-else-if="touched && !valid"
                type="warning"
                variant="tonal"
                density="compact"
                class="mt-3"
                >Please fix the highlighted fields.</v-alert
              >
              <v-alert
                v-else-if="validated"
                type="success"
                variant="tonal"
                density="compact"
                class="mt-3"
                >Validation passed (server-side dry run).</v-alert
              >
            </v-card-text>
            <v-card-actions>
              <v-spacer />
              <v-btn variant="tonal" :loading="busy === 'validate'" @click="submit(true)"
                >Validate</v-btn
              >
              <v-btn
                color="primary"
                variant="flat"
                :loading="busy === 'save'"
                data-testid="save-issuer"
                @click="submit(false)"
                >{{ editing ? 'Save' : 'Create' }}</v-btn
              >
            </v-card-actions>
          </v-card>
        </div>
      </v-col>
    </v-row>
    <YamlCreateDialog
      v-model="yamlDialog"
      :template="yamlTemplate"
      :title="`New ${kind} from YAML`"
      @created="router.push({ name: cluster ? 'clusterissuers' : 'issuers' })"
    />
  </v-container>
</template>

<style scoped>
.sticky {
  position: sticky;
  top: 80px;
}
</style>
