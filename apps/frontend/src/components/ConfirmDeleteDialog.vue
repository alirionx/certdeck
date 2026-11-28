<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import ErrorAlert from './ErrorAlert.vue';

/**
 * FR-GEN-5: delete with confirmation; cluster-scoped and CA resources require typing the name.
 * The parent performs the delete in `action` and the dialog shows its error.
 */
const props = defineProps<{
  kind: string;
  name: string;
  namespace?: string;
  requireTyping?: boolean;
  action: () => Promise<void>;
}>();
const emit = defineEmits<{ deleted: [] }>();
const open = defineModel<boolean>({ default: false });
const typed = ref('');
const busy = ref(false);
const error = ref<unknown>(null);

watch(open, (v) => {
  if (v) {
    typed.value = '';
    error.value = null;
  }
});
const canDelete = computed(() => !props.requireTyping || typed.value === props.name);

async function confirm(): Promise<void> {
  busy.value = true;
  error.value = null;
  try {
    await props.action();
    open.value = false;
    emit('deleted');
  } catch (err) {
    error.value = err;
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <v-dialog v-model="open" max-width="520">
    <v-card :title="`Delete ${kind}?`">
      <v-card-text>
        <p class="mb-3">
          <strong>{{ namespace ? `${namespace}/` : '' }}{{ name }}</strong> will be deleted. This
          cannot be undone.
        </p>
        <slot />
        <v-text-field
          v-if="requireTyping"
          v-model="typed"
          :label="`Type ${name} to confirm`"
          autocomplete="off"
          class="mt-3"
          data-testid="confirm-name"
        />
        <ErrorAlert v-if="error" :error="error" class="mt-3" />
      </v-card-text>
      <v-card-actions>
        <v-spacer />
        <v-btn variant="text" @click="open = false">Cancel</v-btn>
        <v-btn
          color="error"
          variant="flat"
          :disabled="!canDelete"
          :loading="busy"
          data-testid="confirm-delete"
          @click="confirm"
          >Delete</v-btn
        >
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>
