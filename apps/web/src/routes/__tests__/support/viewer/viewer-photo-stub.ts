import type { IncomingMessage, ServerResponse } from 'node:http';

type PhotoMode = 'none' | 'available' | 'broken';

/**
 * The photo the stub viewer has. `POST /api/auth/__stub/viewer-photo?mode=available` gives them the stub's own
 * avatar, `broken` a link that answers 404, and `none` (the default) leaves them with initials.
 */
export class ViewerPhotoStub {
  private mode: PhotoMode = 'none';
  private origin = 'http://localhost';

  /** Answers the mode switch and returns `true`, or returns `false` for any other request. */
  serve(props: {
    request: IncomingMessage;
    response: ServerResponse;
    url: URL;
  }): boolean {
    if (!props.url.pathname.endsWith('/__stub/viewer-photo')) return false;
    const mode = props.url.searchParams.get('mode');
    this.mode = mode === 'available' || mode === 'broken' ? mode : 'none';
    this.origin = `http://${props.request.headers.host ?? 'localhost'}`;
    props.response.writeHead(204).end();
    return true;
  }

  reset(): void {
    this.mode = 'none';
  }

  withPhoto<T extends object>(person: T): T & { image: string | null } {
    return { ...person, image: this.image() };
  }

  private image(): string | null {
    const stub = `${this.origin}/integrations/github/__stub`;
    if (this.mode === 'available') return `${stub}/avatars/ada.svg`;
    if (this.mode === 'broken') return `${stub}/missing/ada.svg`;
    return null;
  }
}
