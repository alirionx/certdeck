<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import AppLogo from '../components/AppLogo.vue';
import ErrorAlert from '../components/ErrorAlert.vue';
import { useAuthStore } from '../stores/auth.js';

/** FR-AUTH-21: local form and/or "Sign in with <provider>". */
const auth = useAuthStore();
const router = useRouter();
const route = useRoute();
const username = ref('');
const password = ref('');
const show = ref(false);
const loading = ref(false);
const error = ref<unknown>(null);

const redirect = computed(() => {
  const r = route.query.redirect;
  return typeof r === 'string' && r.startsWith('/') && !r.startsWith('//') ? r : '/';
});
const oidcHref = computed(
  () => `/api/v1/auth/oidc/login?redirect=${encodeURIComponent(redirect.value)}`,
);
const OIDC_ERRORS: Record<string, string> = {
  oidc_failed: 'Single sign-on failed. Please try again.',
  oidc_cancelled: 'Single sign-on was cancelled.',
  oidc_no_access: 'Your account is not allowed to use certdeck.',
  oidc_unknown_user: 'Your account is not registered in certdeck. Ask an administrator to add you.',
};
const oidcError = computed(() => OIDC_ERRORS[String(route.query.error ?? '')] ?? null);

onMounted(() => void auth.loadOptions().catch((err: unknown) => (error.value = err)));

async function submit(): Promise<void> {
  if (!username.value || !password.value) return;
  loading.value = true;
  error.value = null;
  try {
    await auth.login({ username: username.value, password: password.value });
    password.value = '';
    await router.replace(redirect.value);
  } catch (err) {
    error.value = err;
  } finally {
    loading.value = false;
  }
}
</script>

<template>
  <v-container class="fill-height d-flex align-center justify-center">
    <v-card width="400" border>
      <div class="d-flex align-center ga-3 pt-6 px-6">
        <AppLogo :size="42" />
        <div>
          <div class="login-title">certdeck</div>
          <div class="text-body-medium text-medium-emphasis">Sign in</div>
        </div>
      </div>
      <div class="pa-6">
        <v-alert
          v-if="oidcError"
          type="warning"
          variant="tonal"
          density="compact"
          class="mb-4"
          data-testid="oidc-error"
          >{{ oidcError }}</v-alert
        >
        <v-form v-if="auth.options?.localEnabled !== false" @submit.prevent="submit">
          <v-text-field
            v-model="username"
            label="Username"
            autocomplete="username"
            autofocus
            name="username"
            prepend-inner-icon="mdi-account"
          />
          <v-text-field
            v-model="password"
            label="Password"
            class="mt-4"
            :type="show ? 'text' : 'password'"
            :append-inner-icon="show ? 'mdi-eye-off' : 'mdi-eye'"
            autocomplete="current-password"
            name="password"
            prepend-inner-icon="mdi-lock"
            @click:append-inner="show = !show"
          />
          <ErrorAlert v-if="error" :error="error" class="mt-4" />
          <v-btn
            type="submit"
            color="primary"
            block
            size="large"
            class="mt-5"
            :loading="loading"
            :disabled="!username || !password"
            data-testid="login-submit"
            >Sign in</v-btn
          >
        </v-form>
        <template v-if="auth.options?.oidc">
          <div
            v-if="auth.options.localEnabled"
            class="d-flex align-center ga-3 my-4 text-medium-emphasis text-body-medium"
          >
            <v-divider />or<v-divider />
          </div>
          <v-btn
            :href="oidcHref"
            variant="tonal"
            block
            size="large"
            prepend-icon="mdi-shield-account"
            data-testid="oidc-sign-in"
            >{{ auth.options.oidc.displayName }}</v-btn
          >
        </template>
      </div>
    </v-card>
  </v-container>
</template>

<style scoped>
.login-title {
  font-weight: 800;
  font-size: 1.3rem;
  line-height: 1.1;
}
</style>
