import { YamlApplyResultSchema, type YamlApplyBody } from '@certdeck/shared';
import { api } from './client.js';

/** FR-GEN-3 / FR-GEN-4: server-side validated create or replace from YAML. */
export const applyYaml = (body: YamlApplyBody) =>
  api('POST', 'yaml/apply', YamlApplyResultSchema, body);
