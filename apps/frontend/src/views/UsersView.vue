<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import {
  MIN_PASSWORD_LENGTH,
  UserListSchema,
  UserWithPasswordSchema,
  UsernameSchema,
  type UserSummary,
} from '@certdeck/shared';
import { api, apiVoid, getJson } from '../api/client.js';
import AuthDisabledCard from '../components/AuthDisabledCard.vue';
import ConfirmDeleteDialog from '../components/ConfirmDeleteDialog.vue';
import CopyBlock from '../components/CopyBlock.vue';
import ErrorAlert from '../components/ErrorAlert.vue';
import PageHeader from '../components/PageHeader.vue';
import { formatAge, formatDateTime, useNow } from '../composables/age.js';
import { useAuthStore } from '../stores/auth.js';

/** §7.5: list, create, edit, reset password, delete. Everyone may do everything (no roles). */
const auth = useAuthStore();
const authEnabled = computed(() => auth.options?.authEnabled ?? false);
const users = ref<UserSummary[]>([]);
const error = ref<unknown>(null);
const loading = ref(false);
const search = ref('');
const now = useNow();

async function load(): Promise<void> {
  if (!authEnabled.value) return;
  loading.value = true;
  try {
    users.value = (await getJson('users', UserListSchema)).items;
    error.value = null;
  } catch (err) {
    error.value = err;
  } finally {
    loading.value = false;
  }
}
onMounted(async () => {
  await auth.loadOptions().catch(() => undefined);
  await load();
});

const headers = [
  { title: 'Username', key: 'username' },
  { title: 'Display name', key: 'displayName' },
  { title: 'Email', key: 'email' },
  { title: 'Source', key: 'source' },
  { title: 'Status', key: 'disabled' },
  { title: 'Last login', key: 'lastLoginAt' },
  { title: '', key: 'actions', sortable: false, align: 'end' as const },
];

// --- create / edit ----------------------------------------------------------------------------
const dialog = ref(false);
const editing = ref<UserSummary | null>(null);
const form = ref({
  username: '',
  displayName: '',
  email: '',
  password: '',
  disabled: false,
  generate: true,
});
const formError = ref<unknown>(null);
const busy = ref(false);
const shownPassword = ref<{ username: string; password: string } | null>(null);

function openCreate(): void {
  editing.value = null;
  form.value = {
    username: '',
    displayName: '',
    email: '',
    password: '',
    disabled: false,
    generate: true,
  };
  formError.value = null;
  dialog.value = true;
}
function openEdit(u: UserSummary): void {
  editing.value = u;
  form.value = {
    username: u.username,
    displayName: u.displayName ?? '',
    email: u.email ?? '',
    password: '',
    disabled: u.disabled,
    generate: true,
  };
  formError.value = null;
  dialog.value = true;
}
const usernameRule = (v: string) => UsernameSchema.safeParse(v).error?.issues[0]?.message ?? true;
const passwordRule = (v: string) =>
  v.length >= MIN_PASSWORD_LENGTH || `At least ${MIN_PASSWORD_LENGTH} characters`;

async function save(): Promise<void> {
  busy.value = true;
  formError.value = null;
  try {
    if (editing.value) {
      await api('PUT', `users/${editing.value.username}`, UserListSchema.shape.items.element, {
        displayName: form.value.displayName,
        email: form.value.email,
        disabled: form.value.disabled,
      });
    } else {
      const res = await api('POST', 'users', UserWithPasswordSchema, {
        username: form.value.username,
        displayName: form.value.displayName,
        email: form.value.email,
        password: form.value.generate ? '' : form.value.password,
      });
      if (res.generatedPassword)
        shownPassword.value = { username: res.user.username, password: res.generatedPassword };
    }
    dialog.value = false;
    await load();
  } catch (err) {
    formError.value = err;
  } finally {
    busy.value = false;
  }
}

// --- reset password ---------------------------------------------------------------------------
const resetFor = ref<UserSummary | null>(null);
const resetGenerate = ref(true);
const resetPassword = ref('');
const resetError = ref<unknown>(null);
async function reset(): Promise<void> {
  if (!resetFor.value) return;
  busy.value = true;
  resetError.value = null;
  try {
    const res = await api(
      'POST',
      `users/${resetFor.value.username}/password`,
      UserWithPasswordSchema,
      {
        password: resetGenerate.value ? '' : resetPassword.value,
      },
    );
    if (res.generatedPassword)
      shownPassword.value = { username: res.user.username, password: res.generatedPassword };
    resetFor.value = null;
    await load();
  } catch (err) {
    resetError.value = err;
  } finally {
    busy.value = false;
  }
}

// --- delete -------------------------------------------------------------------------------------
const deleting = ref<UserSummary | null>(null);
const deleteOpen = computed({
  get: () => !!deleting.value,
  set: (v: boolean) => {
    if (!v) deleting.value = null;
  },
});
const remove = () => apiVoid('DELETE', `users/${deleting.value!.username}`);
const isSelf = (u: UserSummary) => u.username === auth.me?.username;
</script>

<template>
  <v-container>
    <PageHeader
      title="Users"
      subtitle="Everyone who is signed in can manage certificates and users (no roles in v1)"
    >
      <template v-if="authEnabled">
        <v-text-field
          v-model="search"
          prepend-inner-icon="mdi-magnify"
          label="Search"
          hide-details
          clearable
          style="max-width: 18rem"
        />
        <v-btn
          variant="text"
          icon="mdi-refresh"
          :loading="loading"
          aria-label="Refresh"
          @click="load"
        />
        <v-btn
          color="primary"
          variant="flat"
          prepend-icon="mdi-account-plus"
          data-testid="new-user"
          @click="openCreate"
          >New user</v-btn
        >
      </template>
    </PageHeader>
    <AuthDisabledCard v-if="!authEnabled" />
    <template v-else>
      <ErrorAlert v-if="error" :error="error" class="mb-4" />
      <v-alert
        v-if="shownPassword"
        type="success"
        variant="tonal"
        class="mb-4"
        closable
        title="Password created"
        @click:close="shownPassword = null"
      >
        This is the only time the password for <strong>{{ shownPassword.username }}</strong> is
        shown. Hand it over securely.
        <CopyBlock
          :text="shownPassword.password"
          label="Generated password"
          class="mt-2"
          data-testid="generated-password"
        />
      </v-alert>
      <v-card border class="table-card">
        <v-data-table
          :headers="headers"
          :items="users"
          :search="search"
          :loading="loading && !users.length"
          no-data-text="No users"
          density="comfortable"
          hover
        >
          <template #[`item.username`]="{ item }">
            <span class="font-weight-medium">{{ item.username }}</span>
            <v-chip v-if="isSelf(item)" size="x-small" variant="tonal" class="ml-2">you</v-chip>
            <v-chip v-if="item.bootstrap" size="x-small" variant="outlined" class="ml-2"
              >bootstrap</v-chip
            >
          </template>
          <template #[`item.displayName`]="{ item }">{{ item.displayName ?? '–' }}</template>
          <template #[`item.email`]="{ item }">{{ item.email ?? '–' }}</template>
          <template #[`item.source`]="{ item }">
            <v-chip size="small" variant="outlined" :title="item.oidcIssuer">{{
              item.source === 'oidc' ? 'OIDC' : 'local'
            }}</v-chip>
          </template>
          <template #[`item.disabled`]="{ item }">
            <v-chip size="small" variant="tonal" :color="item.disabled ? 'error' : 'success'">{{
              item.disabled ? 'disabled' : 'active'
            }}</v-chip>
          </template>
          <template #[`item.lastLoginAt`]="{ item }">
            <span :title="formatDateTime(item.lastLoginAt)">{{
              item.lastLoginAt ? `${formatAge(item.lastLoginAt, now)} ago` : 'never'
            }}</span>
          </template>
          <template #[`item.actions`]="{ item }">
            <v-btn
              icon="mdi-pencil"
              variant="text"
              size="small"
              :aria-label="`Edit ${item.username}`"
              @click="openEdit(item)"
            />
            <v-btn
              v-if="item.source === 'local'"
              icon="mdi-lock-reset"
              variant="text"
              size="small"
              :aria-label="`Reset password of ${item.username}`"
              :title="'Reset password'"
              @click="
                resetFor = item;
                resetGenerate = true;
                resetPassword = '';
                resetError = null;
              "
            />
            <v-btn
              icon="mdi-delete-outline"
              variant="text"
              size="small"
              color="error"
              :disabled="isSelf(item)"
              :aria-label="`Delete ${item.username}`"
              @click="deleting = item"
            />
          </template>
        </v-data-table>
      </v-card>
    </template>

    <v-dialog v-model="dialog" max-width="480">
      <v-card :title="editing ? `Edit ${editing.username}` : 'New local user'">
        <v-card-text class="d-flex flex-column ga-3">
          <v-text-field
            v-if="!editing"
            v-model="form.username"
            label="Username"
            :rules="[usernameRule]"
            autocomplete="off"
          />
          <v-text-field v-model="form.displayName" label="Display name" />
          <v-text-field v-model="form.email" label="Email" type="email" />
          <template v-if="!editing">
            <v-switch v-model="form.generate" label="Generate a password (shown once)" />
            <v-text-field
              v-if="!form.generate"
              v-model="form.password"
              type="password"
              label="Initial password"
              :rules="[passwordRule]"
              autocomplete="new-password"
            />
          </template>
          <v-switch
            v-else
            v-model="form.disabled"
            label="Disabled"
            :disabled="isSelf(editing)"
            :hint="isSelf(editing) ? 'You cannot disable yourself' : undefined"
            persistent-hint
          />
          <ErrorAlert v-if="formError" :error="formError" />
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" @click="dialog = false">Cancel</v-btn>
          <v-btn
            color="primary"
            variant="flat"
            :loading="busy"
            data-testid="save-user"
            @click="save"
            >{{ editing ? 'Save' : 'Create' }}</v-btn
          >
        </v-card-actions>
      </v-card>
    </v-dialog>

    <v-dialog
      :model-value="!!resetFor"
      max-width="440"
      @update:model-value="(v) => !v && (resetFor = null)"
    >
      <v-card :title="`Reset password of ${resetFor?.username}`">
        <v-card-text class="d-flex flex-column ga-3">
          <v-switch v-model="resetGenerate" label="Generate a password (shown once)" />
          <v-text-field
            v-if="!resetGenerate"
            v-model="resetPassword"
            type="password"
            label="New password"
            :rules="[passwordRule]"
            autocomplete="new-password"
          />
          <ErrorAlert v-if="resetError" :error="resetError" />
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" @click="resetFor = null">Cancel</v-btn>
          <v-btn color="primary" variant="flat" :loading="busy" @click="reset">Reset</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <ConfirmDeleteDialog
      v-if="deleting"
      v-model="deleteOpen"
      kind="user"
      :name="deleting.username"
      :action="remove"
      @deleted="load"
    />
  </v-container>
</template>
