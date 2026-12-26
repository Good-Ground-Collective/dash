import type { LightMyRequestResponse } from 'fastify';
import type { AppConfig } from '#src/platform/definitions/config/app-config.ts';
import type { RouteCall } from '#src/workspaces/__tests__/support/isolation/cases/contracts/route-call.ts';
import type { OutsideAnswer } from '#src/workspaces/__tests__/support/isolation/outside-answer.ts';
import type { IsolationSide } from '#src/workspaces/__tests__/support/isolation/world/isolation-side.ts';

/** What a case may set up, after the world is reset and before its calls. */
export interface CaseStage {
  /** The workspace the route is about. */
  readonly side: IsolationSide;
  readonly config: AppConfig;
  run(statement: string): Promise<void>;
  answering(answer: OutsideAnswer): void;
  /** Calls a route as the target workspace's own member. */
  asMember(route: string, call: RouteCall): Promise<LightMyRequestResponse>;
}
