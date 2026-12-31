import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { MessageContract } from '#src/messages/__tests__/support/message-contract.js';
import { agentReport } from '#src/messages/agent/agent-report.js';
import { knownAgentReportAreas } from '#src/messages/agent/agent-report-vocabulary.js';

type Payload = z.infer<typeof agentReport.payload>;

await MessageContract.describe(agentReport);

const base: Payload = {
  sessionId: 'session-1',
  harness: 'claude-code',
  kind: 'problem',
  area: 'sandbox',
  summary: 'The install fails',
  details: 'pnpm install exits 1.',
};

describe('agentReport limits', () => {
  const accepts = (change: { [Field in keyof Payload]?: string }) =>
    agentReport.payload.safeParse({ ...base, ...change }).success;

  it.each([
    ['area', 64],
    ['component', 200],
    ['summary', 200],
    ['details', 4000],
    ['workaround', 1000],
    ['suggestion', 1000],
  ])('limits %s to 1 to %i characters', (field, max) => {
    expect(accepts({ [field]: 'a'.repeat(max) })).toBe(true);
    expect(accepts({ [field]: 'a'.repeat(max + 1) })).toBe(false);
    expect(accepts({ [field]: '' })).toBe(false);
  });

  it('closes the kind and leaves the area open', () => {
    expect(accepts({ kind: 'improvement' })).toBe(true);
    expect(accepts({ kind: 'question' })).toBe(false);
    expect(accepts({ area: 'network' })).toBe(true);
  });

  it.each(knownAgentReportAreas)(
    'explains the %s area in the field description',
    (area) => {
      const { properties } = z.toJSONSchema(agentReport.payload);

      expect(properties?.area).toMatchObject({
        description: expect.stringContaining(`\`${area}\``),
      });
    },
  );

  it('gives the known areas as examples in the JSON Schema', () => {
    const { properties } = z.toJSONSchema(agentReport.payload);

    expect(properties?.area).toMatchObject({
      examples: ['sandbox', 'harness', 'dash', 'plugin', 'repo', 'unsure'],
    });
  });
});
