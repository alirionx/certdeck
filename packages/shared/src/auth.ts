import { z } from 'zod';
import { K8sNameSchema } from './names.js';

/** FR-AUTH-11: minimum password length; no other complexity rules. */
export const MIN_PASSWORD_LENGTH = 12;
export const PasswordSchema = z
  .string()
  .min(MIN_PASSWORD_LENGTH, `At least ${MIN_PASSWORD_LENGTH} characters`)
  .max(1024);

/** Usernames are User CR names: lowercase DNS-1123 labels. */
export const UsernameSchema = K8sNameSchema.refine((n) => n.length <= 63 && !n.includes('.'), {
  message: 'Lowercase letters, digits and "-", max. 63 characters',
});

export const LoginBodySchema = z.object({
  username: z.string().min(1).max(253),
  password: z.string().min(1).max(1024),
});
export type LoginBody = z.infer<typeof LoginBodySchema>;

/** Public information for the login page (FR-AUTH-21). */
export const AuthOptionsSchema = z.object({
  authEnabled: z.boolean(),
  localEnabled: z.boolean(),
  oidc: z.object({ displayName: z.string() }).nullable(),
});
export type AuthOptions = z.infer<typeof AuthOptionsSchema>;

export const MeSchema = z.object({
  username: z.string(),
  displayName: z.string().optional(),
  email: z.string().optional(),
  source: z.enum(['local', 'oidc', 'none']),
  authEnabled: z.boolean(),
  /** FR-BOOT-3: the bootstrap user has not changed the generated password yet. */
  bootstrapPasswordHint: z.boolean(),
});
export type Me = z.infer<typeof MeSchema>;

export const ChangePasswordBodySchema = z.object({
  currentPassword: z.string().min(1).max(1024),
  newPassword: PasswordSchema,
});

export const LogoutResultSchema = z.object({ endSessionUrl: z.string().optional() });

// --- Users (§7.5) ---------------------------------------------------------------------------

export const UserSummarySchema = z.object({
  username: z.string(),
  displayName: z.string().optional(),
  email: z.string().optional(),
  source: z.enum(['local', 'oidc']),
  disabled: z.boolean(),
  lastLoginAt: z.string().optional(),
  passwordChangedAt: z.string().optional(),
  oidcIssuer: z.string().optional(),
  bootstrap: z.boolean(),
  creationTimestamp: z.string().optional(),
});
export type UserSummary = z.infer<typeof UserSummarySchema>;
export const UserListSchema = z.object({ items: z.array(UserSummarySchema) });

export const CreateUserBodySchema = z.object({
  username: UsernameSchema,
  displayName: z.string().max(256).default(''),
  email: z.union([z.email(), z.literal('')]).default(''),
  /** Empty: the server generates a password and returns it once (FR-USR-2). */
  password: z.union([PasswordSchema, z.literal('')]).default(''),
});
export type CreateUserBody = z.input<typeof CreateUserBodySchema>;

export const UpdateUserBodySchema = z.object({
  displayName: z.string().max(256).optional(),
  email: z.union([z.email(), z.literal('')]).optional(),
  disabled: z.boolean().optional(),
});
export type UpdateUserBody = z.infer<typeof UpdateUserBodySchema>;

export const ResetPasswordBodySchema = z.object({
  password: z.union([PasswordSchema, z.literal('')]).default(''),
});

/** A generated password is returned exactly once (FR-USR-2). */
export const UserWithPasswordSchema = z.object({
  user: UserSummarySchema,
  generatedPassword: z.string().optional(),
});

// --- OIDC settings (§7.3, FR-AUTH-24) -------------------------------------------------------

export const OidcSettingsSchema = z.object({
  enabled: z.boolean(),
  displayName: z.string().max(128),
  issuerURL: z.union([z.url(), z.literal('')]),
  clientID: z.string().max(256),
  /** True if a client secret is stored; the value itself is never returned. */
  hasClientSecret: z.boolean(),
  redirectURL: z.union([z.url(), z.literal('')]),
  scopes: z.array(z.string().max(64)).max(20),
  usernameClaim: z.string().max(64),
  groupsClaim: z.string().max(64),
  autoProvision: z.boolean(),
  allowedGroups: z.array(z.string().max(256)).max(100),
  allowedEmailDomains: z.array(z.string().max(253)).max(100),
});
export type OidcSettings = z.infer<typeof OidcSettingsSchema>;

/** PUT body: like the settings, plus an optional new client secret (write-only). */
export const OidcSettingsBodySchema = OidcSettingsSchema.omit({ hasClientSecret: true })
  .extend({ clientSecret: z.string().max(4096).optional() })
  .superRefine((s, ctx) => {
    if (s.enabled && !s.issuerURL)
      ctx.addIssue({ code: 'custom', path: ['issuerURL'], message: 'Required when enabled' });
    if (s.enabled && !s.clientID)
      ctx.addIssue({ code: 'custom', path: ['clientID'], message: 'Required when enabled' });
  });
export type OidcSettingsBody = z.input<typeof OidcSettingsBodySchema>;

export const OidcTestBodySchema = z.object({ issuerURL: z.url() });
export const OidcTestResultSchema = z.object({
  ok: z.boolean(),
  issuer: z.string().optional(),
  authorizationEndpoint: z.string().optional(),
  endSessionEndpoint: z.string().optional(),
  error: z.string().optional(),
});
export type OidcTestResult = z.infer<typeof OidcTestResultSchema>;
