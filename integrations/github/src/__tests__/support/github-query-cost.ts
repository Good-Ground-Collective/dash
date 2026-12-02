import { z } from 'zod';

const connectionField =
  /(?<name>\w+)\s*\((?<args>[^()]*)\)(?:\s*@\w+\s*\([^()]*\))*\s*\{|(?<open>\{)|(?<close>\})/gu;
const pageSize = /(?:first|last):\s*(?<size>\d+|\$\w+)/u;
const idList = /ids:\s*\$(?<variable>\w+)/u;

/**
 * GitHub's GraphQL points for a document, by its published rule: every connection costs the
 * number of requests needed to fill it, which is the product of the page sizes of the
 * connections above it, and the total of all of them over 100, rounded, is the cost, at least
 * 1. A leaf connection's own page size only counts as a multiplier for what is nested in it.
 */
export class GithubQueryCost {
  static of(props: {
    document: string;
    variables: Record<string, number | readonly string[]>;
  }): number {
    const body = props.document.replace(/^\s*query\s+\w+\s*\([^)]*\)/u, '');
    const multipliers = [1];
    let requests = 0;

    for (const match of body.matchAll(connectionField)) {
      const { name, args, close } = match.groups ?? {};
      if (close !== undefined) {
        multipliers.pop();
        continue;
      }
      if (name === undefined) {
        multipliers.push(multipliers.at(-1) ?? 1);
        continue;
      }
      const size = GithubQueryCost.pageSizeOf({
        args: args ?? '',
        variables: props.variables,
      });
      const parent = multipliers.at(-1) ?? 1;
      if (size === null) {
        multipliers.push(parent);
      } else {
        requests += parent;
        multipliers.push(parent * size);
      }
    }
    return Math.max(1, Math.round(requests / 100));
  }

  private static pageSizeOf(props: {
    args: string;
    variables: Record<string, number | readonly string[]>;
  }): number | null {
    const ids = idList.exec(props.args)?.groups?.['variable'];
    if (ids !== undefined) {
      const list = props.variables[ids];
      return Array.isArray(list) ? list.length : 0;
    }
    const size = pageSize.exec(props.args)?.groups?.['size'];
    if (size === undefined) {
      return null;
    }
    const value = size.startsWith('$')
      ? props.variables[size.slice(1)]
      : Number(size);
    const number = z.number().safeParse(value);
    return number.success ? number.data : null;
  }
}
