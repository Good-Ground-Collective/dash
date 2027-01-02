import type { TaskSessionOptionsRepository } from '#src/tasks/repositories/task-session-options/task-session-options-repository.ts';

/** Reports of a chat's session options, as a bench sends them and as they are read back. */
export class SessionOptionReports {
  /** What `offered` answers when there is no report to read. */
  static readonly NOTHING = {
    models: [],
    commands: [],
    currentModel: null,
  };

  static readonly MODEL = {
    id: 'opus',
    name: 'Opus',
    effortLevels: ['low', 'newer'],
  };

  static readonly COMMAND = {
    name: 'anthropic-skills:review (MCP)',
    description: 'Reviews',
    argumentHint: '',
    aliases: ['r'],
  };

  /** A report within every limit, of one model and one command. */
  static readonly REPORT = {
    models: [SessionOptionReports.MODEL],
    commands: [SessionOptionReports.COMMAND],
    currentModel: 'claude-opus-5-6[1m]',
  };

  /** Both lists and the current model the chat offers, read from `sessionOptions`. */
  static async offered(
    sessionOptions: TaskSessionOptionsRepository,
    chat: { workspaceId: string; taskId: string },
  ) {
    return {
      ...(await sessionOptions.models(chat)),
      commands: await sessionOptions.commands(chat),
    };
  }

  /** `report` with its model changed by `change`. */
  static withModel(change: Record<string, string | string[]>) {
    const { MODEL: model, REPORT: report } = SessionOptionReports;
    return { ...report, models: [{ ...model, ...change }] };
  }

  /** `report` with its command changed by `change`. */
  static withCommand(change: Record<string, string | string[]>) {
    const { COMMAND: command, REPORT: report } = SessionOptionReports;
    return { ...report, commands: [{ ...command, ...change }] };
  }
}
