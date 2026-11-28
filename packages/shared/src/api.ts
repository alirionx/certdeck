import { z } from 'zod';
import { KubeObjectSchema } from './resources.js';
import {
  CertificateRequestSummarySchema,
  CertificateSummarySchema,
  ChallengeSummarySchema,
  IssuerSummarySchema,
  OrderSummarySchema,
} from './summaries.js';
import { CertificateChainSchema, CertificateInfoSchema, CsrInfoSchema } from './x509.js';

/** Query of list endpoints: comma-separated namespaces, empty = all (FR-GEN-1). */
export const ListQuerySchema = z.object({
  namespace: z
    .string()
    .optional()
    .transform((v) =>
      (v ?? '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    ),
});

export const listResponse = <T extends z.ZodType>(item: T) => z.object({ items: z.array(item) });

export const CertificateListSchema = listResponse(CertificateSummarySchema);
export const CertificateRequestListSchema = listResponse(CertificateRequestSummarySchema);
export const IssuerListSchema = listResponse(IssuerSummarySchema);
export const OrderListSchema = listResponse(OrderSummarySchema);
export const ChallengeListSchema = listResponse(ChallengeSummarySchema);

/** A link to a related object (FR-GEN-2). */
export const RelatedRefSchema = z.object({
  kind: z.string(),
  name: z.string(),
  namespace: z.string().optional(),
  exists: z.boolean().optional(),
  ready: z.string().optional(),
  detail: z.string().optional(),
});
export type RelatedRef = z.infer<typeof RelatedRefSchema>;

/** X.509 data read from a Secret, or why it could not be read. */
export const SecretCertificatesSchema = z.object({
  secretName: z.string(),
  secretNamespace: z.string(),
  found: z.boolean(),
  certificates: CertificateChainSchema.optional(),
  error: z.string().optional(),
});
export type SecretCertificates = z.infer<typeof SecretCertificatesSchema>;

export const CertificateDetailSchema = z.object({
  object: KubeObjectSchema,
  summary: CertificateSummarySchema,
  secret: SecretCertificatesSchema,
  related: z.array(RelatedRefSchema),
});
export type CertificateDetail = z.infer<typeof CertificateDetailSchema>;

export const CertificateRequestDetailSchema = z.object({
  object: KubeObjectSchema,
  summary: CertificateRequestSummarySchema,
  csr: CsrInfoSchema.optional(),
  csrError: z.string().optional(),
  certificate: z.array(CertificateInfoSchema).optional(),
  ca: z.array(CertificateInfoSchema).optional(),
  related: z.array(RelatedRefSchema),
});
export type CertificateRequestDetail = z.infer<typeof CertificateRequestDetailSchema>;

export const IssuerDetailSchema = z.object({
  object: KubeObjectSchema,
  summary: IssuerSummarySchema,
  /** CA issuers: the CA certificate from the referenced secret (FR-ISS-2). */
  caSecret: SecretCertificatesSchema.optional(),
  /** Certificates that reference this issuer. */
  issuedCertificates: z.array(CertificateSummarySchema),
  acme: z
    .object({
      server: z.string().optional(),
      email: z.string().optional(),
      accountStatus: z.string().optional(),
      accountURI: z.string().optional(),
      privateKeySecretName: z.string().optional(),
      solvers: z.array(z.string()),
    })
    .optional(),
  related: z.array(RelatedRefSchema),
});
export type IssuerDetail = z.infer<typeof IssuerDetailSchema>;

export const OrderDetailSchema = z.object({
  object: KubeObjectSchema,
  summary: OrderSummarySchema,
  challenges: z.array(ChallengeSummarySchema),
  related: z.array(RelatedRefSchema),
});
export type OrderDetail = z.infer<typeof OrderDetailSchema>;

export const ChallengeDetailSchema = z.object({
  object: KubeObjectSchema,
  summary: ChallengeSummarySchema,
  related: z.array(RelatedRefSchema),
});
export type ChallengeDetail = z.infer<typeof ChallengeDetailSchema>;

export const EventsQuerySchema = z.object({
  kind: z.string().min(1).max(64),
  namespace: z.string().max(63).optional(),
  name: z.string().min(1).max(253),
});

// --- Dashboard (§4.2) ---------------------------------------------------------------------

export const ExpiringItemSchema = z.object({
  source: z.enum(['certificate', 'imported']),
  name: z.string(),
  namespace: z.string(),
  notAfter: z.string(),
  subject: z.string().optional(),
  secretName: z.string().optional(),
});
export type ExpiringItem = z.infer<typeof ExpiringItemSchema>;

export const ProblemItemSchema = z.object({
  kind: z.enum(['Certificate', 'Issuer', 'ClusterIssuer']),
  name: z.string(),
  namespace: z.string().optional(),
  ready: z.string(),
  reason: z.string().optional(),
  message: z.string().optional(),
});
export type ProblemItem = z.infer<typeof ProblemItemSchema>;

export const DashboardSchema = z.object({
  certificates: z.object({ total: z.number(), ready: z.number(), notReady: z.number() }),
  issuers: z.number(),
  clusterIssuers: z.number(),
  pendingRequests: z.number(),
  expiringSoon: z.array(ExpiringItemSchema),
  problems: z.array(ProblemItemSchema),
  expiryWarningDays: z.number(),
});
export type Dashboard = z.infer<typeof DashboardSchema>;

// --- Secrets picker (§9) -------------------------------------------------------------------

export const SecretListQuerySchema = z.object({
  namespace: z.string().max(63).optional(),
  type: z.string().max(128).optional(),
});
export const SecretListSchema = listResponse(
  z.object({
    name: z.string(),
    namespace: z.string(),
    type: z.string().optional(),
    creationTimestamp: z.string().optional(),
  }),
);

// --- Writes (M2) ----------------------------------------------------------------------------

/** `?dryRun=true` on create/update endpoints (FR-GEN-3: server-side validation). */
export const DryRunQuerySchema = z.object({
  dryRun: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
});

export const DeleteCertificateQuerySchema = z.object({
  deleteSecret: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
});

/** "Create from YAML" and "Edit YAML" (FR-GEN-3, FR-GEN-4). */
export const YamlApplyBodySchema = z.object({
  yaml: z
    .string()
    .min(1)
    .max(1024 * 1024),
  dryRun: z.boolean().default(false),
  /** create: fail if it exists; replace: update an existing object (needs resourceVersion). */
  mode: z.enum(['create', 'replace']).default('create'),
});
export type YamlApplyBody = z.input<typeof YamlApplyBodySchema>;

export const YamlApplyResultSchema = z.object({
  dryRun: z.boolean(),
  results: z.array(
    z.object({
      kind: z.string(),
      name: z.string(),
      namespace: z.string().optional(),
      action: z.enum(['created', 'replaced']),
    }),
  ),
});
export type YamlApplyResult = z.infer<typeof YamlApplyResultSchema>;

/** Approve / deny a CertificateRequest (FR-CR-3); reason and message are mandatory. */
export const ApprovalBodySchema = z.object({
  reason: z
    .string()
    .min(1, 'Reason is required')
    .max(128)
    .regex(/^[A-Za-z][A-Za-z0-9.-]*$/, 'Use a short CamelCase reason, e.g. ApprovedByAdmin'),
  message: z.string().min(1, 'Message is required').max(1024),
});
export type ApprovalBody = z.infer<typeof ApprovalBodySchema>;

/** Inline "create secret" for solver credentials (FR-ISS-3). Data is write-only. */
export const CreateSecretBodySchema = z.object({
  namespace: z.string().min(1).max(63),
  name: z.string().min(1).max(253),
  data: z
    .record(z.string().regex(/^[-._a-zA-Z0-9]+$/, 'Invalid key'), z.string().max(64 * 1024))
    .refine((d) => Object.keys(d).length > 0, 'At least one key is required'),
});
export type CreateSecretBody = z.infer<typeof CreateSecretBodySchema>;

export const SecretMetaSchema = z.object({
  name: z.string(),
  namespace: z.string(),
  type: z.string().optional(),
  keys: z.array(z.string()),
});

export const OkSchema = z.object({ ok: z.literal(true) });

// --- CAs (M3, §5) ----------------------------------------------------------------------------

/** POST /cas: the (possibly edited) YAML of the review step (FR-CA-1 step 4). */
export const CreateCaBodySchema = z.object({
  name: z.string().min(1).max(253),
  yaml: z
    .string()
    .min(1)
    .max(256 * 1024),
  dryRun: z.boolean().default(false),
});
export type CreateCaBody = z.infer<typeof CreateCaBodySchema>;

export const CreateCaResultSchema = z.object({
  dryRun: z.boolean(),
  created: z.array(
    z.object({ kind: z.string(), name: z.string(), namespace: z.string().optional() }),
  ),
  /** Objects that already existed and were reused (the shared bootstrap ClusterIssuer). */
  reused: z.array(z.object({ kind: z.string(), name: z.string() })),
});
export type CreateCaResult = z.infer<typeof CreateCaResultSchema>;

/** One CA group (FR-CA-4), identified by the `certdeck.io/ca` label. */
export const CaSummarySchema = z.object({
  name: z.string(),
  /** `cluster` or the namespace of the Issuer. */
  scope: z.string(),
  issuer: IssuerSummarySchema.optional(),
  certificate: CertificateSummarySchema.optional(),
  /** root, intermediate, or imported (an issuer over an imported secret). */
  type: z.enum(['root', 'intermediate', 'imported', 'unknown']),
  parent: z.object({ kind: z.string(), name: z.string() }).optional(),
});
export type CaSummary = z.infer<typeof CaSummarySchema>;
export const CaListSchema = listResponse(CaSummarySchema);

export const CaDetailSchema = z.object({
  summary: CaSummarySchema,
  bootstrapIssuer: IssuerSummarySchema.optional(),
  caSecret: SecretCertificatesSchema.optional(),
  issuedCertificates: z.array(CertificateSummarySchema),
});
export type CaDetail = z.infer<typeof CaDetailSchema>;
export const CaParamsSchema = z.object({
  scope: z.string().min(1).max(63),
  name: z.string().min(1).max(253),
});

// --- Import (§6.2) ---------------------------------------------------------------------------

export const ImportWarningSchema = z.object({
  code: z.enum(['NOT_A_CA', 'EXPIRED', 'NOT_YET_VALID', 'CHAIN_ORDER', 'SECRET_EXISTS']),
  message: z.string(),
});
export type ImportWarning = z.infer<typeof ImportWarningSchema>;

/** Multipart fields of /import/ca and /import/certificate (files arrive as text fields). */
export const ImportFieldsSchema = z.object({
  namespace: z.string().min(1).max(63),
  name: z.string().min(1).max(253),
  certificate: z
    .string()
    .min(1, 'A certificate is required')
    .max(512 * 1024),
  privateKey: z
    .string()
    .max(64 * 1024)
    .default(''),
  chain: z
    .string()
    .max(512 * 1024)
    .default(''),
  passphrase: z.string().max(1024).default(''),
  /** Only analyse, do not write (validation step of the UI). */
  dryRun: z.enum(['true', 'false']).default('false'),
  /** Warnings the user explicitly accepted (FR-IMP-1: not a CA, expired; FR-IMP-5: overwrite). */
  confirm: z.string().default(''),
  /** CA import: also create a CA issuer (FR-IMP-1). */
  issuerKind: z.enum(['', 'Issuer', 'ClusterIssuer']).default(''),
  issuerName: z.string().max(253).default(''),
});
export type ImportFields = z.input<typeof ImportFieldsSchema>;

export const ImportResultSchema = z.object({
  dryRun: z.boolean(),
  certificate: CertificateInfoSchema,
  chain: z.array(CertificateInfoSchema),
  hasPrivateKey: z.boolean(),
  keyMatches: z.boolean().optional(),
  warnings: z.array(ImportWarningSchema),
  /** Warnings that still need confirmation; non-empty means nothing was written. */
  unconfirmed: z.array(ImportWarningSchema.shape.code),
  secret: z.object({
    name: z.string(),
    namespace: z.string(),
    type: z.string(),
    written: z.boolean(),
  }),
  issuer: z.object({ kind: z.string(), name: z.string(), written: z.boolean() }).optional(),
});
export type ImportResult = z.infer<typeof ImportResultSchema>;

export const ImportedSummarySchema = z.object({
  name: z.string(),
  namespace: z.string(),
  subject: z.string().optional(),
  notAfter: z.string().optional(),
  isCA: z.boolean(),
  hasKey: z.boolean(),
  sha256: z.string().optional(),
  creationTimestamp: z.string().optional(),
});
export type ImportedSummary = z.infer<typeof ImportedSummarySchema>;
export const ImportedListSchema = listResponse(ImportedSummarySchema);
export const ImportedDetailSchema = z.object({
  summary: ImportedSummarySchema,
  secret: SecretCertificatesSchema,
  /** Issuers that use this secret. */
  issuers: z.array(IssuerSummarySchema),
});
export type ImportedDetail = z.infer<typeof ImportedDetailSchema>;

// --- Export (§6.3) ---------------------------------------------------------------------------

export const ExportFormatSchema = z.enum(['tls.crt', 'ca.crt', 'fullchain.pem', 'tls.key', 'zip']);
export type ExportFormat = z.infer<typeof ExportFormatSchema>;

/** FR-EXP-2..5: POST body; the key needs explicit consent, CA keys need the typed name. */
export const ExportBodySchema = z.object({
  format: ExportFormatSchema,
  includeKey: z.boolean().default(false),
  confirmName: z.string().max(253).optional(),
});
export type ExportBody = z.input<typeof ExportBodySchema>;
