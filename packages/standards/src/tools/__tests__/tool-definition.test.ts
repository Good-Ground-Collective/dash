import { describe, expect, it } from 'vitest';
import { z, ZodError } from 'zod';

import { ToolDefinition } from '#src/tools/tool-definition.js';

class Definitions {
  static of(changes: {
    name?: string;
    version?: string;
  }): ToolDefinition<string, z.ZodObject, z.ZodObject> {
    return new ToolDefinition({
      name: 'ask_human',
      version: '1.0',
      input: z.object({}),
      output: z.object({}),
      ...changes,
    });
  }
}

describe('ToolDefinition', () => {
  it('keeps its name, version, input and output', () => {
    const input = z.object({ a: z.string() });
    const output = z.object({ b: z.string() });

    const definition = new ToolDefinition({
      name: 'get_answer',
      version: '2.3',
      input,
      output,
    });

    expect(definition).toMatchObject({
      name: 'get_answer',
      version: '2.3',
      input,
      output,
    });
  });

  it.each(['ask-human', 'Ask_human', 'ask__human', '_ask', ''])(
    'refuses the name %j',
    (name) => {
      expect(() => Definitions.of({ name })).toThrow(ZodError);
    },
  );

  it.each(['1', '1.0.0', 'v1.0', '01.0'])(
    'refuses the version %j',
    (version) => {
      expect(() => Definitions.of({ version })).toThrow(ZodError);
    },
  );
});
