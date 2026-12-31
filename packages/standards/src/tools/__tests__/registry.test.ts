import { describe, expect, it } from 'vitest';

import {
  type ToolSide,
  ToolFixtures,
} from '#src/tools/__tests__/support/tool-fixtures.js';
import { toolRegistry } from '#src/tools/registry.js';

const sides: ToolSide[] = ['input', 'output'];

describe('tool registry', () => {
  it('lists every tool at version 1.0', () => {
    expect(toolRegistry.map(({ name, version }) => [name, version])).toEqual([
      ['ask_human', '1.0'],
      ['get_answer', '1.0'],
      ['publish_artifact', '1.0'],
      ['remember', '1.0'],
      ['recall', '1.0'],
      ['add_service', '1.0'],
      ['report_issue', '1.0'],
    ]);
  });
});

describe.each(
  toolRegistry.flatMap((tool) => sides.map((side) => ({ tool, side }))),
)('$tool.name $side', ({ tool, side }) => {
  it('has a valid and an invalid fixture', async () => {
    const fixtures = await ToolFixtures.load(tool, side);

    expect(fixtures.some(({ valid }) => valid)).toBe(true);
    expect(fixtures.some(({ valid }) => !valid)).toBe(true);
  });

  it('gets the same verdict from Zod and the JSON Schema on every fixture', async () => {
    const fixtures = await ToolFixtures.load(tool, side);
    const validateJsonSchema = await ToolFixtures.compileJsonSchema(tool, side);

    for (const { file, valid, json } of fixtures) {
      expect(tool[side].safeParse(json).success, file).toBe(valid);
      expect(validateJsonSchema(json), file).toBe(valid);
    }
  });
});
