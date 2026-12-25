import { z } from 'zod';

import {
  claudeTokenListSchema,
  claudeTokenParamsSchema,
  claudeTokenRenameSchema,
  claudeTokenValueSchema,
  claudeTokenViewSchema,
  newClaudeTokenSchema,
} from '#src/agent-profiles/contracts/claude-tokens.ts';
import { ClaudeTokenHolder } from '#src/agent-profiles/exposures/claude-token-routes/claude-token-holder.ts';
import { ClaudeTokenViews } from '#src/agent-profiles/exposures/claude-token-routes/claude-token-views.ts';
import type { OwnedClaudeTokens } from '#src/agent-profiles/services/owned-claude-tokens/owned-claude-tokens.ts';
import type { Identity } from '#src/auth/services/identity/identity.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { RouteWrites } from '#src/platform/contracts/route-writes.ts';

const claudeTokensPath = '/api/claude-tokens';

const claudeTokenRoutesPropsSchema = z.object({
  tokens: z.custom<OwnedClaudeTokens>(),
  identity: z.custom<Pick<Identity, 'session'>>(),
});

/** List, add, rename, add again and remove the signed-in person's Claude tokens. */
export class ClaudeTokenRoutes {
  private readonly tokens: OwnedClaudeTokens;
  private readonly holder: ClaudeTokenHolder;

  constructor(props: z.input<typeof claudeTokenRoutesPropsSchema>) {
    const parsed = claudeTokenRoutesPropsSchema.parse(props);
    this.tokens = parsed.tokens;
    this.holder = new ClaudeTokenHolder({ identity: parsed.identity });
  }

  register(app: ZodFastifyInstance): void {
    this.registerCollection(app);
    this.registerChanges(app);
    this.registerRemoval(app);
  }

  private registerCollection(app: ZodFastifyInstance): void {
    app.get(
      claudeTokensPath,
      { schema: { response: { 200: claudeTokenListSchema } } },
      async (request) => {
        const tokens = await this.tokens.list({
          ownerUserId: await this.holder.of(request),
        });
        return {
          tokens: tokens.map((token) => ClaudeTokenViews.of(token)),
        };
      },
    );

    app.post(
      claudeTokensPath,
      {
        config: RouteWrites.browser(),
        schema: {
          body: newClaudeTokenSchema,
          response: { 201: claudeTokenViewSchema },
        },
      },
      async (request, reply) => {
        const added = await this.tokens.add({
          ownerUserId: await this.holder.of(request),
          ...request.body,
        });
        return reply.code(201).send(ClaudeTokenViews.of(added));
      },
    );
  }

  private registerChanges(app: ZodFastifyInstance): void {
    app.patch(
      `${claudeTokensPath}/:id`,
      {
        config: RouteWrites.browser(),
        schema: {
          params: claudeTokenParamsSchema,
          body: claudeTokenRenameSchema,
          response: { 200: claudeTokenViewSchema },
        },
      },
      async (request) =>
        ClaudeTokenViews.of(
          await this.tokens.rename({
            ownerUserId: await this.holder.of(request),
            id: request.params.id,
            label: request.body.label,
          }),
        ),
    );

    app.put(
      `${claudeTokensPath}/:id/value`,
      {
        config: RouteWrites.browser(),
        schema: {
          params: claudeTokenParamsSchema,
          body: claudeTokenValueSchema,
          response: { 200: claudeTokenViewSchema },
        },
      },
      async (request) =>
        ClaudeTokenViews.of(
          await this.tokens.replaceValue({
            ownerUserId: await this.holder.of(request),
            id: request.params.id,
            token: request.body.token,
          }),
        ),
    );
  }

  private registerRemoval(app: ZodFastifyInstance): void {
    app.delete(
      `${claudeTokensPath}/:id`,
      {
        config: RouteWrites.browser(),
        schema: { params: claudeTokenParamsSchema },
      },
      async (request, reply) => {
        await this.tokens.remove({
          ownerUserId: await this.holder.of(request),
          id: request.params.id,
        });
        return reply.code(204).send();
      },
    );
  }
}
