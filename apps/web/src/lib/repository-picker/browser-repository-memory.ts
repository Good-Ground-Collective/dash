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

  /** The remembered repository if it is still one of `repositories`, else `''`. */
  recall(repositories: readonly string[]): string {
    const [name = ''] = this.list.read();
    return RepositoryChoices.spelling({ repositories, name });
  }

  remember(fullName: string): void {
    this.list.write([fullName]);
  }
}
