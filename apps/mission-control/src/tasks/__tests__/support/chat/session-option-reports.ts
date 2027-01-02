/** Reports of a chat's session options, as a bench sends them. */
export class SessionOptionReports {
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
