import type { FastifyReply } from 'fastify';
import type { ExportFile } from '../crypto/export.js';

/** Sends a file download (FR-EXP-5). Key material is never cached by browsers or proxies. */
export function sendFile(reply: FastifyReply, file: ExportFile) {
  return reply
    .header('Content-Type', file.contentType)
    .header('Content-Disposition', `attachment; filename="${file.filename}"`)
    .header('Cache-Control', 'no-store')
    .header('Pragma', 'no-cache')
    .send(file.body);
}
