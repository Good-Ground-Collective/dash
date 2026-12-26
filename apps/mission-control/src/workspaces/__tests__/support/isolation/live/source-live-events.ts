import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const source = fileURLToPath(new URL('../../../../../', import.meta.url));
const eventNames = [
  /EventType\s*=\s*'([^']+)'/g,
  /\btype:\s*'([a-z][\w-]*(?:\.[\w-]+)+)'/g,
];
const personAudience = /\{\s*kind:\s*'person',([^{}]*)\}/g;

/** What the source publishes to live streams, read from its text. */
export class SourceLiveEvents {
  /** Every event name it spells out, as a constant or where it builds an event. */
  static kinds(): string[] {
    const names = SourceLiveEvents.files().flatMap(({ text }) =>
      eventNames.flatMap((pattern) =>
        [...text.matchAll(pattern)].map(([, name = '']) => name),
      ),
    );
    return [...new Set(names)].sort();
  }

  /** The files that address a person without naming a workspace. */
  static unnamedWorkspacePublishers(): string[] {
    return SourceLiveEvents.files()
      .filter(({ file, text }) => {
        return (
          !file.includes('/contracts/live-event') &&
          [...text.matchAll(personAudience)].some(
            ([, rest = '']) =>
              !rest.includes('workspaceId') && !rest.includes('userId: string'),
          )
        );
      })
      .map(({ file }) => file)
      .sort();
  }

  private static files(): { file: string; text: string }[] {
    return readdirSync(source, { recursive: true, encoding: 'utf8' })
      .filter((file) => file.endsWith('.ts') && !file.includes('__tests__'))
      .map((file) => ({
        file,
        text: readFileSync(join(source, file), 'utf8'),
      }));
  }
}
