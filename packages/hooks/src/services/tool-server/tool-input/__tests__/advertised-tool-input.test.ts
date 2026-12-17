import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { AdvertisedToolInput } from '#src/services/tool-server/tool-input/advertised-tool-input.js';

const schema = z.object({
  questionId: z.uuid().describe('The question.'),
  sessionId: z.string().optional(),
});

const input = new AdvertisedToolInput({ schema });

describe('AdvertisedToolInput', () => {
  it('hands the arguments on untouched, even ones the schema would refuse or drop', () => {
    const received = { questionId: 'not-a-uuid', to: 'someone' };

    expect(input['~standard'].validate(received)).toEqual({ value: received });
  });

  it('advertises the schema it was given', () => {
    expect(
      input['~standard'].jsonSchema.input({ target: 'draft-2020-12' }),
    ).toMatchObject({
      type: 'object',
      properties: {
        questionId: { type: 'string', description: 'The question.' },
        sessionId: { type: 'string' },
      },
    });
  });
});
