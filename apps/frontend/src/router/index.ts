import type { Pinia } from 'pinia';
import {
  createRouter,
  createWebHistory,
  type RouteLocationNormalizedLoaded,
  type RouteRecordRaw,
} from 'vue-router';
import { onUnauthorized } from '../api/client.js';
import { useAuthStore } from '../stores/auth.js';

export type NavGroup = 'overview' | 'cert-manager' | 'pki' | 'acme' | 'settings';

declare module 'vue-router' {
  interface RouteMeta {
    /** Title in the navigation drawer; routes without it are not listed. */
    title?: string;
    icon?: string;
    navGroup?: NavGroup;
    /** Disabled in disabled mode (FR-CM-2). */
    requiresCertManager?: boolean;
    /** Reachable without a session (login). */
    public?: boolean;
    /** Navigation entry to highlight on detail pages. */
    navParent?: string;
  }
}

// FR-UI-3: Dashboard · Certificates · Certificate Requests · Issuers · Cluster Issuers · CAs ·
// Imported Certificates · ACME (Orders, Challenges) · Settings (Users, Authentication, About).
export const routes: RouteRecordRaw[] = [
  {
    path: '/login',
    name: 'login',
    component: () => import('../views/LoginView.vue'),
    meta: { public: true },
  },
  {
    path: '/',
    name: 'dashboard',
    component: () => import('../views/DashboardView.vue'),
    meta: {
      title: 'Dashboard',
      icon: 'mdi-view-dashboard-outline',
      navGroup: 'overview',
      requiresCertManager: true,
    },
  },
  {
    path: '/certificates',
    name: 'certificates',
    component: () => import('../views/CertificatesView.vue'),
    meta: {
      title: 'Certificates',
      icon: 'mdi-certificate-outline',
      navGroup: 'cert-manager',
      requiresCertManager: true,
    },
  },
  {
    path: '/certificaterequests',
    name: 'certificaterequests',
    component: () => import('../views/CertificateRequestsView.vue'),
    meta: {
      title: 'Certificate Requests',
      icon: 'mdi-file-sign',
      navGroup: 'cert-manager',
      requiresCertManager: true,
    },
  },
  {
    path: '/issuers',
    name: 'issuers',
    component: () => import('../views/IssuersView.vue'),
    meta: {
      title: 'Issuers',
      icon: 'mdi-stamper',
      navGroup: 'cert-manager',
      requiresCertManager: true,
    },
  },
  {
    path: '/clusterissuers',
    name: 'clusterissuers',
    component: () => import('../views/IssuersView.vue'),
    props: { cluster: true },
    meta: {
      title: 'Cluster Issuers',
      icon: 'mdi-earth',
      navGroup: 'cert-manager',
      requiresCertManager: true,
    },
  },
  {
    path: '/cas',
    name: 'cas',
    component: () => import('../views/CasView.vue'),
    meta: {
      title: 'CAs',
      icon: 'mdi-shield-key-outline',
      navGroup: 'pki',
      requiresCertManager: true,
    },
  },
  {
    path: '/imported',
    name: 'imported',
    component: () => import('../views/ImportedView.vue'),
    meta: {
      title: 'Imported Certificates',
      icon: 'mdi-file-import-outline',
      navGroup: 'pki',
      requiresCertManager: true,
    },
  },
  {
    path: '/acme/orders',
    name: 'orders',
    component: () => import('../views/OrdersView.vue'),
    meta: {
      title: 'Orders',
      icon: 'mdi-receipt-text-outline',
      navGroup: 'acme',
      requiresCertManager: true,
    },
  },
  {
    path: '/acme/challenges',
    name: 'challenges',
    component: () => import('../views/ChallengesView.vue'),
    meta: {
      title: 'Challenges',
      icon: 'mdi-flag-checkered',
      navGroup: 'acme',
      requiresCertManager: true,
    },
  },
  {
    path: '/settings/users',
    name: 'users',
    component: () => import('../views/UsersView.vue'),
    meta: { title: 'Users', icon: 'mdi-account-multiple-outline', navGroup: 'settings' },
  },
  {
    path: '/settings/authentication',
    name: 'authentication',
    component: () => import('../views/AuthSettingsView.vue'),
    meta: { title: 'Authentication', icon: 'mdi-shield-account-outline', navGroup: 'settings' },
  },
  {
    path: '/settings/about',
    name: 'about',
    component: () => import('../views/AboutView.vue'),
    meta: { title: 'About / System', icon: 'mdi-information-outline', navGroup: 'settings' },
  },
  // Forms (M2) and wizards (M3); not listed in the navigation.
  {
    path: '/certificates/new',
    name: 'certificate-new',
    component: () => import('../views/CertificateFormView.vue'),
    meta: { requiresCertManager: true, navParent: 'certificates' },
  },
  {
    path: '/certificates/:ns/:name/edit',
    name: 'certificate-edit',
    component: () => import('../views/CertificateFormView.vue'),
    props: true,
    meta: { requiresCertManager: true, navParent: 'certificates' },
  },
  {
    path: '/issuers/new',
    name: 'issuer-new',
    component: () => import('../views/IssuerFormView.vue'),
    meta: { requiresCertManager: true, navParent: 'issuers' },
  },
  {
    path: '/issuers/:ns/:name/edit',
    name: 'issuer-edit',
    component: () => import('../views/IssuerFormView.vue'),
    props: true,
    meta: { requiresCertManager: true, navParent: 'issuers' },
  },
  {
    path: '/clusterissuers/new',
    name: 'clusterissuer-new',
    component: () => import('../views/IssuerFormView.vue'),
    props: { cluster: true },
    meta: { requiresCertManager: true, navParent: 'clusterissuers' },
  },
  {
    path: '/clusterissuers/:name/edit',
    name: 'clusterissuer-edit',
    component: () => import('../views/IssuerFormView.vue'),
    props: (r) => ({ cluster: true, name: r.params.name }),
    meta: { requiresCertManager: true, navParent: 'clusterissuers' },
  },
  {
    path: '/cas/new',
    name: 'ca-new',
    component: () => import('../views/CaWizardView.vue'),
    meta: { requiresCertManager: true, navParent: 'cas' },
  },
  {
    path: '/import/ca',
    name: 'import-ca',
    component: () => import('../views/ImportView.vue'),
    props: { kind: 'ca' },
    meta: { requiresCertManager: true, navParent: 'imported' },
  },
  {
    path: '/import/certificate',
    name: 'import-certificate',
    component: () => import('../views/ImportView.vue'),
    props: { kind: 'certificate' },
    meta: { requiresCertManager: true, navParent: 'imported' },
  },
  {
    path: '/cas/:scope/:name',
    name: 'ca',
    component: () => import('../views/CaDetailView.vue'),
    props: true,
    meta: { requiresCertManager: true, navParent: 'cas' },
  },
  // Detail views (FR-GEN-2); not listed in the navigation.
  {
    path: '/certificates/:ns/:name',
    name: 'certificate',
    component: () => import('../views/CertificateDetailView.vue'),
    props: true,
    meta: { requiresCertManager: true, navParent: 'certificates' },
  },
  {
    path: '/certificaterequests/:ns/:name',
    name: 'certificaterequest',
    component: () => import('../views/CertificateRequestDetailView.vue'),
    props: true,
    meta: { requiresCertManager: true, navParent: 'certificaterequests' },
  },
  {
    path: '/issuers/:ns/:name',
    name: 'issuer',
    component: () => import('../views/IssuerDetailView.vue'),
    props: true,
    meta: { requiresCertManager: true, navParent: 'issuers' },
  },
  {
    path: '/clusterissuers/:name',
    name: 'clusterissuer',
    component: () => import('../views/IssuerDetailView.vue'),
    props: true,
    meta: { requiresCertManager: true, navParent: 'clusterissuers' },
  },
  {
    path: '/acme/orders/:ns/:name',
    name: 'order',
    component: () => import('../views/OrderDetailView.vue'),
    props: true,
    meta: { requiresCertManager: true, navParent: 'orders' },
  },
  {
    path: '/acme/challenges/:ns/:name',
    name: 'challenge',
    component: () => import('../views/ChallengeDetailView.vue'),
    props: true,
    meta: { requiresCertManager: true, navParent: 'challenges' },
  },
  {
    path: '/imported/:ns/:name',
    name: 'imported-detail',
    component: () => import('../views/ImportedDetailView.vue'),
    props: true,
    meta: { requiresCertManager: true, navParent: 'imported' },
  },
  {
    path: '/:pathMatch(.*)*',
    name: 'not-found',
    component: () => import('../views/NotFoundView.vue'),
  },
];

/**
 * Key for the top-level `<router-view>`. Several routes share a view (Issuers and ClusterIssuers,
 * new and edit forms, Issuer and ClusterIssuer details) and read their props once in setup, so a
 * reused instance would keep the previous route's data. A new path means a new page.
 */
export function viewKey(route: RouteLocationNormalizedLoaded): string {
  return route.path;
}

export function createAppRouter(pinia: Pinia) {
  const router = createRouter({ history: createWebHistory(), routes });
  const auth = useAuthStore(pinia);

  // §7: every page except the login needs a session when authentication is enabled.
  router.beforeEach(async (to) => {
    const options = await auth.loadOptions().catch(() => null);
    if (!options?.authEnabled) {
      if (to.name === 'login') return { path: '/' };
      if (!auth.me) await auth.loadMe().catch(() => null);
      return true;
    }
    if (to.meta.public) return true;
    if (!auth.me) await auth.loadMe().catch(() => null);
    if (!auth.me)
      return { name: 'login', query: to.fullPath !== '/' ? { redirect: to.fullPath } : {} };
    return true;
  });

  // An expired session on any API call leads back to the login (FR-AUTH-31).
  onUnauthorized(() => {
    auth.me = null;
    const current = router.currentRoute.value;
    if (!current.meta.public) {
      void router.replace({ name: 'login', query: { redirect: current.fullPath } });
    }
  });
  return router;
}
