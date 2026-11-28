import { z } from 'zod';

/** Execution mode (§3.1). */
export const RuntimeModeSchema = z.enum(['in-cluster', 'local']);
export type RuntimeMode = z.infer<typeof RuntimeModeSchema>;

/** Response of `GET /api/v1/system/status` (FR-CM-3). */
export const SystemStatusSchema = z.object({
  mode: RuntimeModeSchema,
  authEnabled: z.boolean(),
  certManager: z.object({
    installed: z.boolean(),
    version: z.string().optional(),
    missingResources: z.array(z.string()),
    checkedAt: z.string().optional(),
  }),
  appVersion: z.string(),
  /** Days before expiry that count as "expiring soon" (FR-DASH-2, Helm `ui.expiryWarningDays`). */
  expiryWarningDays: z.number().int().positive(),
  /** cert-manager cluster resource namespace (FR-ISS-5). */
  clusterResourceNamespace: z.string(),
});
export type SystemStatus = z.infer<typeof SystemStatusSchema>;
