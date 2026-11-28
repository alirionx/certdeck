import type { Pinia } from 'pinia';
import { createRouter, createWebHistory, type RouteRecordRaw } from 'vue-router';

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
  }
}

const placeholder = () => import('../views/PlaceholderView.vue');

// FR-UI-3: Dashboard · Certificates · Certificate Requests · Issuers · Cluster Issuers · CAs ·
// Imported Certificates · ACME (Orders, Challenges) · Settings (Users, Authentication, About).
export const routes: RouteRecordRaw[] = [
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
    component: placeholder,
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
    component: placeholder,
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
    component: placeholder,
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
    component: placeholder,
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
    component: placeholder,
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
    component: placeholder,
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
    component: placeholder,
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
    component: placeholder,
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
    component: placeholder,
    meta: { title: 'Users', icon: 'mdi-account-multiple-outline', navGroup: 'settings' },
  },
  {
    path: '/settings/authentication',
    name: 'authentication',
    component: placeholder,
    meta: { title: 'Authentication', icon: 'mdi-shield-account-outline', navGroup: 'settings' },
  },
  {
    path: '/settings/about',
    name: 'about',
    component: () => import('../views/AboutView.vue'),
    meta: { title: 'About / System', icon: 'mdi-information-outline', navGroup: 'settings' },
  },
  {
    path: '/:pathMatch(.*)*',
    name: 'not-found',
    component: () => import('../views/NotFoundView.vue'),
  },
];

export function createAppRouter(_pinia: Pinia) {
  return createRouter({ history: createWebHistory(), routes });
}
