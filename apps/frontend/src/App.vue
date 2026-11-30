<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useDisplay } from 'vuetify';
import { onCertManagerMissing } from './api/client.js';
import AppLogo from './components/AppLogo.vue';
import AppVersion from './components/AppVersion.vue';
import CertManagerMissing from './components/CertManagerMissing.vue';
import ChangePasswordDialog from './components/ChangePasswordDialog.vue';
import GlobalBanners from './components/GlobalBanners.vue';
import NamespaceSelector from './components/NamespaceSelector.vue';
import { usePolling } from './composables/polling.js';
import { useThemeSwitch } from './composables/theme.js';
import { routes, viewKey, type NavGroup } from './router/index.js';
import { useAuthStore } from './stores/auth.js';
import { useSystemStore } from './stores/system.js';

const REPOSITORY_URL = 'https://github.com/alirionx/certdeck';

const { theme, toggle: toggleTheme } = useThemeSwitch();
const dark = computed(() => theme.global.current.value.dark);
const { mdAndUp } = useDisplay();
const route = useRoute();
const system = useSystemStore();
const auth = useAuthStore();
const router = useRouter();
const passwordDialog = ref(false);

async function signOut(): Promise<void> {
  const endSessionUrl = await auth.logout();
  // FR-AUTH-34: OIDC sessions also end at the identity provider.
  if (endSessionUrl) window.location.assign(endSessionUrl);
  else await router.replace({ name: 'login' });
}
const drawer = ref(mdAndUp.value);
watch(mdAndUp, (wide) => (drawer.value = wide));

// The backend checks every 30 s; polling the status a bit faster keeps the switch out of
// disabled mode within that window (§15).
usePolling(() => system.load(), 15_000);
onCertManagerMissing(() => void system.load());

const fullLayout = computed(() => !route.meta.public);
const blocked = computed(() => route.meta.requiresCertManager && !system.certManagerInstalled);

const GROUPS: { group: NavGroup; title?: string }[] = [
  { group: 'overview' },
  { group: 'cert-manager', title: 'cert-manager' },
  { group: 'pki', title: 'PKI' },
  { group: 'acme', title: 'ACME' },
  { group: 'settings', title: 'Settings' },
];
const navGroups = computed(() =>
  GROUPS.map((g) => ({
    ...g,
    items: routes
      .filter((r) => r.meta?.title && r.meta.navGroup === g.group)
      .map((r) => ({
        to: r.path,
        name: String(r.name),
        title: r.meta!.title!,
        icon: r.meta!.icon ?? 'mdi-circle-small',
        disabled: !!r.meta!.requiresCertManager && !system.certManagerInstalled,
      })),
  })),
);
</script>

<template>
  <v-app>
    <v-navigation-drawer
      v-if="fullLayout"
      v-model="drawer"
      :permanent="mdAndUp"
      width="248"
      border="0"
      class="sidebar"
      aria-label="Main navigation"
    >
      <router-link to="/" class="brand d-flex align-center ga-3 px-5 pt-6 pb-6" aria-label="Home">
        <AppLogo :size="38" />
        <div>
          <div class="brand-title">certdeck</div>
          <div class="brand-subtitle">a web UI for cert-manager</div>
        </div>
      </router-link>

      <v-list nav density="compact" class="px-3">
        <template v-for="(g, i) in navGroups" :key="g.group">
          <v-list-subheader v-if="g.title" class="nav-heading" :class="{ 'mt-3': i > 0 }">{{
            g.title
          }}</v-list-subheader>
          <v-list-item
            v-for="item in g.items"
            :key="item.to"
            :to="item.to"
            :exact="item.to === '/'"
            :active="route.name === item.name || route.meta.navParent === item.name"
            :prepend-icon="item.icon"
            :title="item.title"
            :disabled="item.disabled"
            rounded="lg"
          />
        </template>
      </v-list>

      <template #append>
        <v-list nav density="compact" class="px-3 pb-1">
          <v-list-item
            :prepend-icon="dark ? 'mdi-white-balance-sunny' : 'mdi-weather-night'"
            :title="dark ? 'Light mode' : 'Dark mode'"
            aria-label="Toggle light and dark theme"
            role="button"
            rounded="lg"
            data-testid="theme-toggle"
            @click="toggleTheme"
          />
        </v-list>
        <AppVersion :version="system.status?.appVersion" />
      </template>
    </v-navigation-drawer>

    <v-app-bar v-if="fullLayout" flat density="comfortable" class="topbar">
      <v-app-bar-nav-icon v-if="!mdAndUp" aria-label="Open navigation" @click="drawer = !drawer" />
      <v-spacer />
      <NamespaceSelector v-if="system.certManagerInstalled" class="mr-2" />
      <v-btn
        :href="REPOSITORY_URL"
        target="_blank"
        rel="noopener"
        variant="text"
        icon="mdi-github"
        size="small"
        title="Source code"
        aria-label="Source code"
        class="mx-2"
      />
      <v-menu v-if="auth.me && auth.me.authEnabled">
        <template #activator="{ props }">
          <v-btn
            v-bind="props"
            variant="text"
            prepend-icon="mdi-account-circle"
            class="mr-2"
            data-testid="user-menu"
            >{{ auth.me.username }}</v-btn
          >
        </template>
        <v-list density="compact">
          <v-list-item
            :title="auth.me.displayName ?? auth.me.username"
            :subtitle="auth.me.source === 'oidc' ? 'Signed in with single sign-on' : 'Local user'"
          />
          <v-divider />
          <v-list-item
            v-if="auth.me.source === 'local'"
            prepend-icon="mdi-key"
            title="Change password"
            @click="passwordDialog = true"
          />
          <v-list-item
            prepend-icon="mdi-logout"
            title="Sign out"
            data-testid="sign-out"
            @click="signOut"
          />
        </v-list>
      </v-menu>
    </v-app-bar>

    <v-main>
      <GlobalBanners v-if="fullLayout" @change-password="passwordDialog = true" />
      <v-container v-if="blocked">
        <CertManagerMissing />
      </v-container>
      <router-view v-else :key="viewKey(route)" />
    </v-main>
    <ChangePasswordDialog v-model="passwordDialog" />
  </v-app>
</template>

<style>
/* Vuetify 4 has no global reset; plain headings, paragraphs and lists keep no margins. */
@layer vuetify-core.reset {
  ul,
  ol,
  figure,
  details,
  summary {
    padding: 0;
    margin: 0;
  }
  h1,
  h2,
  h3,
  h4,
  h5,
  h6,
  p {
    margin: 0;
  }
}
:root {
  --app-font: 'Inter Variable', 'Inter', system-ui, -apple-system, 'Segoe UI', sans-serif;
  --mono-font: ui-monospace, 'SFMono-Regular', Menlo, Consolas, monospace;
}
.v-application,
.v-overlay-container,
:is(.v-application, .v-overlay-container)
  :is(
    [class*='text-display-'],
    [class*='text-headline-'],
    [class*='text-title-'],
    [class*='text-body-'],
    [class*='text-label-']
  ) {
  font-family: var(--app-font) !important;
  letter-spacing: normal !important;
}
:is(.v-application, .v-overlay-container)
  :is(
    .v-btn,
    .v-chip,
    .v-messages,
    .v-field,
    .v-label,
    .v-list-item-title,
    .v-list-item-subtitle,
    .v-stepper-item,
    .v-card-title,
    .v-card-subtitle,
    .v-card-text,
    .v-alert,
    .v-alert-title,
    .v-tab
  ) {
  letter-spacing: normal !important;
}
.v-application a:not(.v-btn):not(.v-list-item):not(.brand):not(.app-version) {
  color: rgb(var(--v-theme-primary));
}
/* Vuetify 4 rounds container widths down; pages use the full width as in capi-navigator. */
.v-main .v-container {
  max-width: 1800px;
}
.page-title {
  font-size: 1.75rem;
  font-weight: 700;
  letter-spacing: -0.01em !important;
  line-height: 1.2;
}
:is(.v-application, .v-overlay-container) .v-window-item {
  padding-top: 8px;
}
:is(.v-application, .v-overlay-container)
  .v-switch
  .v-selection-control:not(.v-selection-control--dirty)
  .v-switch__track {
  opacity: 1;
  background: rgb(var(--v-theme-surface-variant));
  box-shadow: inset 0 0 0 1px rgba(var(--v-border-color), 0.35);
}
.table-card {
  overflow: hidden;
}
.mono {
  font-family: var(--mono-font);
  font-size: 0.8125rem;
}
</style>

<style scoped>
.sidebar {
  background: rgb(var(--v-theme-background)) !important;
}
.topbar {
  background: rgb(var(--v-theme-background)) !important;
  border-bottom: thin solid rgba(var(--v-border-color), var(--v-border-opacity));
}
.brand {
  text-decoration: none;
  color: inherit;
}
.brand-title {
  font-weight: 800;
  font-size: 1.15rem;
  line-height: 1.1;
}
.brand-subtitle {
  font-size: 0.6875rem;
  opacity: 0.75;
  white-space: nowrap;
}
.sidebar :deep(.v-list-item__spacer) {
  width: 14px !important;
}
.nav-heading {
  font-size: 0.7rem;
  font-weight: 600;
  letter-spacing: 0.08em !important;
  text-transform: uppercase;
}
.sidebar :deep(.v-list-item--active) {
  background: rgb(var(--v-theme-surface-variant));
  color: rgb(var(--v-theme-on-surface));
}
.sidebar :deep(.v-list-item--active .v-list-item__overlay) {
  opacity: 0;
}
.sidebar :deep(.v-list-item--active .v-icon) {
  color: rgb(var(--v-theme-primary));
}
</style>
