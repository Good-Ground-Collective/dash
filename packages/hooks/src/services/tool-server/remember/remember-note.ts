import {
  type FieldProblem,
  missionDecision,
  missionHandoff,
  missionObservation,
  missionProblem,
} from '@good-ground-collective/agentic-communication-standards';

import { OrderedEnvelopeId } from '#src/services/ordered-envelope-id/ordered-envelope-id.js';
import type { RememberCall } from '#src/services/tool-server/remember/remember-call.js';

/** Where a note is filed and who wrote it, beside what the call itself carries. */
export interface RememberWriter {
  sessionId: string;
  harness: string;
  scope: NonNullable<RememberCall['scope']>;
  repository: string | undefined;
}

/** A `mission.*` envelope ready for the outbox, with its id, which is the note's id. */
export interface RememberEnvelope {
  id: string;
}

const definitions = {
  decision: missionDecision,
  problem: missionProblem,
  observation: missionObservation,
  handoff: missionHandoff,
};

/** Builds the `mission.decision`, `mission.problem`, `mission.observation` or `mission.handoff` envelope of a `remember` call. */
export class RememberNote {
  /** The envelope, or the problems the kind's schema finds. A call that passed the field checks does not have any. */
  static envelope(props: {
    call: RememberCall;
    writer: RememberWriter;
    now: Date;
  }): { envelope: RememberEnvelope } | { problems: FieldProblem[] } {
    const { call, writer, now } = props;
    const definition = definitions[call.kind];
    const parsed = definition.schema.safeParse({
      schemaVersion: definition.version,
      kind: definition.kind,
      id: OrderedEnvelopeId.at(now.getTime()),
      emittedAt: now.toISOString(),
      payload: {
        sessionId: writer.sessionId,
        harness: writer.harness,
        agentId: call.agentId,
        agentType: call.agentType,
        scope: writer.scope,
        repository: writer.repository,
        ticket: call.ticket,
        replaces: call.replaces,
        question: call.question,
        choice: call.choice,
        reason: call.reason,
        whatBroke: call.whatBroke,
        tried: call.tried,
        fixed: call.fixed,
        area: call.area,
        note: call.note,
        usefulWhen: call.usefulWhen,
        whereThingsStand: call.whereThingsStand,
        next: call.next,
      },
    });

    return parsed.success
      ? { envelope: parsed.data }
      : {
          problems: parsed.error.issues.map(({ path, message }) => ({
            path: path.join('.'),
            message,
          })),
        };
  }
}
