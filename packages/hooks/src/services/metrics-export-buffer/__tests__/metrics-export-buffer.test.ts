import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DirectoryMetricsExportBuffer } from '#src/services/metrics-export-buffer/metrics-export-buffer.js';

let directory: string;

beforeEach(async () => {
  directory = await mkdtemp(path.join(tmpdir(), 'metrics-export-buffer-'));
  vi.spyOn(Date, 'now').mockReturnValue(1_700_000_000_000);
});

afterEach(async () => {
  vi.restoreAllMocks();
  await rm(directory, { recursive: true, force: true });
});

class ExportFactory {
  static of(label: string, size = 10) {
    return {
      body: Buffer.alloc(size, label),
      contentType: 'application/x-protobuf',
      contentEncoding: 'identity',
    };
  }
}

describe('DirectoryMetricsExportBuffer ordering', () => {
  it('hands out exports in arrival order when they are added in the same millisecond', async () => {
    const buffer = new DirectoryMetricsExportBuffer({
      directory,
      maxBytes: 1_000_000,
    });
    const labels = Array.from({ length: 25 }, (_, index) =>
      String.fromCharCode(97 + index),
    );
    for (const label of labels) {
      await buffer.add(ExportFactory.of(label));
    }

    const delivered: string[] = [];
    for (let next = await buffer.oldest(); next; next = await buffer.oldest()) {
      delivered.push(String.fromCharCode(next.export.body[0] ?? 0));
      await buffer.remove(next.id);
    }

    expect(delivered).toEqual(labels);
  });

  it('drops the earliest arrivals past the size limit when they share a millisecond', async () => {
    const buffer = new DirectoryMetricsExportBuffer({
      directory,
      maxBytes: 400,
    });
    for (const label of ['a', 'b', 'c']) {
      await buffer.add(ExportFactory.of(label, 100));
    }

    const first = await buffer.oldest();

    expect(first?.export.body[0]).toBe('b'.charCodeAt(0));
  });

  it('sorts exports from an earlier millisecond before newer ones', async () => {
    const buffer = new DirectoryMetricsExportBuffer({
      directory,
      maxBytes: 1_000_000,
    });
    vi.mocked(Date.now).mockReturnValue(1_700_000_000_001);
    await buffer.add(ExportFactory.of('b'));
    vi.mocked(Date.now).mockReturnValue(1_700_000_000_000);
    await buffer.add(ExportFactory.of('a'));

    expect((await buffer.oldest())?.export.body[0]).toBe('a'.charCodeAt(0));
  });
});
