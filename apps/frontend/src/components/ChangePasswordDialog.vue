<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { MIN_PASSWORD_LENGTH } from '@certdeck/shared';
import { useAuthStore } from '../stores/auth.js';
import ErrorAlert from './ErrorAlert.vue';

/** FR-AUTH-11/12: own password change, current password required. */
const open = defineModel<boolean>({ default: false });
const auth = useAuthStore();
const current = ref('');
const next = ref('');
const repeat = ref('');
const busy = ref(false);
const error = ref<unknown>(null);
const done = ref(false);
watch(open, (v) => {
  if (v) {
    current.value = next.value = repeat.value = '';
    error.value = null;
    done.value = false;
  }
});
const rules = {
  length: (v: string) =>
    v.length >= MIN_PASSWORD_LENGTH || `At least ${MIN_PASSWORD_LENGTH} characters`,
  same: (v: string) => v === next.value || 'Passwords do not match',
};
const valid = computed(
  () => !!current.value && rules.length(next.value) === true && rules.same(repeat.value) === true,
);

async function submit(): Promise<void> {
  busy.value = true;
  error.value = null;
  try {
    await auth.changePassword(current.value, next.value);
    done.value = true;
    current.value = next.value = repeat.value = '';
  } catch (err) {
    error.value = err;
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <v-dialog v-model="open" max-width="440">
    <v-card title="Change password">
      <v-card-text>
        <v-alert v-if="done" type="success" variant="tonal" density="compact"
          >Your password was changed.</v-alert
        >
        <template v-else>
          <v-text-field
            v-model="current"
            type="password"
            label="Current password"
            autocomplete="current-password"
          />
          <v-text-field
            v-model="next"
            type="password"
            label="New password"
            autocomplete="new-password"
            :rules="[rules.length]"
            class="mt-3"
          />
          <v-text-field
            v-model="repeat"
            type="password"
            label="Repeat new password"
            autocomplete="new-password"
            :rules="[rules.same]"
            class="mt-3"
          />
          <ErrorAlert v-if="error" :error="error" class="mt-3" />
        </template>
      </v-card-text>
      <v-card-actions>
        <v-spacer />
        <v-btn variant="text" @click="open = false">{{ done ? 'Close' : 'Cancel' }}</v-btn>
        <v-btn
          v-if="!done"
          color="primary"
          variant="flat"
          :disabled="!valid"
          :loading="busy"
          @click="submit"
          >Change password</v-btn
        >
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>
