import { z } from 'zod';
import {
  CreateUserBodySchema,
  ErrorCode,
  OkSchema,
  ResetPasswordBodySchema,
  UpdateUserBodySchema,
  UserListSchema,
  UserWithPasswordSchema,
  UsernameSchema,
} from '@certdeck/shared';
import type { AppContext } from '../context.js';
import { currentUser, requireAuthEnabled } from '../auth/guards.js';
import { generatePassword } from '../auth/passwords.js';
import { toSummary, type UserRecord } from '../auth/users.js';
import { AppError } from '../http/app-error.js';
import { notFound } from '../http/errors.js';
import type { App } from '../http/types.js';

const Params = z.object({ name: UsernameSchema });

/**
 * FR-USR-4: nobody locks everyone out. Deleting or disabling the last enabled local user is only
 * allowed while OIDC is enabled and its discovery works.
 */
async function assertNotLastLocal(ctx: AppContext, target: UserRecord): Promise<void> {
  if (target.source !== 'local' || target.disabled) return;
  const auth = ctx.auth!;
  const others = (await auth.users.list()).filter(
    (u) => u.source === 'local' && !u.disabled && u.name !== target.name,
  );
  if (others.length > 0) return;
  if (await auth.oidc.working()) return;
  throw new AppError(
    409,
    ErrorCode.Conflict,
    'This is the last enabled local user; enable a working OIDC login first',
  );
}

/** §7.5 user management; everyone signed in may manage users (no roles in v1). */
export function userRoutes(ctx: AppContext) {
  return async (app: App) => {
    app.get(
      '/users',
      { schema: { tags: ['users'], response: { 200: UserListSchema } } },
      async () => {
        const auth = requireAuthEnabled(ctx);
        return { items: (await auth.users.list()).map(toSummary) };
      },
    );

    app.post(
      '/users',
      {
        schema: {
          tags: ['users'],
          body: CreateUserBodySchema,
          response: { 201: UserWithPasswordSchema },
        },
      },
      async (req, reply) => {
        const auth = requireAuthEnabled(ctx);
        const generated = req.body.password ? undefined : generatePassword(20);
        const user = await auth.users.createLocal({
          username: req.body.username,
          displayName: req.body.displayName,
          email: req.body.email,
          password: req.body.password || generated!,
        });
        // FR-USR-2: a generated password is shown exactly once.
        return reply
          .status(201)
          .send({ user: toSummary(user), ...(generated ? { generatedPassword: generated } : {}) });
      },
    );

    app.get(
      '/users/:name',
      {
        schema: {
          tags: ['users'],
          params: Params,
          response: { 200: UserListSchema.shape.items.element },
        },
      },
      async (req) => {
        const auth = requireAuthEnabled(ctx);
        const u = await auth.users.get(req.params.name);
        if (!u) throw notFound(`User ${req.params.name}`);
        return toSummary(u);
      },
    );

    app.put(
      '/users/:name',
      {
        schema: {
          tags: ['users'],
          params: Params,
          body: UpdateUserBodySchema,
          response: { 200: UserListSchema.shape.items.element },
        },
      },
      async (req) => {
        const auth = requireAuthEnabled(ctx);
        const target = await auth.users.get(req.params.name);
        if (!target) throw notFound(`User ${req.params.name}`);
        if (req.body.disabled === true && !target.disabled) {
          if (target.name === currentUser(req).name)
            throw new AppError(409, ErrorCode.Conflict, 'You cannot disable yourself');
          await assertNotLastLocal(ctx, target);
        }
        return toSummary(await auth.users.update(req.params.name, req.body));
      },
    );

    app.delete(
      '/users/:name',
      { schema: { tags: ['users'], params: Params, response: { 200: OkSchema } } },
      async (req) => {
        const auth = requireAuthEnabled(ctx);
        const target = await auth.users.get(req.params.name);
        if (!target) throw notFound(`User ${req.params.name}`);
        if (target.name === currentUser(req).name)
          throw new AppError(409, ErrorCode.Conflict, 'You cannot delete yourself');
        await assertNotLastLocal(ctx, target);
        await auth.users.delete(req.params.name);
        return { ok: true as const };
      },
    );

    app.post(
      '/users/:name/password',
      {
        schema: {
          tags: ['users'],
          params: Params,
          body: ResetPasswordBodySchema,
          response: { 200: UserWithPasswordSchema },
        },
      },
      async (req) => {
        const auth = requireAuthEnabled(ctx);
        const generated = req.body.password ? undefined : generatePassword(20);
        await auth.users.setPassword(req.params.name, req.body.password || generated!);
        const u = (await auth.users.get(req.params.name))!;
        return { user: toSummary(u), ...(generated ? { generatedPassword: generated } : {}) };
      },
    );
  };
}
