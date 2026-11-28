import type { LoginLimiter } from './rate-limit.js';
import type { OidcFlow, OidcService } from './oidc.js';
import type { UserStore } from './users.js';

/** Auth services; absent when authentication is disabled (local mode). */
export interface AuthContext {
  users: UserStore;
  oidc: OidcService;
  limiter: LoginLimiter;
  sessionKey: Buffer;
}

/** The signed-in user of a request. */
export interface RequestUser {
  name: string;
  source: 'local' | 'oidc' | 'none';
}

declare module '@fastify/secure-session' {
  interface SessionData {
    /** Username. */
    user: string;
    src: 'local' | 'oidc';
    /** Issued at (ms) for the absolute lifetime (FR-AUTH-31). */
    iat: number;
    /** Last activity (ms) for the idle timeout. */
    lat: number;
    /** ID token for RP-initiated logout (FR-AUTH-34). */
    idt: string;
    /** Pending OIDC authorization (state, nonce, PKCE verifier). */
    flow: OidcFlow;
  }
}

declare module 'fastify' {
  interface FastifyRequest {
    user: RequestUser | null;
  }
}
