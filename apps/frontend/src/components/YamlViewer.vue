<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import { useTheme } from 'vuetify';
import type * as Monaco from 'monaco-editor/editor/editor.api';

/**
 * YAML in Monaco with copy and download (FR-GEN-3), as in capi-navigator. `readonly` false turns
 * it into an editor; the parent owns the text through v-model.
 */
const props = withDefaults(
  defineProps<{ height?: string; filename?: string; readonly?: boolean }>(),
  { height: '520px', filename: 'manifest.yaml', readonly: true },
);
const model = defineModel<string>({ required: true });
const theme = useTheme();
const container = ref<HTMLElement | null>(null);
const editor = shallowRef<Monaco.editor.IStandaloneCodeEditor | null>(null);
const failed = ref(false);
const copied = ref(false);

const monacoTheme = () => (theme.global.current.value.dark ? 'vs-dark' : 'vs');

onMounted(async () => {
  try {
    const { monaco } = await import('../monaco/setup.js');
    if (!container.value) return;
    editor.value = monaco.editor.create(container.value, {
      value: model.value,
      language: 'yaml',
      readOnly: props.readonly,
      domReadOnly: props.readonly,
      theme: monacoTheme(),
      minimap: { enabled: false },
      automaticLayout: true,
      scrollBeyondLastLine: false,
      fontSize: 13,
      tabSize: 2,
    });
    editor.value.onDidChangeModelContent(() => {
      const v = editor.value?.getValue() ?? '';
      if (v !== model.value) model.value = v;
    });
  } catch {
    failed.value = true;
  }
});

watch(model, (v) => {
  if (editor.value && editor.value.getValue() !== v) editor.value.setValue(v);
});
watch(
  () => props.readonly,
  (ro) => editor.value?.updateOptions({ readOnly: ro, domReadOnly: ro }),
);
watch(
  () => theme.global.current.value.dark,
  async () => {
    if (!editor.value) return;
    const { monaco } = await import('../monaco/setup.js');
    monaco.editor.setTheme(monacoTheme());
  },
);
onBeforeUnmount(() => editor.value?.dispose());

async function copy(): Promise<void> {
  await navigator.clipboard?.writeText(model.value);
  copied.value = true;
  setTimeout(() => (copied.value = false), 1500);
}

function download(): void {
  const url = URL.createObjectURL(new Blob([model.value], { type: 'application/yaml' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = props.filename;
  a.click();
  URL.revokeObjectURL(url);
}
</script>

<template>
  <div>
    <div class="d-flex align-center justify-end ga-1 mb-1">
      <slot name="actions" />
      <v-spacer />
      <v-btn size="small" variant="text" prepend-icon="mdi-content-copy" @click="copy">
        {{ copied ? 'Copied' : 'Copy' }}
      </v-btn>
      <v-btn size="small" variant="text" prepend-icon="mdi-download" @click="download"
        >Download</v-btn
      >
    </div>
    <textarea
      v-if="failed"
      v-model="model"
      class="fallback mono"
      :readonly="readonly"
      :style="{ height }"
      aria-label="YAML"
    />
    <div
      v-else
      ref="container"
      class="editor"
      :style="{ height }"
      aria-label="YAML editor"
      data-testid="yaml-viewer"
    />
  </div>
</template>

<style scoped>
.editor,
.fallback {
  border: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  border-radius: 8px;
  overflow: hidden;
}
.fallback {
  width: 100%;
  padding: 8px;
  background: transparent;
  color: inherit;
}
</style>
