/** Starter YAML for "Create from YAML" (FR-GEN-4). */
export function certificateTemplate(ns: string): string {
  return `apiVersion: cert-manager.io/v1
kind: Certificate
metadata:
  name: example
  namespace: ${ns}
spec:
  secretName: example-tls
  dnsNames:
    - example.com
  issuerRef:
    name: my-issuer
    kind: ClusterIssuer
  privateKey:
    algorithm: ECDSA
    size: 256
    rotationPolicy: Always
`;
}

export function certificateRequestTemplate(ns: string): string {
  return `apiVersion: cert-manager.io/v1
kind: CertificateRequest
metadata:
  name: example
  namespace: ${ns}
spec:
  # base64-encoded PEM CSR, e.g. from: openssl req -new ... | base64 -w0
  request: ""
  issuerRef:
    name: my-issuer
    kind: ClusterIssuer
  usages:
    - digital signature
    - key encipherment
    - server auth
`;
}

export function issuerYamlTemplate(cluster: boolean, ns: string): string {
  return `apiVersion: cert-manager.io/v1
kind: ${cluster ? 'ClusterIssuer' : 'Issuer'}
metadata:
  name: example${cluster ? '' : `\n  namespace: ${ns}`}
spec:
  selfSigned: {}
`;
}
