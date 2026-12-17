import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { LockReleaseFailure } from '#src/__tests__/support/lock-release-failure/lock-release-failure.js';
import { ToolServerScratch } from '#src/__tests__/support/tool-server-scratch/tool-server-scratch.js';
import { ArtifactCommand } from '#src/cli/artifact/artifact-command.js';
import { ArtifactPublishing } from '#src/cli/artifact/artifact-publishing.js';
import { FileArtifactFolder } from '#src/services/artifact-publisher/artifact-folder.js';
import { artifactRequestSchema } from '#src/services/artifact-publisher/artifact-request.js';
import { MailboxVerdictWaiter } from '#src/services/verdict-waiter/verdict-waiter.js';

const session = 'session-a';

let scratch: ToolServerScratch;
let printed: string[];
let complained: string[];

class Running {
  static async publish(revising: string[] = []) {
    printed = [];
    complained = [];
    process.exitCode = undefined;
    const request = artifactRequestSchema.parse({
      kind: 'html',
      widths: 'wide',
      title: 'Layout',
      variants: [
        { key: 'A', label: 'Layout', file: await scratch.page('a.html') },
      ],
      artifactId: revising[0],
      links: {},
    });
    await ArtifactPublishing.run({
      mailbox: scratch.mailbox(session),
      sessionId: session,
      request,
    });

    return {
      code: process.exitCode,
      printed: printed.join(''),
      complained: complained.join(''),
    };
  }

  static async publishFirst(): Promise<string> {
    const { printed: json } = await Running.publish();

    return JSON.parse(json).artifactId;
  }
}

beforeEach(async () => {
  scratch = new ToolServerScratch();
  await scratch.state.installBenchService();
  printed = [];
  complained = [];
  vi.stubEnv('DASH_STATE_DIR', scratch.state.directory);
  vi.stubEnv('AGENTIC_STATE_DIR', scratch.state.config.mailboxRoot);
  vi.stubEnv('XDG_STATE_HOME', scratch.state.directory);
  vi.stubEnv('XDG_CONFIG_HOME', scratch.state.directory);
  vi.stubEnv('CLAUDE_CONFIG_DIR', scratch.state.directory);
  vi.stubEnv('CLAUDE_CODE_SESSION_ID', session);
  vi.stubEnv('DASH_API_URL', undefined);
  vi.stubEnv('DASH_API_KEY', undefined);
  vi.stubEnv('DASH_REPORTER_NAME', undefined);
  vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
    printed.push(String(chunk));
    return true;
  });
  vi.spyOn(process.stderr, 'write').mockImplementation((chunk) => {
    complained.push(String(chunk));
    return true;
  });
});

afterEach(async () => {
  process.exitCode = undefined;
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  await scratch.remove();
});

describe('ArtifactPublishing when the record of the version cannot be saved', () => {
  it('prints what was published, says --artifact may not find it, logs why and exits 0', async () => {
    vi.spyOn(
      FileArtifactFolder.prototype,
      'recordPublished',
    ).mockRejectedValueOnce(new Error('disk full'));

    const result = await Running.publish();

    const published = JSON.parse(result.printed);
    expect(result).toEqual({
      code: undefined,
      printed: `${JSON.stringify(published)}\n`,
      complained: `dash-hooks artifact: Version 1 of artifact ${published.artifactId} was published, but its record could not be saved, so --artifact may not find that version\n`,
    });
    expect(published).toMatchObject({ version: 1 });
    expect(await scratch.state.log()).toMatch(
      /artifact pid=\d+ ArtifactRecordError: Version 1 of artifact \S+ was published, but its record could not be saved/,
    );
  });
});

describe('dash-hooks artifact --wait when the record of the version cannot be saved', () => {
  it('prints what was published, still waits for that version and exits with the code of the wait', async () => {
    vi.spyOn(
      FileArtifactFolder.prototype,
      'recordPublished',
    ).mockRejectedValueOnce(new Error('disk full'));
    const wait = vi
      .spyOn(MailboxVerdictWaiter.prototype, 'wait')
      .mockResolvedValueOnce({ status: 'timed-out', unusableFiles: [] });

    await ArtifactCommand.main(
      [
        'artifact',
        await scratch.page('a.html'),
        ...['--kind', 'html', '--widths', 'wide', '--title', 'Layout'],
        '--wait',
      ],
      scratch.state.directory,
    );

    const { artifactId, version } = JSON.parse(printed[0] ?? '');
    expect(process.exitCode).toBe(2);
    expect(version).toBe(1);
    expect(wait).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ sessionId: session, artifactId, version }),
    );
    expect(complained).toEqual([
      `dash-hooks artifact: Version 1 of artifact ${artifactId} was published, but its record could not be saved, so --artifact may not find that version\n`,
    ]);
  });
});

describe('ArtifactPublishing when the lock of a revision cannot be released', () => {
  it('prints the new version, says the lock was not released, logs why and exits 0', async () => {
    const artifactId = await Running.publishFirst();
    LockReleaseFailure.install();

    const result = await Running.publish([artifactId]);

    const published = JSON.parse(result.printed);
    expect(result).toEqual({
      code: undefined,
      printed: `${JSON.stringify(published)}\n`,
      complained: `dash-hooks artifact: Version 2 of artifact ${artifactId} was published, but its revision lock could not be released\n`,
    });
    expect(published).toMatchObject({ artifactId, version: 2 });
    expect(await scratch.state.log()).toMatch(
      /artifact pid=\d+ ArtifactLockReleaseError: Version 2 of artifact \S+ was published, but its revision lock could not be released/,
    );
  });
});
