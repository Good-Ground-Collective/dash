const heredocOperatorPattern =
  /(?<!<)<<(?!<)(-?)[ \t]*(?:'([^']*)'|"([^"]*)"|([^\s;|&<>()'"]+))/g;

interface PendingHeredoc {
  delimiter: string;
  stripTabs: boolean;
}

/** Removes heredoc bodies from a shell command, so text a heredoc carries is never read as a command. */
export class HeredocBodies {
  /**
   * The command without its heredoc bodies: the lines after a `<<WORD`, `<<-WORD`, `<<'WORD'` or
   * `<<"WORD"` operator through the delimiter line (tab-stripped for `<<-`). An unterminated body
   * runs to the end of the command. `<<<` here-strings are not heredocs.
   */
  static strip(command: string): string {
    const kept: string[] = [];
    let pending: PendingHeredoc[] = [];

    for (const line of command.split('\n')) {
      const current = pending[0];
      if (current === undefined) {
        kept.push(line);
        pending = HeredocBodies.operatorsIn(line);
        continue;
      }

      const text = current.stripTabs ? line.replace(/^\t+/, '') : line;
      if (text === current.delimiter) {
        pending = pending.slice(1);
      }
    }

    return kept.join('\n');
  }

  private static operatorsIn(line: string): PendingHeredoc[] {
    return [...line.matchAll(heredocOperatorPattern)].map((match) => ({
      stripTabs: match[1] === '-',
      delimiter: match[2] ?? match[3] ?? match[4] ?? '',
    }));
  }
}
