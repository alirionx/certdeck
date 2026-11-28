#!/usr/bin/env bash
# Regenerates the TEST-ONLY fixtures. Never use these keys outside of tests.
set -euo pipefail
cd "$(dirname "$0")"
D=3650

# Root CA (RSA 2048)
openssl req -x509 -newkey rsa:2048 -nodes -keyout test-root-ca.key -out test-root-ca.crt -days $D \
  -subj "/CN=certdeck TEST Root CA/O=certdeck tests" \
  -addext "basicConstraints=critical,CA:TRUE" -addext "keyUsage=critical,keyCertSign,cRLSign" 2>/dev/null

# Intermediate CA (ECDSA P-256), path length 0
openssl req -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes -keyout test-int-ca.key -out int.csr \
  -subj "/CN=certdeck TEST Intermediate CA/O=certdeck tests" 2>/dev/null
openssl x509 -req -in int.csr -CA test-root-ca.crt -CAkey test-root-ca.key -CAcreateserial -days $D \
  -out test-int-ca.crt -extfile <(printf 'basicConstraints=critical,CA:TRUE,pathlen:0\nkeyUsage=critical,keyCertSign,cRLSign\n') 2>/dev/null

# Leaf (ECDSA P-384) with all SAN types, signed by the intermediate
openssl req -newkey ec -pkeyopt ec_paramgen_curve:P-384 -nodes -keyout test-leaf.key -out leaf.csr \
  -subj "/CN=web.test.example/O=certdeck tests/OU=QA/C=DE/L=Berlin" 2>/dev/null
openssl x509 -req -in leaf.csr -CA test-int-ca.crt -CAkey test-int-ca.key -CAcreateserial -days 365 \
  -out test-leaf.crt -extfile <(printf 'basicConstraints=CA:FALSE\nkeyUsage=critical,digitalSignature,keyEncipherment\nextendedKeyUsage=serverAuth,clientAuth\nsubjectAltName=DNS:web.test.example,DNS:www.test.example,IP:10.0.0.1,URI:spiffe://test/web,email:ops@test.example\n') 2>/dev/null

# Ed25519 self-signed
openssl req -x509 -newkey ed25519 -nodes -keyout test-ed25519.key -out test-ed25519.crt -days $D \
  -subj "/CN=ed25519.test.example" -addext "subjectAltName=DNS:ed25519.test.example" 2>/dev/null

# CSR as cert-manager would send it (RSA 3072, SANs, usages)
openssl req -new -newkey rsa:3072 -nodes -keyout /dev/null -out test-request.csr \
  -subj "/CN=api.test.example" \
  -addext "subjectAltName=DNS:api.test.example,IP:192.168.1.10" \
  -addext "keyUsage=critical,digitalSignature,keyEncipherment" \
  -addext "extendedKeyUsage=serverAuth" 2>/dev/null

# Encrypted PKCS#8 key (passphrase "test-passphrase") and a legacy PKCS#1 RSA key
openssl pkcs8 -topk8 -in test-leaf.key -out test-leaf-encrypted.key -v2 aes-256-cbc -passout pass:test-passphrase
openssl pkey -in test-root-ca.key -traditional -out test-root-ca-pkcs1.key

# An expired certificate
openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes -keyout test-expired.key -out test-expired.crt \
  -subj "/CN=expired.test.example" -not_before 20200101000000Z -not_after 20210101000000Z 2>/dev/null

rm -f int.csr leaf.csr ./*.srl
