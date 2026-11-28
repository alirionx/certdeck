/** One PEM block: its label (e.g. CERTIFICATE) and DER bytes. */
export interface PemBlock {
  label: string;
  der: Buffer;
}

const PEM_RE = /-----BEGIN ([A-Z0-9 ]+)-----([\s\S]*?)-----END \1-----/g;

/** Splits PEM text into its blocks; text outside the blocks is ignored. */
export function parsePemBlocks(text: string): PemBlock[] {
  return [...text.matchAll(PEM_RE)].map((m) => ({
    label: m[1]!,
    der: Buffer.from(m[2]!.replace(/[^A-Za-z0-9+/=]/g, ''), 'base64'),
  }));
}

/** Encodes DER bytes as a PEM block with 64-character lines. */
export function toPem(label: string, der: Buffer): string {
  const b64 = der.toString('base64').replace(/(.{64})/g, '$1\n');
  return `-----BEGIN ${label}-----\n${b64.replace(/\n$/, '')}\n-----END ${label}-----\n`;
}

/** Decodes a base64 Secret value to UTF-8 text. */
export const fromBase64 = (v: string | undefined): string =>
  v ? Buffer.from(v, 'base64').toString('utf8') : '';
