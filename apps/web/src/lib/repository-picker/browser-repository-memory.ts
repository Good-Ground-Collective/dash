import { z } from 'zod';
import { BrowserStoredList } from '#lib/browser-storage/browser-stored-list.ts';
import { RepositoryChoices } from '#lib/repository-picker/repository-choices.ts';

export const browserRepositoryMemoryPropsSchema = z.object({
  workspaceId: z.string().min(1),
});

export type BrowserRepositoryMemoryProps = z.input<
  typeof browserRepositoryMemoryPropsSchema
>;

/** The repository last picked in a workspace, remembered in this browser. */
export class BrowserRepositoryMemory {
  private readonly list: BrowserStoredList<z.ZodString>;

  constructor(props: BrowserRepositoryMemoryProps) {
    const { workspaceId } = browserRepositoryMemoryPropsSchema.parse(props);
    this.list = new BrowserStoredList({
      key: `dash:repository-picker:last:${workspaceId}`,
      item: z.string(),
    });
  }

  /**
   * The repository to have chosen: `picked` while it is listed, else the remembered one while
   * that is listed, else `''`. Either comes back as `repositories` spells it.
   */
  restore(props: { repositories: readonly string[]; picked: string }): string {
    const { repositories, picked } = props;
    const [remembered = ''] = this.list.read();
    return (
      RepositoryChoices.listedName({ repositories, name: picked }) ||
      RepositoryChoices.listedName({ repositories, name: remembered })
    );
  }

  remember(fullName: string): void {
    this.list.write([fullName]);
  }
}
