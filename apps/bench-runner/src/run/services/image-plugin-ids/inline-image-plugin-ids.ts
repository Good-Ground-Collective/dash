import type { ImagePluginIds } from '#src/run/services/image-plugin-ids/image-plugin-ids.ts';

/** Claude Code names a plugin passed by path `name@inline`, whatever marketplace it came from. */
export class InlineImagePluginIds implements ImagePluginIds {
  readonly heartbeats = 'dash-heartbeats@inline';

  twinOf(id: string): string {
    return `${id.slice(0, id.indexOf('@'))}@inline`;
  }
}
