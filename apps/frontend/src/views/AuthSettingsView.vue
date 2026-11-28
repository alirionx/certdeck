<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import {
  OidcSettingsBodySchema,
  OidcSettingsSchema,
  OidcTestResultSchema,
  type OidcSettings,
  type OidcTestResult,
} from '@certdeck/shared';
import { api, getJson } from '../api/client.js';
import AuthDisabledCard from '../components/AuthDisabledCard.vue';
import CopyBlock from '../components/CopyBlock.vue';
import ErrorAlert from '../components/ErrorAlert.vue';
import ListField from '../components/form/ListField.vue';
import PageHeader from '../components/PageHeader.vue';
import { useFormErrors } from '../composables/form-errors.js';
import { useAuthStore } from '../stores/auth.js';

/** FR-AUTH-24: OIDC settings with "Test discovery"; the client secret is write-only. */
const auth = useAuthStore();
const authEnabled = computed(() => auth.options?.authEnabled ?? false);
const settings = ref<OidcSettings | null>(null);
const form = ref<Omit<OidcSettings, 'hasClientSecret'> & { clientSecret: string }>({
  enabled: false,
  displayName: '',
  issuerURL: '',
  clientID: '',
  redirectURL: '',
  scopes: [],
  usernameClaim: '',
  groupsClaim: '',
  autoProvision: true,
  allowedGroups: [],
  allowedEmailDomains: [],
  clientSecret: '',
});
const error = ref<unknown>(null);
// "Saved" stays visible until the form differs from what was saved.
const savedSnapshot = ref('');
const saved = computed(() => savedSnapshot.value === JSON.stringify(form.value));
const busy = ref<'save' | 'test' | null>(null);
const test = ref<OidcTestResult | null>(null);
const touched = ref(false);
const body = computed(() => {
  const { clientSecret, ...rest } = form.value;
  return clientSecret ? { ...rest, clientSecret } : rest;
});
const { errors, valid } = useFormErrors(OidcSettingsBodySchema, body, touched);
const callbackUrl = computed(() => `${window.location.origin}/api/v1/auth/oidc/callback`);

async function load(): Promise<void> {
  try {
    settings.value = await getJson('settings/oidc', OidcSettingsSchema);
    const { hasClientSecret: _h, ...rest } = settings.value;
    void _h;
    form.value = { ...rest, clientSecret: '' };
  } catch (err) {
    error.value = err;
  }
}
onMounted(async () => {
  await auth.loadOptions().catch(() => undefined);
  if (authEnabled.value) await load();
});

async function save(): Promise<void> {
  touched.value = true;
  if (!valid.value) return;
  busy.value = 'save';
  error.value = null;
  try {
    settings.value = await api('PUT', 'settings/oidc', OidcSettingsSchema, body.value);
    form.value.clientSecret = '';
    savedSnapshot.value = JSON.stringify(form.value);
    // The login page shows the new SSO button.
    await auth.loadOptions(true).catch(() => undefined);
  } catch (err) {
    error.value = err;
  } finally {
    busy.value = null;
  }
}

async function runTest(): Promise<void> {
  busy.value = 'test';
  test.value = null;
  try {
    test.value = await api('POST', 'settings/oidc/test', OidcTestResultSchema, {
      issuerURL: form.value.issuerURL,
    });
  } catch (err) {
    test.value = { ok: false, error: err instanceof Error ? err.message : String(err) };
  } finally {
    busy.value = null;
  }
}
</script>

<template>
  <v-container>
    <PageHeader
      title="Authentication"
      subtitle="Single sign-on with OpenID Connect (Authorization Code + PKCE)"
    />
    <AuthDisabledCard v-if="!authEnabled" />
    <v-row v-else>
      <v-col cols="12" lg="8">
        <v-card border>
          <v-card-text class="d-flex flex-column ga-3">
            <v-switch v-model="form.enabled" label="Enable OIDC login" />
            <v-row density="compact">
              <v-col cols="12" md="6"
                ><v-text-field
                  v-model="form.displayName"
                  label="Button text"
                  placeholder="Sign in with Keycloak"
              /></v-col>
              <v-col cols="12" md="6">
                <div class="d-flex ga-2 align-start">
                  <v-text-field
                    v-model="form.issuerURL"
                    label="Issuer URL"
                    placeholder="https://idp.example.com/realms/main"
                    :error-messages="errors.issuerURL"
                  />
                  <v-btn
                    variant="tonal"
                    class="mt-1"
                    :loading="busy === 'test'"
                    :disabled="!form.issuerURL"
                    data-testid="oidc-test"
                    @click="runTest"
                    >Test discovery</v-btn
                  >
                </div>
              </v-col>
              <v-col cols="12" md="6"
                ><v-text-field
                  v-model="form.clientID"
                  label="Client ID"
                  :error-messages="errors.clientID"
              /></v-col>
              <v-col cols="12" md="6">
                <v-text-field
                  v-model="form.clientSecret"
                  type="password"
                  label="Client secret"
                  autocomplete="new-password"
                  :placeholder="
                    settings?.hasClientSecret
                      ? '•••••••• (stored; leave empty to keep)'
                      : 'empty for a public client'
                  "
                  persistent-placeholder
                />
              </v-col>
              <v-col cols="12">
                <v-text-field
                  v-model="form.redirectURL"
                  label="Redirect URL (optional)"
                  :placeholder="callbackUrl"
                  hint="Empty: derived from the request. Register this URL at the identity provider."
                  persistent-hint
                />
              </v-col>
              <v-col cols="12" md="6"><ListField v-model="form.scopes" label="Scopes" /></v-col>
              <v-col cols="12" md="3"
                ><v-text-field v-model="form.usernameClaim" label="Username claim"
              /></v-col>
              <v-col cols="12" md="3"
                ><v-text-field v-model="form.groupsClaim" label="Groups claim"
              /></v-col>
              <v-col cols="12"
                ><v-switch
                  v-model="form.autoProvision"
                  label="Create users on first login (auto-provision)"
              /></v-col>
              <v-col cols="12" md="6"
                ><ListField
                  v-model="form.allowedGroups"
                  label="Allowed groups (optional)"
                  hint="Only these groups may log in; this is not a role"
              /></v-col>
              <v-col cols="12" md="6"
                ><ListField
                  v-model="form.allowedEmailDomains"
                  label="Allowed email domains (optional)"
              /></v-col>
            </v-row>
            <ErrorAlert v-if="error" :error="error" />
            <v-alert v-if="saved" type="success" variant="tonal" density="compact">Saved.</v-alert>
          </v-card-text>
          <v-card-actions>
            <v-spacer />
            <v-btn
              color="primary"
              variant="flat"
              :loading="busy === 'save'"
              data-testid="oidc-save"
              @click="save"
              >Save</v-btn
            >
          </v-card-actions>
        </v-card>
      </v-col>
      <v-col cols="12" lg="4">
        <v-card border class="mb-4">
          <v-card-title class="text-title-medium">Callback URL</v-card-title>
          <v-card-text>
            <p class="text-body-medium mb-2">
              Register this redirect URI at your identity provider:
            </p>
            <CopyBlock :text="form.redirectURL || callbackUrl" label="Callback URL" />
          </v-card-text>
        </v-card>
        <v-alert
          v-if="test"
          :type="test.ok ? 'success' : 'error'"
          variant="tonal"
          :title="test.ok ? 'Discovery works' : 'Discovery failed'"
          data-testid="oidc-test-result"
        >
          <template v-if="test.ok">
            Issuer {{ test.issuer }}<br />
            {{
              test.endSessionEndpoint
                ? 'Supports RP-initiated logout.'
                : 'No end_session_endpoint: logout stays local.'
            }}
          </template>
          <template v-else>{{ test.error }}</template>
        </v-alert>
      </v-col>
    </v-row>
  </v-container>
</template>
