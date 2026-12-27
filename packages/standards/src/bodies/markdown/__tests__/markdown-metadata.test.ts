import { afterEach, describe, expect, it, vi } from 'vitest';

import { markdownMetadata } from '#src/bodies/markdown/markdown-metadata.js';

class Fenced {
  static yaml(text: string): string {
    return `\`\`\`yaml\n${text}\n\`\`\`\n`;
  }
}

describe('markdownMetadata', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each([
    ['a tag it doesn’t know', 'sandbox: !made-up secret', 'secret'],
    ['a collection key', '? [secret]\n: 1\nsandbox: host', 'host'],
  ])('writes nothing to the log for yaml holding %s', (_, yaml, sandbox) => {
    const warned = vi.spyOn(process, 'emitWarning');

    expect(markdownMetadata.metadata(Fenced.yaml(yaml))).toMatchObject({
      malformed: false,
      value: { sandbox },
    });
    expect(warned).not.toHaveBeenCalled();
  });

  it('reads a block of 4,096 characters after a long body', () => {
    const yaml = 'sandbox: host\n#'.padEnd(4095, 'x');
    const body = `${'x'.repeat(25_000)}\n\n${Fenced.yaml(yaml)}`;

    expect(markdownMetadata.metadata(body)).toEqual({
      malformed: false,
      value: { sandbox: 'host' },
    });
  });

  it('refuses a block longer than 4,096 characters without quoting it', () => {
    const yaml = 'sandbox: host\n#'.padEnd(4096, 'x');

    expect(markdownMetadata.metadata(Fenced.yaml(yaml))).toEqual({
      malformed: true,
      reason: 'The yaml block is longer than 4096 characters.',
    });
  });

  it('still reports yaml it can’t parse as malformed', () => {
    expect(
      markdownMetadata.metadata(Fenced.yaml('sandbox: "host')),
    ).toMatchObject({
      malformed: true,
    });
  });
});
