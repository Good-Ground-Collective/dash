import { describe, expect, it } from 'vitest';

import { SharedFixtures } from '#src/messages/__tests__/support/shared-fixtures.js';
import { TaskMessages } from '#src/messages/task/__tests__/support/task-messages.js';
import { taskAssigned } from '#src/messages/task/task-messages.js';
import {
  taskMissionTicketsInFlightMax,
  knownTaskEffortLevels,
  knownTaskWorkTypes,
  taskModelMax,
  taskOpenStringMax,
  taskSlotsMax,
} from '#src/messages/task/task-vocabulary.js';

const fixtures = await SharedFixtures.load(taskAssigned);
const validate = await SharedFixtures.compileJsonSchema(taskAssigned);

const mission = { scope: 'epic', id: '1197', ticketsInFlight: 1 };

/** Whether Zod and the JSON Schema each accept an assignment with these payload fields. */
class Assignment {
  static verdicts(payload: Parameters<typeof TaskMessages.assigned>[0]) {
    const message = TaskMessages.assigned(payload);

    return {
      zod: taskAssigned.schema.safeParse(message).success,
      jsonSchema: validate(message),
    };
  }
}

describe('task.assigned mission and slots', () => {
  it.each([
    ['an epic mission', { mission }],
    [
      'an initiative mission at both limits',
      {
        mission: {
          scope: 'initiative',
          id: 'i'.repeat(200),
          ticketsInFlight: taskMissionTicketsInFlightMax,
        },
        slots: taskSlotsMax,
      },
    ],
    ['one slot', { slots: 1 }],
  ])('parses %s, in Zod and in the JSON Schema', (_name, payload) => {
    expect(Assignment.verdicts(payload)).toEqual({
      zod: true,
      jsonSchema: true,
    });
  });

  it.each([
    ['no slots', { slots: 0 }],
    ['a slot past the limit', { slots: taskSlotsMax + 1 }],
    ['half a slot', { slots: 1.5 }],
    ['an unknown scope', { mission: { ...mission, scope: 'ticket' } }],
    ['an empty id', { mission: { ...mission, id: '' } }],
    ['a 201 character id', { mission: { ...mission, id: 'i'.repeat(201) } }],
    ['no tickets in flight', { mission: { ...mission, ticketsInFlight: 0 } }],
    [
      'more tickets in flight than the limit',
      {
        mission: {
          ...mission,
          ticketsInFlight: taskMissionTicketsInFlightMax + 1,
        },
      },
    ],
    ['a mission without tickets in flight', { mission: { scope: 'epic' } }],
  ])('fails to parse %s, in Zod and in the JSON Schema', (_name, payload) => {
    expect(Assignment.verdicts(payload)).toEqual({
      zod: false,
      jsonSchema: false,
    });
  });

  it('leaves both absent on a plain task', () => {
    const { payload } = taskAssigned.schema.parse(TaskMessages.assigned({}));

    expect(payload).not.toHaveProperty('mission');
    expect(payload).not.toHaveProperty('slots');
  });
});

describe('task.assigned work', () => {
  it.each([...knownTaskWorkTypes, 'other'])(
    'parses %s work, in Zod and in the JSON Schema',
    (work) => {
      expect(Assignment.verdicts({ work })).toEqual({
        zod: true,
        jsonSchema: true,
      });
    },
  );
});

describe('task.assigned model', () => {
  it.each([
    'claude-opus-5-6',
    'opus',
    'opus[1m]',
    'us.anthropic.claude-sonnet-4-5-20250929-v1:0',
    'claude-opus-4-1@20250805',
    'arn:aws:bedrock:us-east-1:123456789012:inference-profile/us.anthropic.claude-sonnet-4-5-20250929-v1:0',
    'm'.repeat(taskModelMax),
  ])('parses the model %s, in Zod and in the JSON Schema', (model) => {
    expect(Assignment.verdicts({ model })).toEqual({
      zod: true,
      jsonSchema: true,
    });
  });

  it.each([
    ['an empty model', ''],
    ['a model past the limit', 'm'.repeat(taskModelMax + 1)],
    ['a leading dash', '-opus'],
    ['a space', 'claude opus'],
    ['a trailing newline', 'opus\n'],
    ['a semicolon', 'opus;id'],
    ['a dollar sign', 'opus$HOME'],
    ['a backtick', 'opus`id`'],
    ['a pipe', 'opus|id'],
    ['a quote', "opus'"],
    ['a backslash', 'opus\\x'],
  ])('fails to parse %s, in Zod and in the JSON Schema', (_name, model) => {
    expect(Assignment.verdicts({ model })).toEqual({
      zod: false,
      jsonSchema: false,
    });
  });
});

describe('task.assigned effort', () => {
  it('knows five levels', () => {
    expect(knownTaskEffortLevels).toEqual([
      'low',
      'medium',
      'high',
      'xhigh',
      'max',
    ]);
  });

  it.each([...knownTaskEffortLevels, 'ultra'])(
    'parses the effort %s, in Zod and in the JSON Schema',
    (effort) => {
      expect(Assignment.verdicts({ effort })).toEqual({
        zod: true,
        jsonSchema: true,
      });
    },
  );

  it.each([
    ['an empty effort', ''],
    ['an effort past the limit', 'e'.repeat(taskOpenStringMax + 1)],
  ])('fails to parse %s, in Zod and in the JSON Schema', (_name, effort) => {
    expect(Assignment.verdicts({ effort })).toEqual({
      zod: false,
      jsonSchema: false,
    });
  });
});

describe('task.assigned from a 1.6 sender', () => {
  it('parses a full message unchanged, in Zod and in the JSON Schema', () => {
    const full = fixtures.find(({ file }) => file === 'valid/full-1-6.json');
    const message = structuredClone(full?.message);

    expect(taskAssigned.schema.parse(message)).toStrictEqual(full?.message);
    expect(validate(message)).toBe(true);
    expect(message).toStrictEqual(full?.message);
  });
});
