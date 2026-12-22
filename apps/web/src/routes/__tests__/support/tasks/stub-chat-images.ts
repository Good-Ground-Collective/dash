export const imagePath =
  /^\/api\/tasks\/(?<id>[\w-]+)\/images\/(?<sha256>[0-9a-f]{64})$/u;

/** A one pixel PNG, which is every stored image's bytes. */
const pictureBytes = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);

/** What the image route of Mission Control answers the chat stub's callers with. */
export interface ChatImageAnswer {
  status: number;
  body: object;
}

/** The image side of the chat stub: whether images can be sent, what was uploaded, and the one refusal that can be queued. */
export class StubChatImages {
  private available = true;
  private refuseNext = false;
  private stored: string[] = [];
  private named: string[][] = [];

  get imagesAvailable(): boolean {
    return this.available;
  }

  /** Records the image ids a message was sent with, which is what `received` lists. */
  recordSentImages(imageIds: string[]): void {
    this.named.push(imageIds);
  }

  /** The images each message named, and the sha256 of each image taken, in order. */
  received() {
    return { sentImages: this.named, uploaded: this.stored };
  }

  reset(): void {
    this.available = true;
    this.refuseNext = false;
    this.stored = [];
    this.named = [];
  }

  /** The bytes `GET /api/tasks/:taskId/images/:sha256` answers for an image of the task taken earlier, or `null` for any other request. */
  picture(props: {
    method: string;
    pathname: string;
    taskId: string;
  }): Buffer | null {
    const named = imagePath.exec(props.pathname)?.groups;
    const sha256 = named?.['sha256'];
    return props.method === 'GET' &&
      named?.['id'] === props.taskId &&
      sha256 !== undefined &&
      this.stored.includes(sha256)
      ? pictureBytes
      : null;
  }

  /** Takes image storage away with `on=0`, and gives it back with any other `on`. */
  setAvailable(query: URLSearchParams): void {
    this.available = query.get('on') !== '0';
  }

  /** Makes the next upload answer 422 as an image over 5 MiB does. */
  refuseNextUpload(): void {
    this.refuseNext = true;
  }

  /** Answers `PUT /api/tasks/:taskId/images/:sha256` as Mission Control does. */
  take(props: { method: string; sha256: string | undefined }): ChatImageAnswer {
    if (props.method !== 'PUT' || props.sha256 === undefined) {
      return { status: 404, body: { code: 'NOT_FOUND' } };
    }
    if (!this.available) {
      return { status: 503, body: { code: 'TASK_IMAGES_UNAVAILABLE' } };
    }
    if (this.refuseNext) {
      this.refuseNext = false;
      return {
        status: 422,
        body: { issue: 'too-large', message: 'The image is over 5 MiB.' },
      };
    }
    this.stored.push(props.sha256);
    return {
      status: 201,
      body: {
        id: props.sha256,
        sha256: props.sha256,
        bytes: 1,
        mediaType: 'image/png',
      },
    };
  }
}
