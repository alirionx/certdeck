import { computed, type Ref } from 'vue';
import type { z } from 'zod';

/**
 * Validates a form model with its shared Zod schema and exposes messages per path
 * (e.g. `errors.value['privateKey.size']`). The backend and the API server validate again.
 */
export function useFormErrors<T>(schema: z.ZodType, model: Ref<T>, touched: Ref<boolean>) {
  const result = computed(() => schema.safeParse(model.value));
  const errors = computed<Record<string, string>>(() => {
    const r = result.value;
    if (r.success || !touched.value) return {};
    const out: Record<string, string> = {};
    for (const i of r.error.issues) {
      const k = i.path.join('.');
      out[k] ??= i.message;
    }
    return out;
  });
  const valid = computed(() => result.value.success);
  return { errors, valid };
}
