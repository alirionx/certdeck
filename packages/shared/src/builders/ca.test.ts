import { describe, expect, it } from 'vitest';
import { CaWizardFormSchema, buildCaObjects } from './ca.js';

describe('buildCaObjects (FR-CA-2..4)', () => {
  it('cluster-wide root CA: shared bootstrap ClusterIssuer, CA certificate, CA ClusterIssuer', () => {
    const set = buildCaObjects(
      {
        scope: 'cluster',
        type: 'root',
        name: 'corp',
        commonName: 'Corp Root CA',
        organization: 'Corp',
        country: 'DE',
      },
      'cert-manager',
    );
    expect(set).toMatchObject({
      issuerKind: 'ClusterIssuer',
      certificateNamespace: 'cert-manager',
      certificateName: 'corp-ca',
      secretName: 'corp-ca',
    });
    expect(set.objects).toMatchInlineSnapshot(`
      [
        {
          "apiVersion": "cert-manager.io/v1",
          "kind": "ClusterIssuer",
          "metadata": {
            "labels": {
              "app.kubernetes.io/managed-by": "certdeck",
            },
            "name": "certdeck-selfsigned",
          },
          "spec": {
            "selfSigned": {},
          },
        },
        {
          "apiVersion": "cert-manager.io/v1",
          "kind": "Certificate",
          "metadata": {
            "labels": {
              "app.kubernetes.io/managed-by": "certdeck",
              "certdeck.io/ca": "corp",
            },
            "name": "corp-ca",
            "namespace": "cert-manager",
          },
          "spec": {
            "commonName": "Corp Root CA",
            "duration": "87600h",
            "isCA": true,
            "issuerRef": {
              "group": "cert-manager.io",
              "kind": "ClusterIssuer",
              "name": "certdeck-selfsigned",
            },
            "privateKey": {
              "algorithm": "ECDSA",
              "rotationPolicy": "Always",
              "size": 256,
            },
            "secretName": "corp-ca",
            "secretTemplate": {
              "labels": {
                "app.kubernetes.io/managed-by": "certdeck",
                "certdeck.io/ca": "corp",
              },
            },
            "subject": {
              "countries": [
                "DE",
              ],
              "organizations": [
                "Corp",
              ],
            },
            "usages": [
              "cert sign",
              "crl sign",
              "digital signature",
            ],
          },
        },
        {
          "apiVersion": "cert-manager.io/v1",
          "kind": "ClusterIssuer",
          "metadata": {
            "labels": {
              "app.kubernetes.io/managed-by": "certdeck",
              "certdeck.io/ca": "corp",
            },
            "name": "corp",
          },
          "spec": {
            "ca": {
              "secretName": "corp-ca",
            },
          },
        },
      ]
    `);
  });

  it('namespaced root CA uses its own bootstrap Issuer', () => {
    const set = buildCaObjects(
      {
        scope: 'namespaced',
        namespace: 'team-a',
        type: 'root',
        name: 'team',
        commonName: 'Team CA',
        key: 'RSA-4096',
      },
      'cert-manager',
    );
    expect(
      set.objects.map((o) => `${o.kind}/${o.metadata.namespace ?? ''}/${o.metadata.name}`),
    ).toEqual([
      'Issuer/team-a/team-selfsigned',
      'Certificate/team-a/team-ca',
      'Issuer/team-a/team',
    ]);
    expect(set.objects[1]!.spec?.privateKey).toEqual({
      algorithm: 'RSA',
      size: 4096,
      rotationPolicy: 'Always',
    });
    expect(set.objects[0]!.metadata.labels?.['certdeck.io/ca']).toBe('team');
  });

  it('intermediate CA is signed by the parent, default 5 years (FR-CA-3)', () => {
    const set = buildCaObjects(
      {
        scope: 'namespaced',
        namespace: 'team-a',
        type: 'intermediate',
        parent: { kind: 'ClusterIssuer', name: 'corp' },
        name: 'team-int',
        commonName: 'Team Intermediate',
        key: 'Ed25519',
        renewBefore: '720h',
      },
      'cert-manager',
    );
    expect(set.objects).toHaveLength(2);
    expect(set.objects[0]!.spec).toMatchObject({
      issuerRef: { name: 'corp', kind: 'ClusterIssuer' },
      duration: '43800h',
      renewBefore: '720h',
      privateKey: { algorithm: 'Ed25519', rotationPolicy: 'Always' },
    });
  });

  it('validates scope, parent and inputs', () => {
    const issues = (f: Parameters<typeof buildCaObjects>[0]) =>
      CaWizardFormSchema.safeParse(f).error?.issues.map((i) => i.path.join('.')) ?? [];
    expect(issues({ scope: 'namespaced', type: 'root', name: 'x', commonName: 'X' })).toEqual([
      'namespace',
    ]);
    expect(issues({ scope: 'cluster', type: 'intermediate', name: 'x', commonName: 'X' })).toEqual([
      'parent',
    ]);
    expect(
      issues({
        scope: 'cluster',
        type: 'intermediate',
        parent: { kind: 'Issuer', name: 'p' },
        name: 'x',
        commonName: 'X',
      }),
    ).toEqual(['parent']);
    expect(
      issues({ scope: 'cluster', type: 'root', name: 'x', commonName: '', country: 'Germany' }),
    ).toEqual(['commonName', 'country']);
    expect(
      issues({ scope: 'cluster', type: 'root', name: 'x'.repeat(53), commonName: 'X' }),
    ).toEqual(['name']);
  });
});
