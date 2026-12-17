import { mkdir, readdir, realpath, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { OutsideFoldersRefusal } from '#src/__tests__/support/outside-folders-refusal/outside-folders-refusal.js';
import { ToolServerScratch } from '#src/__tests__/support/tool-server-scratch/tool-server-scratch.js';
import { ArtifactContentCheck } from '#src/services/artifact-publisher/artifact-content-check.js';
import { ArtifactSourceFolders } from '#src/services/tool-server/publish-artifact/artifact-source-folders.js';
import { publishArtifactCallSchema } from '#src/services/tool-server/publish-artifact/publish-artifact-call.js';
import { PublishArtifactProblems } from '#src/services/tool-server/publish-artifact/publish-artifact-problems.js';
import { PublishArtifactSalvage } from '#src/services/tool-server/publish-artifact/publish-artifact-salvage.js';
import type { ToolArguments } from '#src/services/tool-server/tool-input/tool-arguments.js';

const session = 'session-a';
const page = '<meta name="viewport" content="width=device-width"><p>page';
const call = { title: 'Layout', kind: 'html', widths: ['compact'] };

let scratch: ToolServerScratch;
let root: string;
let project: string;
let temporary: string;
let home: string;
let problems: PublishArtifactProblems;

beforeEach(async () => {
  scratch = new ToolServerScratch();
  root = await realpath(scratch.state.directory);
  project = path.join(root, 'project');
  temporary = path.join(root, 'temporary');
  home = path.join(root, 'home');
  await mkdir(path.join(project, '.git'), { recursive: true });
  await mkdir(temporary);
  await mkdir(path.join(root, 'outside'));
  await mkdir(path.join(root, 'project-secrets'));
  await writeFile(path.join(project, 'inside.html'), page);
  await writeFile(path.join(temporary, 'scratch.html'), page);
  await writeFile(path.join(root, 'outside', 'secret.html'), page);
  await writeFile(path.join(root, 'project-secrets', 'key.html'), page);
  await symlink(
    path.join(root, 'outside', 'secret.html'),
    path.join(project, 'link.html'),
  );
  problems = new PublishArtifactProblems({
    mailboxRoot: scratch.state.config.mailboxRoot,
    folders: new ArtifactSourceFolders({
      homeFolder: home,
      temporaryFolders: [temporary],
    }),
  });
});

afterEach(async () => {
  await scratch.remove();
});

class Checking {
  static problemsIn(args: ToolArguments) {
    return problems.in({
      args,
      parsed: publishArtifactCallSchema.safeParse(args),
      salvaged: PublishArtifactSalvage.from(args),
      sessionId: session,
    });
  }

  static outside(props: {
    given: string;
    allowed?: string;
    notCounted?: string;
    homeUnknown?: boolean;
  }) {
    return OutsideFoldersRefusal.message({
      allowed: `${project}, ${temporary}`,
      ...props,
    });
  }
}

describe('PublishArtifactProblems limiting files to the project and temporary folders', () => {
  it('allows the working folder, the rest of its checkout and the temporary folders', async () => {
    const cwd = path.join(project, 'docs');
    await mkdir(cwd);
    const variants = ['../inside.html', `${temporary}/scratch.html`].map(
      (file, index) => ({ key: `V${index}`, label: 'Page', path: file }),
    );

    expect(await Checking.problemsIn({ ...call, cwd, variants })).toEqual([]);
  });

  it('refuses a file outside before reading any of it, the same whether it is there or not', async () => {
    await writeFile(
      path.join(root, 'outside', 'big.html'),
      'x'.repeat(ArtifactContentCheck.MAX_BYTES + 1),
    );
    const given = [
      '../outside/secret.html',
      '../outside/big.html',
      '../outside/missing.html',
    ];

    const found = await Promise.all(
      given.map((file) =>
        Checking.problemsIn({ ...call, path: file, cwd: project }),
      ),
    );

    expect(found).toEqual(
      given.map((file) => [
        {
          path: 'path',
          message: Checking.outside({ given: file }),
        },
      ]),
    );
  });
});

describe('PublishArtifactProblems reporting a file outside the allowed folders', () => {
  it('checks every variant, and refuses links, `..` segments and a sibling folder that shares a prefix', async () => {
    const variants = [
      { key: 'A', label: 'Inside', path: 'inside.html' },
      { key: 'B', label: 'Link', path: 'link.html' },
      { key: 'C', label: 'Dots', path: 'docs/../../outside/secret.html' },
      { key: 'D', label: 'Sibling', path: '../project-secrets/key.html' },
    ];

    expect(
      await Checking.problemsIn({ ...call, cwd: project, variants }),
    ).toEqual([
      {
        path: 'variants.1.path',
        message: Checking.outside({ given: 'link.html' }),
      },
      {
        path: 'variants.2.path',
        message: Checking.outside({ given: 'docs/../../outside/secret.html' }),
      },
      {
        path: 'variants.3.path',
        message: Checking.outside({ given: '../project-secrets/key.html' }),
      },
    ]);
  });

  it('keeps the message for a missing file that would be in an allowed folder', async () => {
    const missing = path.join(project, 'missing.html');

    expect(
      await Checking.problemsIn({ ...call, path: missing, cwd: project }),
    ).toEqual([{ path: 'path', message: `${missing}: it is not a file` }]);
  });

  it("reports a refused file together with the call's other problems", async () => {
    expect(
      await Checking.problemsIn({
        ...call,
        audience: 'everyone',
        path: 'link.html',
        cwd: project,
      }),
    ).toEqual([
      {
        path: 'audience',
        message:
          'Use `owner` or `record`, or leave it out for `record`. Got "everyone".',
      },
      { path: 'path', message: Checking.outside({ given: 'link.html' }) },
    ]);
  });
});

describe('PublishArtifactProblems when the working folder is the home folder or missing', () => {
  it('counts only the temporary folders when the working folder is the home folder or there is none', async () => {
    const insideHome = path.join(home, 'notes.html');
    await mkdir(home);
    await writeFile(insideHome, page);

    expect(
      await Checking.problemsIn({
        ...call,
        path: insideHome,
        cwd: home,
      }),
    ).toEqual([
      {
        path: 'path',
        message: Checking.outside({
          given: insideHome,
          allowed: temporary,
          notCounted: home,
        }),
      },
    ]);
    expect(
      await Checking.problemsIn({ ...call, path: `${temporary}/scratch.html` }),
    ).toEqual([]);
    expect(
      await Checking.problemsIn({ ...call, path: `${project}/inside.html` }),
    ).toEqual([
      {
        path: 'path',
        message: Checking.outside({
          given: `${project}/inside.html`,
          allowed: temporary,
        }),
      },
    ]);
  });
});

describe('publish_artifact over stdio refusing a file outside the allowed folders', () => {
  it('lists the reason and the allowed folders, and writes nothing', async () => {
    const server = scratch.startServer();
    await server.initialize();
    const readme = fileURLToPath(
      new URL('../../../../../README.md', import.meta.url),
    );
    const allowed = new Set([
      root,
      await realpath(tmpdir()),
      await realpath('/tmp'),
    ]);

    const reply = await server.callTool('publish_artifact', {
      ...call,
      kind: 'markdown',
      path: readme,
      cwd: root,
      sessionId: session,
    });

    expect(reply).toEqual(
      ToolServerScratch.refusal({
        tool: 'publish_artifact',
        problems: [
          `path: ${Checking.outside({ given: readme, allowed: [...allowed].join(', ') })}`,
        ],
      }),
    );
    expect(await scratch.outboxNames(session)).toEqual([]);
    await expect(
      readdir(scratch.mailbox(session).sessionDirectory),
    ).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('starts and refuses every file when the server is started with a relative HOME', async () => {
    const server = scratch.startServer({
      HOME: 'relative-home',
    });
    await server.initialize();

    const reply = await server.callTool('publish_artifact', {
      ...call,
      path: `${project}/inside.html`,
      cwd: project,
      sessionId: session,
    });

    expect(reply).toEqual(
      ToolServerScratch.refusal({
        tool: 'publish_artifact',
        problems: [
          `path: ${Checking.outside({
            given: `${project}/inside.html`,
            allowed: 'none',
            homeUnknown: true,
          })}`,
        ],
      }),
    );
  });
});
