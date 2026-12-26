import { z } from 'zod';
import { SeededRows } from '#src/workspaces/__tests__/support/memberships/seeded/seeded-rows.ts';

const isolationSidePropsSchema = z.object({ tag: z.enum(['a', 'b']) });

/** The names and ids of one seeded workspace. Everything only it holds carries its marker or its id prefix. */
export class IsolationSide {
  readonly tag: 'a' | 'b';
  readonly marker: string;
  readonly idPrefix: string;
  readonly rows: SeededRows;
  readonly ownerId: string;
  readonly workspaceId: string;

  constructor(props: z.input<typeof isolationSidePropsSchema>) {
    this.tag = isolationSidePropsSchema.parse(props).tag;
    this.marker = this.tag === 'a' ? 'alphaco' : 'bravoco';
    this.idPrefix = `${this.tag.repeat(8)}-`;
    this.ownerId = `${this.idPrefix}0000-4000-8000-00000000000a`;
    this.rows = new SeededRows({
      tag: this.tag,
      ownerId: this.ownerId,
      memberId: cyId,
    });
    this.workspaceId = this.rows.workspaceId;
  }

  id(number: number): string {
    return this.rows.id(number);
  }
}

/** The one person who belongs to both workspaces and has the second one active. */
export const cyId = 'cccccccc-0000-4000-8000-00000000000c';
