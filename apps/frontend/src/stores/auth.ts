import { defineStore } from 'pinia';
import { ref } from 'vue';
import {
  AuthOptionsSchema,
  LogoutResultSchema,
  MeSchema,
  OkSchema,
  type AuthOptions,
  type LoginBody,
  type Me,
} from '@certdeck/shared';
import { ApiError, api, getJson } from '../api/client.js';

/** Session state of the SPA (§7). In local mode `me` is the anonymous local user. */
export const useAuthStore = defineStore('auth', () => {
  const options = ref<AuthOptions | null>(null);
  const me = ref<Me | null>(null);

  async function loadOptions(refresh = false): Promise<AuthOptions> {
    if (refresh || !options.value) options.value = await getJson('auth/options', AuthOptionsSchema);
    return options.value;
  }

  /** Loads the current user; null if not signed in. */
  async function loadMe(): Promise<Me | null> {
    try {
      me.value = await getJson('auth/me', MeSchema);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) me.value = null;
      else throw err;
    }
    return me.value;
  }

  async function login(body: LoginBody): Promise<Me> {
    me.value = await api('POST', 'auth/login', MeSchema, body);
    return me.value;
  }

  /** Returns the IdP end-session URL for OIDC sessions (FR-AUTH-34). */
  async function logout(): Promise<string | undefined> {
    const res = await api('POST', 'auth/logout', LogoutResultSchema).catch(() => ({
      endSessionUrl: undefined,
    }));
    me.value = null;
    return res.endSessionUrl;
  }

  async function changePassword(currentPassword: string, newPassword: string): Promise<void> {
    await api('POST', 'auth/password', OkSchema, { currentPassword, newPassword });
    await loadMe();
  }

  return { options, me, loadOptions, loadMe, login, logout, changePassword };
});
