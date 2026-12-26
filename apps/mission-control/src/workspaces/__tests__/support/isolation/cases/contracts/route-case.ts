import type { CaseStage } from '#src/workspaces/__tests__/support/isolation/cases/contracts/case-stage.ts';
import type { ClosedAnswer } from '#src/workspaces/__tests__/support/isolation/cases/contracts/closed-answer.ts';
import type { Refusal } from '#src/workspaces/__tests__/support/isolation/cases/contracts/refusal.ts';
import type { RouteCall } from '#src/workspaces/__tests__/support/isolation/cases/contracts/route-call.ts';
import type { IsolationSide } from '#src/workspaces/__tests__/support/isolation/world/isolation-side.ts';

export interface RouteCase {
  /** The route as it is registered, such as `GET /api/benches/:benchId/config`. */
  route: string;
  /** Tells apart two cases of one route. */
  detail?: string;
  call(target: IsolationSide, own: IsolationSide): RouteCall;
  /** What the call needs before it can succeed for the target's own member. */
  arrange?(stage: CaseStage): Promise<void>;
  refusal?: Refusal;
  /** A route with no id of the target's: the caller gets its own rows and none of the target's. */
  list?: boolean;
  /** A route that names a workspace by id and asks only for membership of it, so someone who belongs to both is no outsider. */
  membershipBound?: boolean;
  /** The data belongs to Cy in the target workspace, so the call succeeds as Cy once Cy acts there. */
  controlByCy?: boolean;
  /** The call writes rows of the caller's own that hold text they sent, so only a lost row of the target's, or a new one naming its ids, counts against it. */
  echoes?: boolean;
  /** Why a list shows the foreign caller nothing of its own either. */
  ownEmpty?: string;
  /** An endpoint closed to everyone: the target's own member gets this too. */
  closed?: ClosedAnswer;
}
