import { z } from 'zod';

import { startBoxedSchema } from '#src/protocol/contracts/boxed/start-boxed.schema.ts';
import { effortLevelSchema } from '#src/protocol/contracts/settings/effort-level.schema.ts';
import { startAgentSchema } from '#src/protocol/contracts/start-agent.schema.ts';
import { startRestrictionSchema } from '#src/protocol/contracts/restriction/start-restriction.schema.ts';
import { startMissionSchema } from '#src/protocol/contracts/mission/start-mission.schema.ts';

const startFieldsSchema = z.object({
  type: z.literal('start'),
  protocol: z
    .union([z.literal(1), z.literal(2)])
    .describe(
      'Protocol version the daemon speaks; 2 for a line with a restriction',
    ),
  taskId: z.string().min(1).describe('The task this runner executes'),
  question: z
    .string()
    .min(1)
    .max(4000)
    .describe('The research question, treated as data'),
  earlier: z
    .array(
      z.object({
        question: z.string().describe('An earlier question in the thread'),
        answer: z.string().describe('The answer given to it'),
      }),
    )
    .max(10)
    .describe('Earlier turns of the thread, oldest first'),
  cwd: z.string().min(1).describe('Working directory for the agent'),
  links: z
    .object({
      initiative: z.string().optional(),
      epic: z.string().optional(),
      ticket: z.string().optional(),
      repository: z.string().optional(),
    })
    .describe('What the task is linked to'),
  repository: z.string().optional().describe('owner/name of the linked clone'),
  deadline: z.iso
    .datetime({ offset: true })
    .describe('Instant by which the task must be over'),
  timeLimitMs: z
    .number()
    .int()
    .positive()
    .describe('Time limit counted from the runner start'),
  permissionTimeoutMs: z
    .number()
    .int()
    .positive()
    .describe('How long one permission prompt may wait'),
  claudePath: z.string().min(1).describe('Absolute path of the claude binary'),
  model: z.string().min(1).optional().describe('Model override'),
  effort: effortLevelSchema
    .optional()
    .catch(undefined)
    .describe('Effort override'),
  kind: z
    .enum(['research', 'chat'])
    .optional()
    .describe('Kind of task; absent means research'),
  idleTimeoutMs: z
    .number()
    .int()
    .positive()
    .optional()
    .describe(
      'Chat only: how long to wait for a message after a turn before exiting idle',
    ),
  resumeSessionId: z
    .string()
    .min(1)
    .optional()
    .describe('Chat only: the SDK session to resume in the same directory'),
  mission: startMissionSchema
    .optional()
    .describe(
      'Chat only: the mission the chat keeps going until it is over; absent means a plain chat',
    ),
  agent: startAgentSchema
    .optional()
    .describe('The agent the run is for; absent means the bench as it is'),
  restriction: startRestrictionSchema
    .optional()
    .describe(
      'What the run is kept from when its starter did not pair the bench; absent means nothing',
    ),
  boxed: startBoxedSchema
    .optional()
    .describe(
      'Set when the run is inside a container, which is then its boundary; absent means a run on the bench machine',
    ),
});

export const startLineSchema = startFieldsSchema
  .refine(
    (start) => (start.protocol === 2) === (start.restriction !== undefined),
    {
      path: ['protocol'],
      message: 'Protocol 2 is for a line with a restriction, and only that',
    },
  )
  .refine(
    (start) => start.restriction === undefined || start.agent === undefined,
    {
      path: ['restriction'],
      message: 'A run for an agent takes no restriction',
    },
  );

export type StartLine = z.infer<typeof startLineSchema>;
