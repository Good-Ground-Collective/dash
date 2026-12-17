import { writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ToolServerScratch } from '#src/__tests__/support/tool-server-scratch/tool-server-scratch.js';
import { ArtifactContentCheck } from '#src/services/artifact-publisher/artifact-content-check.js';
import { ArtifactSourceFolders } from '#src/services/tool-server/publish-artifact/artifact-source-folders.js';
import { publishArtifactCallSchema } from '#src/services/tool-server/publish-artifact/publish-artifact-call.js';
import { PublishArtifactProblems } from '#src/services/tool-server/publish-artifact/publish-artifact-problems.js';
import { PublishArtifactSalvage } from '#src/services/tool-server/publish-artifact/publish-artifact-salvage.js';
import type { ToolArguments } from '#src/services/tool-server/tool-input/tool-arguments.js';

let scratch: ToolServerScratch;
let problems: PublishArtifactProblems;

beforeEach(() => {
  scratch = new ToolServerScratch();
  problems = new PublishArtifactProblems({
    mailboxRoot: scratch.state.config.mailboxRoot,
    folders: new ArtifactSourceFolders({
      homeFolder: '/nowhere/home',
      temporaryFolders: [tmpdir()],
    }),
  });
});

afterEach(async () => {
  await scratch.remove();
});

class Calls {
  static problemsIn(
    args: ToolArguments,
    sessionId: string | undefined = 'session-a',
  ) {
    return problems.in({
      args,
      parsed: publishArtifactCallSchema.safeParse(args),
      salvaged: PublishArtifactSalvage.from(args),
      sessionId,
    });
  }
}

const call = { title: 'Layout', kind: 'html', widths: ['compact'] };

describe('PublishArtifactProblems for a call that can be sent', () => {
  it('finds nothing wrong with a page that is there, by an absolute path or one relative to the working directory', async () => {
    const file = await scratch.page('a.html');

    expect(await Calls.problemsIn({ ...call, path: file })).toEqual([]);
    expect(
      await Calls.problemsIn({
        ...call,
        path: 'a.html',
        cwd: scratch.state.directory,
      }),
    ).toEqual([]);
  });
});

describe('PublishArtifactProblems reporting everything at once', () => {
  it('lists the schema problem, the cross-field problems, the audience and every file that fails, in that order', async () => {
    const oversized = path.join(scratch.state.directory, 'big.html');
    await writeFile(oversized, 'x'.repeat(ArtifactContentCheck.MAX_BYTES + 1));
    const bare = path.join(scratch.state.directory, 'bare.html');
    await writeFile(bare, '<p>no viewport');
    const missing = path.join(scratch.state.directory, 'missing.html');

    const list = await Calls.problemsIn({
      ...call,
      title: '',
      widths: ['compact', 'compact'],
      audience: 'everyone',
      variants: [
        { key: 'A', label: 'Missing', path: missing },
        { key: 'B', label: 'Big', path: oversized },
        { key: 'C', label: 'Bare', path: bare },
        { key: 'D', label: 'Relative', path: 'd.html' },
      ],
    });

    expect(list).toEqual([
      {
        path: 'title',
        message: 'Too small: expected string to have >=1 characters',
      },
      { path: 'widths.1', message: 'Give each width once.' },
      {
        path: 'audience',
        message:
          'Use `owner` or `record`, or leave it out for `record`. Got "everyone".',
      },
      { path: 'variants.0.path', message: `${missing}: it is not a file` },
      {
        path: 'variants.1.path',
        message: `${oversized}: it is ${ArtifactContentCheck.MAX_BYTES + 1} bytes; the most an artifact may hold is ${ArtifactContentCheck.MAX_BYTES}`,
      },
      {
        path: 'variants.2.path',
        message: `${bare}: the HTML has no viewport meta tag; add <meta name="viewport" content="width=device-width, initial-scale=1">`,
      },
      {
        path: 'variants.3.path',
        message:
          'd.html is a relative path, and this call carries no working directory to resolve it against. Give an absolute path.',
      },
    ]);
  });
});

describe('PublishArtifactProblems when a field of the call is wrong', () => {
  it('still checks the file when another field of the call is wrong', async () => {
    const missing = path.join(scratch.state.directory, 'missing.html');

    expect(
      await Calls.problemsIn({ ...call, widths: [], path: missing }),
    ).toEqual([
      {
        path: 'widths',
        message: 'Too small: expected array to have >=1 items',
      },
      { path: 'path', message: `${missing}: it is not a file` },
    ]);
  });

  it('asks for either path or variants without guessing when a variant is malformed', async () => {
    const list = await Calls.problemsIn({
      ...call,
      path: await scratch.page('a.html'),
      variants: [{ key: 'A', label: '', path: '/x/a.html' }],
    });

    expect(list).toEqual([
      {
        path: 'variants.0.label',
        message: 'Too small: expected string to have >=1 characters',
      },
    ]);
  });

  it('says to give either path or variants when both are given or neither', async () => {
    const file = await scratch.page('a.html');

    expect(
      await Calls.problemsIn({
        ...call,
        path: file,
        variants: [{ key: 'A', label: 'One', path: file }],
      }),
    ).toEqual([
      {
        path: 'variants',
        message: 'Give either `path` or `variants`, not both.',
      },
    ]);
    expect(await Calls.problemsIn(call)).toEqual([
      { path: 'path', message: 'Give either `path` or `variants`.' },
    ]);
  });
});

describe('PublishArtifactProblems checking a revision', () => {
  const artifactId = '0198f3c2-7d5e-7a41-9b0c-3f2a6d1e8b01';

  it('refuses a revision of an artifact the session never published', async () => {
    const file = await scratch.page('a.html');

    expect(await Calls.problemsIn({ ...call, path: file, artifactId })).toEqual(
      [
        {
          path: 'artifactId',
          message: `This session has not published artifact ${artifactId}, and only the session that published an artifact can revise it. Leave artifactId out to publish a new artifact.`,
        },
      ],
    );
  });

  it('accepts a revision from the session that published the artifact, and refuses it from another', async () => {
    const file = await scratch.page('a.html');
    const reply = await scratch
      .publishTool({ startupSessionId: 'session-a', waitLimitMs: 0 })
      .call({ ...call, path: file }, undefined);
    const published =
      'isError' in reply ? '' : reply.structuredContent.artifactId;

    expect(
      await Calls.problemsIn(
        { ...call, path: file, artifactId: published },
        'session-a',
      ),
    ).toEqual([]);
    expect(
      await Calls.problemsIn(
        { ...call, path: file, artifactId: published },
        'session-b',
      ),
    ).toEqual([
      {
        path: 'artifactId',
        message: `This session has not published artifact ${published}, and only the session that published an artifact can revise it. Leave artifactId out to publish a new artifact.`,
      },
    ]);
  });
});
