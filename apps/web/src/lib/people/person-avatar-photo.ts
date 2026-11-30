/** Decides whether a person's avatar shows their photo or their initials. */
export class PersonAvatarPhoto {
  /** The URL to draw, or `null` to fall back to initials: when there is no photo, or this very photo already failed to load. A new URL gets its own try. */
  static shown(props: {
    avatarUrl: string | null;
    failedUrl: string | null;
  }): string | null {
    if (props.avatarUrl === null || props.avatarUrl === props.failedUrl) {
      return null;
    }
    return props.avatarUrl;
  }
}
