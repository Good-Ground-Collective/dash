import type { GithubGraphqlVariables } from '#src/contracts/github-activity-response.ts';

/** Repositories split into the groups one batched GraphQL request reads as aliases. */
export class GithubRepositoryBatches {
  static get size(): number {
    return 10;
  }

  static split(fullNames: readonly string[]): string[][] {
    return Array.from(
      { length: Math.ceil(fullNames.length / GithubRepositoryBatches.size) },
      (_, batch) =>
        fullNames.slice(
          batch * GithubRepositoryBatches.size,
          (batch + 1) * GithubRepositoryBatches.size,
        ),
    );
  }

  static declarations(count: number): string {
    return Array.from(
      { length: count },
      (_, index) => `$owner${index}: String!, $name${index}: String!`,
    ).join(', ');
  }

  static aliases(props: { count: number; fields: string }): string {
    return Array.from(
      { length: props.count },
      (_, index) => `
  repository${index}: repository(owner: $owner${index}, name: $name${index}) {${props.fields}
  }`,
    ).join('');
  }

  /** The `owner0`, `name0`… variables the batch's aliases read. */
  static variables(fullNames: readonly string[]): GithubGraphqlVariables {
    return Object.fromEntries(
      fullNames.flatMap((fullName, index) => {
        const [owner = '', name = ''] = fullName.split('/');
        return [
          [`owner${index}`, owner],
          [`name${index}`, name],
        ];
      }),
    );
  }
}
