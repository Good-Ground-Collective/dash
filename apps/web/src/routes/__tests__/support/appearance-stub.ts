import type { IncomingMessage, ServerResponse } from 'node:http';
import { z } from 'zod';
import { ViewerPhotoStub } from './viewer/viewer-photo-stub.ts';

const appearanceSchema = z.object({
  theme: z.enum(['characters', 'disciplined']),
  mode: z.enum(['light', 'dark']),
});

type StubTheme = z.infer<typeof appearanceSchema>['theme'];

export interface AppearanceStubAnswer {
  status: number;
  body: object;
}

/** Mission Control's saved appearance, and the photo, for the e2e tests' one person, in memory. */
export class AppearanceStub {
  private theme: StubTheme = 'characters';
  private colorMode: 'light' | 'dark' | null = null;
  private readonly photo = new ViewerPhotoStub();

  reset(): void {
    this.theme = 'characters';
    this.colorMode = null;
    this.photo.reset();
  }

  /** Answers `POST /__stub/viewer-photo?mode=` and returns `true`, or returns `false` for any other request. */
  servePhoto(props: {
    request: IncomingMessage;
    response: ServerResponse;
    url: URL;
  }): boolean {
    return this.photo.serve(props);
  }

  save(body: string): AppearanceStubAnswer {
    const input = appearanceSchema.parse(JSON.parse(body || '{}'));
    this.theme = input.theme;
    this.colorMode = input.mode;
    return { status: 200, body: input };
  }

  /** The person as the session lookup returns them, with their appearance. */
  withAppearance<T extends object>(
    person: T,
  ): T & {
    theme: StubTheme;
    colorMode: 'light' | 'dark' | null;
    image: string | null;
  } {
    return {
      ...this.photo.withPhoto(person),
      theme: this.theme,
      colorMode: this.colorMode,
    };
  }
}
