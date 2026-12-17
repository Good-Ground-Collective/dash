import { fileURLToPath } from 'node:url';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ArtifactScratch } from '#src/__tests__/support/artifact-scratch/artifact-scratch.js';

let scratch: ArtifactScratch;

beforeEach(() => {
  scratch = new ArtifactScratch();
});

afterEach(async () => {
  await scratch.remove();
});

describe('dash-hooks artifact outside the folders publish_artifact is limited to', () => {
  it('publishes a file from the package folder, as a shell command under the normal permission rules', async () => {
    const readme = fileURLToPath(
      new URL('../../../../README.md', import.meta.url),
    );

    const result = await scratch.runCommand({
      sessionId: 'session-a',
      args: [
        readme,
        ...['--kind', 'document', '--widths', 'wide', '--title', 'Hooks'],
      ],
    });

    const envelope = await scratch.envelope(
      JSON.parse(result.stdout).envelopeId,
    );
    expect(result.code).toBe(0);
    expect(envelope.payload.variants).toMatchObject([
      { key: 'A', label: 'Hooks' },
    ]);
  });
});
