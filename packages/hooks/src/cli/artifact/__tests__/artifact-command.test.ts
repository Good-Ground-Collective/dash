import { mkdir, readdir } from 'node:fs/promises';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ArtifactScratch } from '#src/__tests__/support/artifact-scratch/artifact-scratch.js';
import { HookProcess } from '#src/__tests__/support/hook-process/hook-process.js';

const hash = expect.stringMatching(/^[0-9a-f]{64}$/);
const single = ['--kind', 'html', '--widths', 'wide', '--title', 'Layout'];

let scratch: ArtifactScratch;

beforeEach(() => {
  scratch = new ArtifactScratch();
});

afterEach(async () => {
  await scratch.remove();
});

describe('dash-hooks artifact publishing', () => {
  it('prints the artifactId, version, envelope id and hashes for a pair', async () => {
    const result = await scratch.runCommand({
      sessionId: 'session-a',
      args: [
        ...['--kind', 'html', '--widths', 'compact,wide'],
        ...['--title', 'Pick a layout'],
        ...['--variant', `A=Dense table=${await scratch.mockup('a.html')}`],
        ...['--variant', `B=Grouped=${await scratch.mockup('b.html')}`],
      ],
    });

    const printed = JSON.parse(result.stdout);
    const envelope = await scratch.envelope(printed.envelopeId);
    expect(result.code).toBe(0);
    expect(printed).toEqual({
      artifactId: expect.any(String),
      version: 1,
      envelopeId: expect.any(String),
      variants: [
        { key: 'A', sha256: hash },
        { key: 'B', sha256: hash },
      ],
    });
    expect(envelope.payload.variants.map(({ label }) => label)).toEqual([
      'Dense table',
      'Grouped',
    ]);
  });

  it('publishes one positional file as variant A titled like the artifact', async () => {
    const result = await scratch.runCommand({
      sessionId: 'session-a',
      args: [await scratch.mockup('one.html'), ...single],
    });

    const envelope = await scratch.envelope(
      JSON.parse(result.stdout).envelopeId,
    );
    expect(envelope.payload.variants).toMatchObject([
      { key: 'A', label: 'Layout' },
    ]);
  });
});

describe('dash-hooks artifact revisions', () => {
  it('publishes the next version with --artifact and fills addresses', async () => {
    const first = JSON.parse(
      (
        await scratch.runCommand({
          sessionId: 'session-a',
          args: [await scratch.mockup('v1.html'), ...single],
        })
      ).stdout,
    );

    const second = JSON.parse(
      (
        await scratch.runCommand({
          sessionId: 'session-a',
          args: [
            ...[await scratch.mockup('v2.html'), ...single],
            ...['--artifact', first.artifactId],
            ...['--addresses', ArtifactScratch.COMMENT_ID],
          ],
        })
      ).stdout,
    );

    expect(second).toMatchObject({ artifactId: first.artifactId, version: 2 });
    expect(
      (await scratch.envelope(second.envelopeId)).payload.addresses,
    ).toEqual([ArtifactScratch.COMMENT_ID]);
  });
});

describe('dash-hooks artifact epic and initiative links', () => {
  it('carries --epic and --initiative into links, and leaves them out when not given', async () => {
    const file = await scratch.mockup('e.html');
    const run = async (extra: string[]) =>
      JSON.parse(
        (
          await scratch.runCommand({
            sessionId: 'session-a',
            args: [
              file,
              ...single,
              '--repository',
              'x/y',
              '--branch',
              'main',
              ...extra,
            ],
          })
        ).stdout,
      );

    const given = await run([
      '--epic',
      'acme/widgets#978',
      '--initiative',
      'acme/widgets#900',
    ]);
    const omitted = await run([]);

    expect((await scratch.envelope(given.envelopeId)).payload.links).toEqual({
      repository: 'x/y',
      branch: 'main',
      epic: 'acme/widgets#978',
      initiative: 'acme/widgets#900',
    });
    expect((await scratch.envelope(omitted.envelopeId)).payload.links).toEqual({
      repository: 'x/y',
      branch: 'main',
    });
  });
});

describe('dash-hooks artifact audience', () => {
  it.each([
    ['owner', ['--audience', 'owner'], 'owner'],
    ['record', ['--audience', 'record'], 'record'],
    ['nothing when the option is left out', [], undefined],
  ])('puts %s in the envelope', async (_name, extra, audience) => {
    const result = await scratch.runCommand({
      sessionId: 'session-a',
      args: [await scratch.mockup('a.html'), ...single, ...extra],
    });

    const envelope = await scratch.envelope(
      JSON.parse(result.stdout).envelopeId,
    );
    expect(envelope.payload.audience).toBe(audience);
  });

  it.each([
    [
      'an audience that is neither owner nor record',
      ['--audience', 'all'],
      'audience',
    ],
    [
      'an option it does not have',
      ['--timeout', '5'],
      'Unrecognised arguments',
    ],
  ])('exits 3 for %s, and writes nothing', async (_name, extra, message) => {
    const result = await scratch.runCommand({
      sessionId: 'session-a',
      args: [await scratch.mockup('a.html'), ...single, ...extra],
    });

    expect(result.code).toBe(3);
    expect(result.stderr).toContain(message);
    await expect(
      readdir(scratch.mailbox('session-a').sessionDirectory),
    ).rejects.toThrow();
  });
});

describe('dash-hooks artifact links and session', () => {
  it('fills repository and branch from git, and lets flags override them', async () => {
    const repo = path.join(scratch.directory, 'work');
    await mkdir(repo);
    scratch.git(['init', '-q', '-b', 'feat/mockups'], repo);
    scratch.git(
      ['remote', 'add', 'origin', 'git@github.com:acme/app.git'],
      repo,
    );
    const file = await scratch.mockup('g.html');
    const run = async (extra: string[]) =>
      JSON.parse(
        (
          await scratch.runCommand({
            sessionId: 'session-a',
            directory: repo,
            args: [file, ...single, ...extra],
          })
        ).stdout,
      );

    const fromGit = await run(['--ticket', '#673', '--pull-request', '#800']);
    const overridden = await run(['--repository', 'x/y', '--branch', 'main']);

    expect((await scratch.envelope(fromGit.envelopeId)).payload.links).toEqual({
      repository: 'acme/app',
      branch: 'feat/mockups',
      ticket: '#673',
      pullRequest: '#800',
    });
    expect(
      (await scratch.envelope(overridden.envelopeId)).payload.links,
    ).toEqual({ repository: 'x/y', branch: 'main' });
  });

  it('writes to --session rather than CLAUDE_CODE_SESSION_ID', async () => {
    const result = await scratch.runCommand({
      sessionId: 'from-env',
      args: [
        ...[await scratch.mockup('s.html'), ...single],
        ...['--session', 'from-flag'],
      ],
    });

    const { envelopeId } = JSON.parse(result.stdout);
    const envelope = await scratch.envelope(envelopeId, 'from-flag');
    expect(envelope.payload.sessionId).toBe('from-flag');
    await expect(
      readdir(scratch.mailbox('from-env').sessionDirectory),
    ).rejects.toThrow();
  });
});

describe('dash-hooks artifact failures', () => {
  it('exits 3 and writes nothing when there is no session', async () => {
    const result = await scratch.runCommand({
      args: [await scratch.mockup('n.html'), ...single],
    });

    expect(result.code).toBe(3);
    expect(result.stderr).toContain('No session');
    expect(await readdir(scratch.directory)).not.toContain('session-a');
  });

  it.each([
    ['a missing file', ['/nonexistent/a.html', ...single], 4, 'not a file'],
    [
      'an unknown kind',
      ['--kind', 'video', '--widths', 'wide', '--title', 'T'],
      3,
      'kind',
    ],
    [
      'a file and variants together',
      ['x.html', '--variant', 'A=a=b.html', ...single],
      3,
      'not both',
    ],
  ])(
    'exits non-zero with a message for %s',
    async (_name, args, code, message) => {
      const result = await scratch.runCommand({ sessionId: 'session-a', args });

      expect(result.code).toBe(code);
      expect(result.stderr).toContain(message);
      await expect(
        readdir(scratch.mailbox('session-a').sessionDirectory),
      ).rejects.toThrow();
    },
  );
});

describe('dash-hooks --help', () => {
  it('documents the artifact command', async () => {
    const result = await HookProcess.run({
      stateDirectory: scratch.directory,
      command: '--help',
      stdin: '',
    });

    expect(result.code).toBe(0);
    expect(result.stdout).toContain('dash-hooks artifact');
    expect(result.stdout).toContain('--variant');
    expect(result.stdout).toContain('--audience owner|record');
    expect(result.stdout).toContain('[--wait]');
  });
});
