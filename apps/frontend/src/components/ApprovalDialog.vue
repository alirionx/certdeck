<script setup lang="ts">
import { ref, watch } from 'vue';
import { ApprovalBodySchema } from '@certdeck/shared';
import { apiVoid } from '../api/client.js';
import ErrorAlert from './ErrorAlert.vue';

/** FR-CR-3: approve or deny with mandatory reason and message. */
const props = defineProps<{ ns: string; name: string; decision: 'approve' | 'deny' }>();
const emit = defineEmits<{ done: [] }>();
const open = defineModel<boolean>({ default: false });
const reason = ref('');
const message = ref('');
const busy = ref(false);
const error = ref<unknown>(null);

watch(open, (v) => {
  if (v) {
    reason.value = props.decision === 'approve' ? 'ApprovedByCertdeck' : 'DeniedByCertdeck';
    message.value = '';
    error.value = null;
  }
});

const rules = {
  reason: (v: string) =>
    ApprovalBodySchema.shape.reason.safeParse(v).error?.issues[0]?.message ?? true,
  message: (v: string) => !!v.trim() || 'Message is required',
};

async function submit(): Promise<void> {
  busy.value = true;
  error.value = null;
  try {
    await apiVoid('POST', `certificaterequests/${props.ns}/${props.name}/${props.decision}`, {
      reason: reason.value,
      message: message.value,
    });
    open.value = false;
    emit('done');
  } catch (err) {
    error.value = err;
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <v-dialog v-model="open" max-width="520">
    <v-card :title="decision === 'approve' ? 'Approve request' : 'Deny request'">
      <v-card-text>
        <p class="mb-4">
          {{ decision === 'approve' ? 'Approving lets the issuer sign' : 'Denying stops' }}
          <strong>{{ ns }}/{{ name }}</strong
          >. The decision cannot be changed afterwards.
        </p>
        <v-text-field v-model="reason" label="Reason" :rules="[rules.reason]" />
        <v-textarea
          v-model="message"
          label="Message"
          rows="2"
          :rules="[rules.message]"
          class="mt-3"
        />
        <ErrorAlert v-if="error" :error="error" class="mt-3" />
      </v-card-text>
      <v-card-actions>
        <v-spacer />
        <v-btn variant="text" @click="open = false">Cancel</v-btn>
        <v-btn
          :color="decision === 'approve' ? 'success' : 'error'"
          variant="flat"
          :loading="busy"
          :disabled="rules.reason(reason) !== true || rules.message(message) !== true"
          @click="submit"
          >{{ decision === 'approve' ? 'Approve' : 'Deny' }}</v-btn
        >
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>
