import { sql } from 'drizzle-orm';
import type { LightMyRequestResponse } from 'fastify';
import { z } from 'zod';
import type { AppConfig } from '#src/platform/definitions/config/app-config.ts';
import type { CaseStage } from '#src/workspaces/__tests__/support/isolation/cases/contracts/case-stage.ts';
import type { RouteCall } from '#src/workspaces/__tests__/support/isolation/cases/contracts/route-call.ts';
import type { IsolationCaller } from '#src/workspaces/__tests__/support/isolation/isolation-caller.ts';
import type { IsolationServer } from '#src/workspaces/__tests__/support/isolation/isolation-server.ts';
import type { OutsideAnswer } from '#src/workspaces/__tests__/support/isolation/outside-answer.ts';
import type { IsolationSide } from '#src/workspaces/__tests__/support/isolation/world/isolation-side.ts';
import type { Person } from '#src/workspaces/__tests__/support/isolation/world/person.ts';

const isolationStagePropsSchema = z.object({
  server: z.custom<IsolationServer>(),
  caller: z.custom<IsolationCaller>(),
  side: z.custom<IsolationSide>(),
  member: z.custom<Person>(),
});

/** One case's set-up on the running server, over the world as it was just reset. */
export class IsolationStage implements CaseStage {
  readonly side: IsolationSide;
  private readonly server: IsolationServer;
  private readonly caller: IsolationCaller;
  private readonly member: Person;

  constructor(props: z.input<typeof isolationStagePropsSchema>) {
    const parsed = isolationStagePropsSchema.parse(props);
    this.server = parsed.server;
    this.caller = parsed.caller;
    this.side = parsed.side;
    this.member = parsed.member;
    this.server.outside.forget();
  }

  get config(): AppConfig {
    return this.server.modules.config;
  }

  async run(statement: string): Promise<void> {
    await this.server.database.system.execute(sql.raw(statement));
  }

  answering(answer: OutsideAnswer): void {
    this.server.outside.answering(answer);
  }

  asMember(route: string, call: RouteCall): Promise<LightMyRequestResponse> {
    return this.caller.request({ person: this.member, route, call });
  }
}
