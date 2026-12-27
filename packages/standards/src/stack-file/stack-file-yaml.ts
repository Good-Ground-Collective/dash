import {
  CST,
  isAlias,
  isMap,
  isScalar,
  isSeq,
  Lexer,
  type ParsedNode,
  type Scalar,
  parseAllDocuments,
  Parser,
} from 'yaml';
import { z } from 'zod';

import { stackFileMaxDepth } from '#src/contracts/stack-file/stack-file-limits.js';
import type { ContractDocument } from '#src/contracts/contract-document.js';
import { StackFileRefusal } from '#src/stack-file/stack-file-refusal.js';

const stackFileYamlProps = z.string();

/** Turns the text of a stack file into the one value the Go reader also reads from it, or refuses it. */
export class StackFileYaml {
  private readonly text: string;

  private constructor(text: string) {
    this.text = stackFileYamlProps.parse(text);
  }

  private nodeValue(
    node: ParsedNode | null,
    depth: number,
    flow: boolean,
    segments: readonly (string | number)[],
  ): ContractDocument {
    if (node === null) return null;
    if (isAlias(node)) {
      throw new StackFileRefusal({
        message: 'Anchors, aliases and tags are not allowed.',
      });
    }
    if (isScalar(node)) {
      if (flow) StackFileYaml.checkFlowScalar(node);

      return StackFileYaml.scalarValue(node.value);
    }
    if (depth >= stackFileMaxDepth) {
      throw new StackFileRefusal({ message: 'The file is nested too deeply.' });
    }
    if (isSeq(node)) {
      const inFlow = flow || node.flow === true;

      return node.items.map((item, index) =>
        this.nodeValue(item, depth + 1, inFlow, [...segments, index]),
      );
    }
    if (!isMap(node)) {
      throw new StackFileRefusal({
        message: 'The file cannot be read as YAML.',
      });
    }

    const inFlow = flow || node.flow === true;
    const entries = new Map<string, ContractDocument>();
    for (const { key, value } of node.items) {
      const name = StackFileYaml.keyName(key);
      if (inFlow) StackFileYaml.checkFlowScalar(key);
      this.checkKeyLine(key, inFlow);
      if (entries.has(name)) {
        throw new StackFileRefusal({
          message: 'A mapping repeats a key.',
          segments: [...segments],
        });
      }
      entries.set(
        name,
        this.nodeValue(value, depth + 1, inFlow, [...segments, name]),
      );
    }

    return Object.fromEntries(entries);
  }

  /** The Go parser needs a key and its `:` on one line, and inside brackets a space after a plain key's `:`, without which it reads the `:` as part of the key. */
  private checkKeyLine(key: ParsedNode, flow: boolean): void {
    const [start, end] = key.range;
    const indicator =
      StackFileYaml.INDICATOR.exec(this.text.slice(end))?.[0] ?? '';
    if (indicator === '') return;

    const split = `${this.text.slice(start, end)}${indicator}`.includes('\n');
    const touching =
      flow &&
      isScalar(key) &&
      key.type === 'PLAIN' &&
      !/^[ \r\n]/.test(this.text.slice(end + indicator.length));

    const length = Array.from(
      `${this.text.slice(start, end)}${indicator.slice(0, -1)}`,
    ).length;

    if (split || touching || length > StackFileYaml.KEY_MAX) {
      throw new StackFileRefusal({
        message: 'The file cannot be read as YAML.',
      });
    }
  }

  /** A surrogate escape, which only the Go parser refuses as this one should, or `\/`, which it does not know. */
  private static readonly REFUSED_ESCAPE =
    /(?<!\\)(?:\\\\)*\\(?:\/|(?:u|U0000)[dD][89a-fA-F][0-9a-fA-F]{2})/;

  /** Space and comments up to a key's `:`. A comment ends at its line break, so there is one way to match and the time stays linear. */
  private static readonly INDICATOR = /^(?:[ \r\n]|#[^\n]*\n)*:/;

  /** The most characters the Go parser allows from the start of a key to its `:`. */
  private static readonly KEY_MAX = 1024;

  /** What a scalar may be. A number that is not finite reads as null, as the Go reader reads it. */
  private static readonly SCALAR = z
    .union([z.string(), z.boolean(), z.number()])
    .nullable()
    .catch(null);

  static value(text: string): ContractDocument {
    StackFileYaml.checkTokens(text);

    const documents = parseAllDocuments(text, {
      version: '1.2',
      schema: 'core',
      merge: false,
      uniqueKeys: false,
      strict: true,
      logLevel: 'silent',
    });
    const [document, second] = Array.isArray(documents) ? documents : [];

    if (!document || second) {
      throw new StackFileRefusal({
        message: 'The file must hold one YAML document.',
      });
    }
    if (document.errors.length > 0 || document.warnings.length > 0) {
      throw new StackFileRefusal({
        message: 'The file cannot be read as YAML.',
      });
    }

    return new StackFileYaml(text).nodeValue(document.contents, 0, false, []);
  }

  /** Refuses anchors, aliases, explicit tags and some escapes, and bounds the nesting before the composer recurses into it. */
  private static checkTokens(text: string): void {
    const parser = new Parser();
    let blockScalar = false;

    for (const lexeme of new Lexer().lex(text)) {
      const type = blockScalar ? null : CST.tokenType(lexeme);
      blockScalar = lexeme === CST.SCALAR;

      if (type === 'anchor' || type === 'alias' || type === 'tag') {
        throw new StackFileRefusal({
          message: 'Anchors, aliases and tags are not allowed.',
        });
      }
      if (
        type === 'double-quoted-scalar' &&
        StackFileYaml.REFUSED_ESCAPE.test(lexeme)
      ) {
        throw new StackFileRefusal({
          message: 'Surrogate escapes and `\\/` are not allowed.',
        });
      }
      Array.from(parser.next(lexeme));
      if (parser.stack.length > stackFileMaxDepth * 2) {
        throw new StackFileRefusal({
          message: 'The file is nested too deeply.',
        });
      }
    }
  }

  /** Refuses the plain values inside brackets that the two parsers read differently: with a `?`, a `:` at either end, or a bare `-`. */
  private static checkFlowScalar(node: ParsedNode): void {
    if (!isScalar(node) || node.type !== 'PLAIN') return;

    const source = node.source;
    if (
      source.startsWith(':') ||
      source.endsWith(':') ||
      source === '-' ||
      source.includes('?')
    ) {
      throw new StackFileRefusal({
        message: 'The file cannot be read as YAML.',
      });
    }
  }

  /** A key is its text as written, so `True` and `true` are two keys in both readers. */
  private static keyName(key: ParsedNode): string {
    if (!isScalar(key)) {
      throw new StackFileRefusal({
        message: 'A mapping key must be a plain value.',
      });
    }

    if (key.source === '' && key.type === 'PLAIN') {
      throw new StackFileRefusal({
        message: 'A mapping key must not be empty.',
      });
    }

    return key.source;
  }

  private static scalarValue(value: Scalar['value']): ContractDocument {
    return StackFileYaml.SCALAR.parse(value);
  }
}
