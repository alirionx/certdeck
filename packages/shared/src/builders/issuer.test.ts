import { describe, expect, it } from 'vitest';
import {
  ACME_SERVERS,
  buildIssuer,
  buildSolver,
  issuerTemplate,
  issuerToForm,
  solverToForm,
  type SolverForm,
} from './issuer.js';

describe('buildIssuer (FR-ISS-3)', () => {
  it('builds SelfSigned and CA issuers', () => {
    expect(buildIssuer({ type: 'SelfSigned', kind: 'ClusterIssuer', name: 'self' })).toEqual({
      apiVersion: 'cert-manager.io/v1',
      kind: 'ClusterIssuer',
      metadata: { name: 'self' },
      spec: { selfSigned: {} },
    });
    expect(
      buildIssuer({
        type: 'CA',
        kind: 'Issuer',
        name: 'ca',
        namespace: 'team-a',
        secretName: 'ca-key',
      }),
    ).toEqual({
      apiVersion: 'cert-manager.io/v1',
      kind: 'Issuer',
      metadata: { name: 'ca', namespace: 'team-a' },
      spec: { ca: { secretName: 'ca-key' } },
    });
  });

  it('requires a namespace for Issuers', () => {
    expect(() => buildIssuer({ type: 'SelfSigned', kind: 'Issuer', name: 'x' })).toThrow(
      /namespace/,
    );
  });

  it('builds a Let’s Encrypt staging ACME ClusterIssuer with HTTP-01 Ingress (§15)', () => {
    expect(
      buildIssuer({
        type: 'ACME',
        kind: 'ClusterIssuer',
        name: 'letsencrypt-staging',
        server: ACME_SERVERS['letsencrypt-staging'],
        email: 'ops@example.com',
        privateKeySecretName: 'letsencrypt-staging-account',
        solvers: [{ type: 'http01-ingress', ingressClassName: 'nginx' }],
      }),
    ).toMatchInlineSnapshot(`
      {
        "apiVersion": "cert-manager.io/v1",
        "kind": "ClusterIssuer",
        "metadata": {
          "name": "letsencrypt-staging",
        },
        "spec": {
          "acme": {
            "email": "ops@example.com",
            "privateKeySecretRef": {
              "name": "letsencrypt-staging-account",
            },
            "server": "https://acme-staging-v02.api.letsencrypt.org/directory",
            "solvers": [
              {
                "http01": {
                  "ingress": {
                    "ingressClassName": "nginx",
                  },
                },
              },
            ],
          },
        },
      }
    `);
  });

  it('keeps other fields of an edited issuer and switches the type', () => {
    const existing = buildIssuer({ type: 'SelfSigned', kind: 'ClusterIssuer', name: 'x' });
    existing.metadata.resourceVersion = '7';
    (existing.spec as Record<string, unknown>).extra = 1;
    const edited = buildIssuer(
      { type: 'CA', kind: 'ClusterIssuer', name: 'x', secretName: 's' },
      existing,
    );
    expect(edited.spec).toEqual({ extra: 1, ca: { secretName: 's' } });
    expect(edited.metadata.resourceVersion).toBe('7');
  });
});

describe('buildSolver (FR-ISS-3)', () => {
  it.each([
    [
      {
        type: 'http01-gateway',
        parentRefs: [{ name: 'gw', namespace: 'gateway-system', sectionName: 'https' }],
      },
      {
        http01: {
          gatewayHTTPRoute: {
            parentRefs: [
              { name: 'gw', namespace: 'gateway-system', sectionName: 'https', kind: 'Gateway' },
            ],
          },
        },
      },
    ],
    [
      { type: 'dns01-cloudflare', apiTokenSecretRef: { name: 'cf', key: 'api-token' } },
      { dns01: { cloudflare: { apiTokenSecretRef: { name: 'cf', key: 'api-token' } } } },
    ],
    [
      {
        type: 'dns01-route53',
        region: 'eu-central-1',
        accessKeyIDSecretRef: { name: '', key: '' },
      },
      { dns01: { route53: { region: 'eu-central-1' } } },
    ],
    [
      {
        type: 'dns01-azuredns',
        subscriptionID: 's',
        resourceGroupName: 'rg',
        hostedZoneName: 'example.com',
        managedIdentityClientID: 'mi',
      },
      {
        dns01: {
          azureDNS: {
            subscriptionID: 's',
            resourceGroupName: 'rg',
            hostedZoneName: 'example.com',
            managedIdentity: { clientID: 'mi' },
          },
        },
      },
    ],
    [
      {
        type: 'dns01-clouddns',
        project: 'p',
        serviceAccountSecretRef: { name: 'sa', key: 'key.json' },
      },
      {
        dns01: {
          cloudDNS: { project: 'p', serviceAccountSecretRef: { name: 'sa', key: 'key.json' } },
        },
      },
    ],
    [
      {
        type: 'dns01-rfc2136',
        nameserver: '1.2.3.4:53',
        tsigKeyName: 'k',
        tsigAlgorithm: 'HMACSHA512',
        tsigSecretSecretRef: { name: 't', key: 'secret' },
      },
      {
        dns01: {
          rfc2136: {
            nameserver: '1.2.3.4:53',
            tsigKeyName: 'k',
            tsigAlgorithm: 'HMACSHA512',
            tsigSecretSecretRef: { name: 't', key: 'secret' },
          },
        },
      },
    ],
    [
      {
        type: 'other',
        solver: { dns01: { webhook: { groupName: 'acme.example', solverName: 'x' } } },
      },
      { dns01: { webhook: { groupName: 'acme.example', solverName: 'x' } } },
    ],
  ] as const)('%j', (input, expected) => {
    expect(buildSolver(input as never)).toEqual(expected);
  });

  it('adds selectors (dnsZones, dnsNames)', () => {
    expect(
      buildSolver({
        type: 'http01-ingress',
        ingressClassName: '',
        selector: { dnsZones: ['example.com'], dnsNames: [] },
      }),
    ).toEqual({ selector: { dnsZones: ['example.com'] }, http01: { ingress: {} } });
  });

  it('requires credentials where cert-manager does', () => {
    expect(() =>
      buildSolver({ type: 'dns01-cloudflare', apiTokenSecretRef: { name: '', key: '' } }),
    ).toThrow();
  });
});

describe('issuerTemplate (FR-ISS-4)', () => {
  it.each(['Vault', 'Venafi', 'External'] as const)('%s', (t) => {
    expect(issuerTemplate(t, 'Issuer', 'team-a')).toContain('namespace: team-a');
    expect(issuerTemplate(t, 'ClusterIssuer')).not.toContain('namespace:');
  });
});

describe('issuerToForm / solverToForm (edit)', () => {
  it('round-trips every form-supported solver', () => {
    const solvers: SolverForm[] = [
      {
        type: 'http01-ingress',
        ingressClassName: 'nginx',
        selector: { dnsZones: ['a.example'], dnsNames: [] },
      },
      {
        type: 'http01-gateway',
        parentRefs: [{ name: 'gw', namespace: 'gw-ns', sectionName: '' }],
        selector: { dnsZones: [], dnsNames: [] },
      },
      {
        type: 'dns01-cloudflare',
        email: '',
        apiTokenSecretRef: { name: 'cf', key: 'token' },
        selector: { dnsZones: [], dnsNames: [] },
      },
      {
        type: 'dns01-rfc2136',
        nameserver: 'ns:53',
        tsigKeyName: 'k',
        tsigAlgorithm: 'HMACSHA256',
        tsigSecretSecretRef: { name: 't', key: 's' },
        selector: { dnsZones: [], dnsNames: [] },
      },
    ];
    const built = buildIssuer({
      type: 'ACME',
      kind: 'Issuer',
      name: 'le',
      namespace: 'team-a',
      server: 'https://acme.example/dir',
      email: 'a@b.example',
      privateKeySecretName: 'le-key',
      solvers,
    });
    const form = issuerToForm(built)!;
    expect(buildIssuer(form)).toEqual(built);
  });

  it('falls back to "other" for solver features the form does not cover', () => {
    const raw = { http01: { ingress: { ingressClassName: 'nginx', podTemplate: { spec: {} } } } };
    expect(solverToForm(raw)).toEqual({ type: 'other', solver: raw });
    expect(solverToForm({ dns01: { webhook: { groupName: 'x' } } }).type).toBe('other');
  });

  it('returns undefined for issuer types without a form', () => {
    expect(
      issuerToForm({
        apiVersion: 'cert-manager.io/v1',
        kind: 'Issuer',
        metadata: { name: 'v' },
        spec: { vault: {} },
      }),
    ).toBeUndefined();
    expect(
      issuerToForm(buildIssuer({ type: 'SelfSigned', kind: 'ClusterIssuer', name: 's' })),
    ).toEqual({
      type: 'SelfSigned',
      kind: 'ClusterIssuer',
      name: 's',
      namespace: '',
    });
  });
});
