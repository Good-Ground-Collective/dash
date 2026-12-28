import { z } from 'zod';

import type {
  BoxGitAuthor,
  StartGitAuthor,
} from '#src/run/services/box-git-author/box-git-author.ts';
import type { CommandRunner } from '#src/run/services/command-runner/command-runner.ts';
import { ExecFileCommandRunner } from '#src/run/services/command-runner/exec-file-command-runner.ts';

const gitTimeoutMs = 10_000;

export const commandBoxGitAuthorPropsSchema = z.object({
  commands: z
    .custom<CommandRunner>()
    .default(() => new ExecFileCommandRunner())
    .describe('Runs git in the container.'),
});

export class CommandBoxGitAuthor implements BoxGitAuthor {
  private readonly commands: CommandRunner;

  constructor(props: z.input<typeof commandBoxGitAuthorPropsSchema>) {
    this.commands = commandBoxGitAuthorPropsSchema.parse(props).commands;
  }

  async apply(author: StartGitAuthor): Promise<void> {
    await this.set('user.name', author.name);
    await this.set('user.email', author.email);
  }

  private async set(key: string, value: string | undefined): Promise<void> {
    if (value === undefined || (await this.configured(key))) {
      return;
    }
    try {
      await this.git(['config', '--global', key, value]);
    } catch {
      return;
    }
  }

  /** Asked from the root folder, which is in no repository, so only system and global config answer. */
  private async configured(key: string): Promise<boolean> {
    try {
      await this.git(['-C', '/', 'config', '--includes', '--get', key]);
      return true;
    } catch {
      return false;
    }
  }

  private async git(args: string[]): Promise<void> {
    await this.commands.run('git', args, gitTimeoutMs);
  }
}
