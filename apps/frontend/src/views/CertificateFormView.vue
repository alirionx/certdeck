<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { stringify } from 'yaml';
import {
  CertificateDetailSchema,
  CertificateFormSchema,
  KEY_SIZES,
  KEY_USAGES,
  KubeObjectSchema,
  buildCertificate,
  certificateToForm,
  emptyCertificateForm,
  type CertificateForm,
  type KubeObject,
} from '@certdeck/shared';
import { api, getJson } from '../api/client.js';
import ErrorAlert from '../components/ErrorAlert.vue';
import IssuerPicker from '../components/form/IssuerPicker.vue';
import KeyValueEditor from '../components/form/KeyValueEditor.vue';
import ListField from '../components/form/ListField.vue';
import SecretPicker from '../components/form/SecretPicker.vue';
import PageHeader from '../components/PageHeader.vue';
import YamlViewer from '../components/YamlViewer.vue';
import { useFormErrors } from '../composables/form-errors.js';
import { useNamespacesStore } from '../stores/namespaces.js';

/** FR-CERT-3 create and FR-CERT-4 edit; the preview shows exactly what the builder produces. */
const props = defineProps<{ ns?: string; name?: string }>();
const editing = computed(() => !!props.name);
const router = useRouter();
const namespaces = useNamespacesStore();

const form = ref<CertificateForm>(emptyCertificateForm(namespaces.selected[0] ?? 'default'));
const existing = ref<KubeObject | undefined>();
const loadError = ref<unknown>(null);
const error = ref<unknown>(null);
const touched = ref(false);
const busy = ref<'validate' | 'save' | null>(null);
const validated = ref(false);
const secretNameTouched = ref(false);
const panels = ref(['identity']);

const { errors, valid } = useFormErrors(CertificateFormSchema, form, touched);

onMounted(async () => {
  if (!namespaces.available.length) await namespaces.load();
  if (props.ns && props.name) {
    try {
      const d = await getJson(`certificates/${props.ns}/${props.name}`, CertificateDetailSchema);
      existing.value = d.object;
      form.value = certificateToForm(d.object);
      secretNameTouched.value = true;
    } catch (err) {
      loadError.value = err;
    }
  }
});

// The secret name follows the certificate name until the user changes it.
watch(
  () => form.value.name,
  (n) => {
    if (!secretNameTouched.value && !editing.value) form.value.secretName = n ? `${n}-tls` : '';
  },
);
watch(form, () => (validated.value = false), { deep: true });

const preview = computed(() => {
  try {
    return stringify(buildCertificate(form.value, existing.value), { lineWidth: 0 });
  } catch {
    return '# Fill in the required fields to see the resulting Certificate.';
  }
});
const previewModel = ref('');
watch(preview, (v) => (previewModel.value = v), { immediate: true });

const sizes = computed(() => KEY_SIZES[form.value.privateKey?.algorithm ?? 'RSA']);
watch(
  () => form.value.privateKey?.algorithm,
  (alg) => {
    if (!form.value.privateKey) return;
    const s = form.value.privateKey.size;
    if (s !== undefined && !KEY_SIZES[alg ?? 'RSA'].includes(s)) delete form.value.privateKey.size;
  },
);

async function submit(dryRun: boolean): Promise<void> {
  touched.value = true;
  if (!valid.value) return;
  busy.value = dryRun ? 'validate' : 'save';
  error.value = null;
  try {
    const obj = buildCertificate(form.value, existing.value);
    const q = dryRun ? '?dryRun=true' : '';
    const saved = editing.value
      ? await api('PUT', `certificates/${props.ns}/${props.name}${q}`, KubeObjectSchema, obj)
      : await api('POST', `certificates${q}`, KubeObjectSchema, obj);
    if (dryRun) validated.value = true;
    else
      await router.push({
        name: 'certificate',
        params: { ns: saved.metadata.namespace, name: saved.metadata.name },
      });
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
      :to="editing ? { name: 'certificate', params: { ns, name } } : { name: 'certificates' }"
      class="text-body-medium d-inline-flex align-center mb-2"
      style="text-decoration: none"
      ><v-icon icon="mdi-arrow-left" size="small" class="mr-1" />{{
        editing ? name : 'Certificates'
      }}</router-link
    >
    <PageHeader
      :title="editing ? `Edit certificate ${name}` : 'New certificate'"
      subtitle="cert-manager generates the key and requests the certificate from the issuer"
    />
    <ErrorAlert v-if="loadError" :error="loadError" />
    <v-row v-else>
      <v-col cols="12" lg="7">
        <v-card border class="mb-4">
          <v-card-title class="text-title-medium">Basics</v-card-title>
          <v-card-text>
            <v-row density="compact">
              <v-col cols="12" md="6">
                <v-text-field
                  v-model="form.name"
                  label="Name"
                  :disabled="editing"
                  :error-messages="errors.name"
                />
              </v-col>
              <v-col cols="12" md="6">
                <v-autocomplete
                  v-model="form.namespace"
                  :items="namespaces.available"
                  label="Namespace"
                  :disabled="editing"
                  :error-messages="errors.namespace"
                />
              </v-col>
              <v-col cols="12" md="6">
                <v-text-field
                  v-model="form.secretName"
                  label="Secret name"
                  hint="cert-manager stores the key pair here"
                  persistent-hint
                  :error-messages="errors.secretName"
                  @update:model-value="secretNameTouched = true"
                />
              </v-col>
              <v-col cols="12" md="6">
                <IssuerPicker
                  v-model="form.issuerRef"
                  :namespace="form.namespace"
                  :error-messages="errors['issuerRef.name']"
                />
              </v-col>
            </v-row>
          </v-card-text>
        </v-card>

        <v-expansion-panels v-model="panels" multiple variant="accordion" class="mb-4 form-panels">
          <v-expansion-panel value="identity" title="Identity (subject alternative names)">
            <v-expansion-panel-text>
              <v-text-field
                v-model="form.commonName"
                label="Common name"
                :error-messages="errors.commonName"
                class="mb-3"
              />
              <ListField
                v-model="form.dnsNames"
                label="DNS names"
                :error-messages="errors.dnsNames"
                class="mb-3"
              />
              <ListField v-model="form.ipAddresses" label="IP addresses" class="mb-3" />
              <ListField v-model="form.uris" label="URIs" class="mb-3" />
              <ListField v-model="form.emailAddresses" label="Email addresses" />
            </v-expansion-panel-text>
          </v-expansion-panel>

          <v-expansion-panel value="subject" title="Subject">
            <v-expansion-panel-text v-if="form.subject">
              <v-row density="compact">
                <v-col cols="12" md="6"
                  ><ListField v-model="form.subject.organizations" label="Organizations"
                /></v-col>
                <v-col cols="12" md="6"
                  ><ListField
                    v-model="form.subject.organizationalUnits"
                    label="Organizational units"
                /></v-col>
                <v-col cols="12" md="6"
                  ><ListField v-model="form.subject.countries" label="Countries"
                /></v-col>
                <v-col cols="12" md="6"
                  ><ListField v-model="form.subject.localities" label="Localities"
                /></v-col>
                <v-col cols="12" md="6"
                  ><ListField v-model="form.subject.provinces" label="Provinces"
                /></v-col>
                <v-col cols="12" md="6"
                  ><ListField v-model="form.subject.streetAddresses" label="Street addresses"
                /></v-col>
                <v-col cols="12" md="6"
                  ><ListField v-model="form.subject.postalCodes" label="Postal codes"
                /></v-col>
                <v-col cols="12" md="6"
                  ><v-text-field v-model="form.subject.serialNumber" label="Serial number"
                /></v-col>
              </v-row>
            </v-expansion-panel-text>
          </v-expansion-panel>

          <v-expansion-panel value="key" title="Validity and private key">
            <v-expansion-panel-text v-if="form.privateKey">
              <v-row density="compact">
                <v-col cols="12" md="6">
                  <v-text-field
                    v-model="form.duration"
                    label="Duration"
                    placeholder="2160h"
                    hint="Default 2160h (90 days)"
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
                <v-col cols="12" md="3">
                  <v-select
                    v-model="form.privateKey.algorithm"
                    :items="['RSA', 'ECDSA', 'Ed25519']"
                    label="Algorithm"
                  />
                </v-col>
                <v-col cols="12" md="3">
                  <v-select
                    v-model="form.privateKey.size"
                    :items="sizes"
                    label="Size"
                    clearable
                    :disabled="!sizes.length"
                    :hint="sizes.length ? 'Default: RSA 2048, ECDSA 256' : 'Not used for Ed25519'"
                    persistent-hint
                    :error-messages="errors['privateKey.size']"
                  />
                </v-col>
                <v-col cols="12" md="3">
                  <v-select
                    v-model="form.privateKey.encoding"
                    :items="['PKCS1', 'PKCS8']"
                    label="Encoding"
                  />
                </v-col>
                <v-col cols="12" md="3">
                  <v-select
                    v-model="form.privateKey.rotationPolicy"
                    :items="['Always', 'Never']"
                    label="Rotation policy"
                  />
                </v-col>
              </v-row>
            </v-expansion-panel-text>
          </v-expansion-panel>

          <v-expansion-panel value="usage" title="Usages and CA">
            <v-expansion-panel-text>
              <v-autocomplete
                v-model="form.usages"
                :items="[...KEY_USAGES]"
                label="Usages"
                multiple
                chips
                closable-chips
                hint="Empty: cert-manager default (digital signature, key encipherment)"
                persistent-hint
              />
              <v-checkbox
                v-model="form.isCA"
                label="This certificate is a CA (isCA)"
                class="mt-3"
              />
            </v-expansion-panel-text>
          </v-expansion-panel>

          <v-expansion-panel value="output" title="Secret template and output formats">
            <v-expansion-panel-text v-if="form.secretTemplate && form.pkcs12Keystore">
              <KeyValueEditor
                v-model="form.secretTemplate.labels"
                label="Secret labels"
                class="mb-3"
              />
              <KeyValueEditor
                v-model="form.secretTemplate.annotations"
                label="Secret annotations"
                class="mb-3"
              />
              <v-select
                v-model="form.additionalOutputFormats"
                :items="['CombinedPEM', 'DER']"
                label="Additional output formats"
                multiple
                chips
              />
              <v-checkbox
                v-model="form.pkcs12Keystore.enabled"
                label="Create a PKCS#12 keystore (keystore.p12)"
                class="mt-2"
              />
              <div
                v-if="form.pkcs12Keystore.enabled && form.pkcs12Keystore.passwordSecretRef"
                class="d-flex ga-2"
              >
                <SecretPicker
                  v-model="form.pkcs12Keystore.passwordSecretRef.name"
                  :namespace="form.namespace"
                  label="Password secret"
                  create-key="password"
                  :error-messages="errors['pkcs12Keystore.passwordSecretRef.name']"
                  class="flex-grow-1"
                  @created="
                    (s) =>
                      form.pkcs12Keystore?.passwordSecretRef &&
                      (form.pkcs12Keystore.passwordSecretRef.key = s.key)
                  "
                />
                <v-text-field
                  v-model="form.pkcs12Keystore.passwordSecretRef.key"
                  label="Key"
                  style="max-width: 10rem"
                />
              </div>
            </v-expansion-panel-text>
          </v-expansion-panel>
        </v-expansion-panels>
      </v-col>

      <v-col cols="12" lg="5">
        <div class="sticky">
          <v-card border>
            <v-card-title class="text-title-medium">Resulting Certificate</v-card-title>
            <v-card-text>
              <YamlViewer
                v-model="previewModel"
                height="440px"
                :filename="`${form.name || 'certificate'}.yaml`"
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
                data-testid="save-certificate"
                @click="submit(false)"
                >{{ editing ? 'Save' : 'Create' }}</v-btn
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
.form-panels :deep(.v-expansion-panel) {
  border: thin solid rgba(var(--v-border-color), var(--v-border-opacity));
}
</style>
