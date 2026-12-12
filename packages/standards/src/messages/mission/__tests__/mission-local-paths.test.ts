import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { StatusMessages } from '#src/messages/mission/__tests__/support/status-messages.js';
import { MissionLocalPaths } from '#src/messages/mission/mission-local-paths.js';

const cases = z
  .array(
    z.object({ name: z.string(), input: z.string(), expected: z.string() }),
  )
  .parse(
    JSON.parse(
      readFileSync(
        new URL('../../../../fixtures/local-paths/cases.json', import.meta.url),
        'utf8',
      ),
    ),
  );

const redactor = new MissionLocalPaths();

describe('MissionLocalPaths text', () => {
  it.each(cases)('redacts $name', ({ input, expected }) => {
    expect(redactor.redactText(input)).toBe(expected);
  });
});

describe('MissionLocalPaths status', () => {
  const ambiguous = StatusMessages.fixture('flight-rules-ambiguous-clone');

  it('leaves no local path in the ambiguous clone capture', () => {
    const redacted = redactor.redactStatus(ambiguous.payload.status);
    const detail = redacted.awaitingHuman[0]?.reasons[0]?.detail;

    expect(JSON.stringify(redacted)).not.toContain('/private/tmp');
    expect(detail).toMatch(
      /^Good-Ground-Collective\/dash has no single local clone: \[local path\], \[local path\]$/,
    );
    expect(redacted.repositories?.[0]?.warning).toBe(detail);
  });

  it('redacts a path in a top-level warning and keeps everything else', () => {
    const status = {
      ...ambiguous.payload.status,
      warnings: ['could not look for a clone of acme/api: open /Users/a/x'],
    };
    const redacted = redactor.redactStatus(status);

    expect(redacted.warnings).toEqual([
      'could not look for a clone of acme/api: open [local path]',
    ]);
    expect(redacted.scope).toEqual(status.scope);
    expect(redacted.counts).toEqual(status.counts);
  });

  it('does not change the status it was given, and adds no repositories to one without', () => {
    const before = JSON.stringify(ambiguous.payload.status);
    const { repositories: _repositories, ...older } = ambiguous.payload.status;

    redactor.redactStatus(ambiguous.payload.status);

    expect(JSON.stringify(ambiguous.payload.status)).toBe(before);
    expect(redactor.redactStatus(older)).not.toHaveProperty('repositories');
  });
});
