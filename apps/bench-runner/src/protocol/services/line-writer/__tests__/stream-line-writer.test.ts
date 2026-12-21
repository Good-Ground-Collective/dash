import { PassThrough } from 'node:stream';

import { describe, expect, it } from 'vitest';

import { StreamLineWriter } from '#src/protocol/services/line-writer/stream-line-writer.ts';

describe('StreamLineWriter', () => {
  it('writes protocol lines to stdout and diagnostics to stderr', () => {
    const stdout = new PassThrough();
    const stderr = new PassThrough();
    const writer = new StreamLineWriter({ stdout, stderr });

    writer.write({
      type: 'ready',
      protocol: 1,
      runnerVersion: '1',
      sdkVersion: '2',
    });
    writer.diagnostic('hello');

    expect(String(stdout.read())).toBe(
      '{"type":"ready","protocol":1,"runnerVersion":"1","sdkVersion":"2"}\n',
    );
    expect(String(stderr.read())).toBe('hello\n');
  });
});
