/** One simple command read from a shell line: its words and the operator that ended it. */
export interface SimpleCommand {
  /** The command's words, quotes removed; redirections and their targets are not words. */
  words: string[];
  /** `&&`, `||`, `<<`, `;`, `|`, `&`, `#` (a comment), a newline, or `''` at the end of the line. */
  operator: string;
  /**
   * Where the next command begins in the source: the index just after the terminating operator
   * (`&&`, `||`, `<<`, `;`, `|`, `&` or the newline); for a comment, the index of the newline that
   * ends it, or the end of the source when no newline follows; the end of the source when the
   * line ends without an operator.
   */
  end: number;
}

const controlPairs = new Set(['&&', '||', '<<']);

/** Reads simple commands from a shell line without evaluating anything. */
export class ShellLineReader {
  /**
   * Reads one simple command from `start`, honouring quotes: an operator character inside single
   * or double quotes is part of a word. Redirections (`> file`, `2>&1`, `&> file`, `< file`) are
   * consumed with their targets and add no word. A number just before `>`, `<` or their pairs is
   * a file descriptor and dropped, unless it was quoted or the operator is `&>` or `&>>`.
   * `undefined` when it holds a subshell, substitution, backslash or unterminated quote, which
   * this reader does not evaluate.
   */
  static simpleCommand(
    source: string,
    start: number,
  ): SimpleCommand | undefined {
    const words: string[] = [];
    let word: string | undefined;
    let skipNext = false;
    let quoted = false;
    let index = start;

    const flush = (): void => {
      if (word !== undefined) {
        if (!skipNext) {
          words.push(word);
        }
        skipNext = false;
      }
      word = undefined;
      quoted = false;
    };
    const finish = (operator: string, end: number): SimpleCommand => {
      flush();

      return { words, operator, end };
    };

    while (index < source.length) {
      const char = source.charAt(index);
      const next = source.charAt(index + 1);
      const redirection = ShellLineReader.redirectionLength(source, index);

      if (char === ' ' || char === '\t') {
        flush();
        index += 1;
      } else if (char === '\n' || char === '\r') {
        return finish('\n', index + 1);
      } else if (char === "'" || char === '"') {
        const closing = ShellLineReader.closingQuote(source, index);
        if (closing === undefined) {
          return undefined;
        }
        quoted = true;
        word = (word ?? '') + source.slice(index + 1, closing);
        index = closing + 1;
      } else if (ShellLineReader.evaluates(char, next)) {
        return undefined;
      } else if (char === '#' && word === undefined) {
        return finish('#', ShellLineReader.commentEnd(source, index));
      } else if (redirection > 0) {
        word = ShellLineReader.withoutDescriptor(word, quoted, char);
        flush();
        skipNext = true;
        index += redirection;
      } else if (';|&<'.includes(char)) {
        const pair = char + next;
        const operator = controlPairs.has(pair) ? pair : char;

        return finish(operator, index + (pair === '|&' ? 2 : operator.length));
      } else {
        word = (word ?? '') + char;
        index += 1;
      }
    }

    return finish('', index);
  }

  /**
   * The word, or `undefined` when it is an unquoted number that is a descriptor for the
   * redirection whose operator starts with `operatorStart`; `&>` and `&>>` have none.
   */
  private static withoutDescriptor(
    word: string | undefined,
    quoted: boolean,
    operatorStart: string,
  ): string | undefined {
    const descriptor =
      word !== undefined &&
      !quoted &&
      operatorStart !== '&' &&
      /^\d+$/.test(word);

    return descriptor ? undefined : word;
  }

  /** Whether the character starts a backslash, backtick, subshell or `$(` substitution. */
  private static evaluates(char: string, next: string): boolean {
    return (
      char === '\\' ||
      char === '`' ||
      char === '(' ||
      char === ')' ||
      (char === '$' && next === '(')
    );
  }

  /** The index of the newline ending the comment that starts at `start`, or the source's end. */
  private static commentEnd(source: string, start: number): number {
    const found = /[\n\r]/.exec(source.slice(start));

    return found === null ? source.length : start + found.index;
  }

  /**
   * The length of the redirection operator at `index` (`>`, `>>`, `>&`, `>|`, `<`, `<&`, `&>`,
   * `&>>`), or 0 when there is none. `<<` is a heredoc, not a redirection.
   */
  private static redirectionLength(source: string, index: number): number {
    const char = source.charAt(index);
    const next = source.charAt(index + 1);

    if (char === '&') {
      if (next !== '>') {
        return 0;
      }

      return source.charAt(index + 2) === '>' ? 3 : 2;
    }
    if (char !== '<' && char !== '>') {
      return 0;
    }
    if (char === '<') {
      return { '<': 0, '&': 2 }[next] ?? 1;
    }

    return next !== '' && '>&|'.includes(next) ? 2 : 1;
  }

  /**
   * The index of the quote closing the one at `open`; `undefined` if unterminated, substituting,
   * or holding a backslash inside double quotes. Single quotes keep a backslash literal.
   */
  private static closingQuote(
    source: string,
    open: number,
  ): number | undefined {
    const quote = source.charAt(open);
    let index = open + 1;
    while (index < source.length) {
      const char = source.charAt(index);
      if (char === quote) {
        return index;
      }
      if (quote === '"') {
        const substitutes =
          char === '`' || (char === '$' && source.charAt(index + 1) === '(');
        if (substitutes) {
          return undefined;
        }
        if (char === '\\') {
          return undefined;
        }
      }
      index += 1;
    }

    return undefined;
  }
}
