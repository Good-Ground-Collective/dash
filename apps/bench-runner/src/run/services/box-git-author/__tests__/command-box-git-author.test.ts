import { describe, expect, it } from 'vitest';

import { CommandBoxGitAuthor } from '#src/run/services/box-git-author/command-box-git-author.ts';
import type { CommandRunner } from '#src/run/services/command-runner/command-runner.ts';

/** A git that holds `held` at system or global scope and records what is written. */
class FakeGit implements CommandRunner {
  readonly written: (readonly string[])[] = [];

  private readonly held: string[];
  private readonly writeFails: boolean;

  constructor(props: { held: string[]; writeFails?: boolean }) {
    this.held = props.held;
    this.writeFails = props.writeFails ?? false;
  }

  async run(_command: string, args: readonly string[]): Promise<string> {
    if (args.includes('--get')) {
      if (this.held.includes(args.at(-1) ?? '')) {
        return 'held';
      }
      throw new Error('exit 1');
    }
    if (this.writeFails) {
      throw new Error('read-only file system');
    }
    this.written.push(args);
    return '';
  }
}

describe('CommandBoxGitAuthor', () => {
  const author = { name: `-Zoë "Z" O'Neil`, email: 'zoe@example.test' };

  it('sets the values git has none of, as they are', async () => {
    const git = new FakeGit({ held: [] });

    await new CommandBoxGitAuthor({ commands: git }).apply(author);

    expect(git.written).toStrictEqual([
      ['config', '--global', 'user.name', author.name],
      ['config', '--global', 'user.email', author.email],
    ]);
  });

  it('leaves a value the image or the run already set', async () => {
    const git = new FakeGit({ held: ['user.name'] });

    await new CommandBoxGitAuthor({ commands: git }).apply(author);

    expect(git.written).toStrictEqual([
      ['config', '--global', 'user.email', author.email],
    ]);
  });

  it('writes nothing for a value the bench has none of', async () => {
    const git = new FakeGit({ held: [] });

    await new CommandBoxGitAuthor({ commands: git }).apply({});

    expect(git.written).toStrictEqual([]);
  });

  it('does not fail the run when git cannot write', async () => {
    const git = new FakeGit({ held: [], writeFails: true });

    await expect(
      new CommandBoxGitAuthor({ commands: git }).apply(author),
    ).resolves.toBeUndefined();
  });
});
