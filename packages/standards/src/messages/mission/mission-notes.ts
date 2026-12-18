import { z } from 'zod';

import { MessageDefinition } from '#src/envelope/message-definition.js';
import { missionNoteFields as fields } from '#src/messages/mission/mission-note-fields.js';

const writer = {
  sessionId: fields.sessionId,
  harness: fields.harness,
  agentId: fields.agentId,
  agentType: fields.agentType,
  scope: fields.scope,
  repository: fields.repository,
  ticket: fields.ticket,
};

/** A choice made, and why. Only Mission Control records the owner's decisions, from answered questions. */
export const missionDecision = new MessageDefinition({
  kind: 'mission.decision',
  version: '1.0',
  payload: z.object({
    ...writer,
    question: fields.question,
    choice: fields.choice,
    reason: fields.reason,
    replaces: fields.replaces,
  }),
});

/** Something that broke, what was tried, and whether it is fixed. A later problem with `fixed` set replaces it. */
export const missionProblem = new MessageDefinition({
  kind: 'mission.problem',
  version: '1.0',
  payload: z.object({
    ...writer,
    whatBroke: fields.whatBroke,
    tried: fields.tried,
    fixed: fields.fixed,
    area: fields.area,
    replaces: fields.replaces,
  }),
});

/** Something worth knowing later, and when it helps. */
export const missionObservation = new MessageDefinition({
  kind: 'mission.observation',
  version: '1.0',
  payload: z.object({
    ...writer,
    note: fields.note,
    usefulWhen: fields.usefulWhen,
  }),
});

/** Where the work stands and what comes next, for whoever picks the mission up. */
export const missionHandoff = new MessageDefinition({
  kind: 'mission.handoff',
  version: '1.0',
  payload: z.object({
    ...writer,
    whereThingsStand: fields.whereThingsStand,
    next: fields.next,
  }),
});

export type MissionDecision = z.infer<typeof missionDecision.schema>;
export type MissionProblem = z.infer<typeof missionProblem.schema>;
export type MissionObservation = z.infer<typeof missionObservation.schema>;
export type MissionHandoff = z.infer<typeof missionHandoff.schema>;
