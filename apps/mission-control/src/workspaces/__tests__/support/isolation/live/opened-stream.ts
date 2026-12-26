import { type ClientRequest, get, type IncomingMessage } from 'node:http';
import { z } from 'zod';

const openedStreamPropsSchema = z.object({
  request: z.custom<ClientRequest>(),
  response: z.custom<IncomingMessage>(),
});

/** One person's open `/events` stream, over a real socket, keeping what arrived. */
export class OpenedStream {
  private readonly request: ClientRequest;
  private text = '';

  constructor(props: z.input<typeof openedStreamPropsSchema>) {
    const { request, response } = openedStreamPropsSchema.parse(props);
    this.request = request;
    response.setEncoding('utf8');
    response.on('data', (chunk: string) => {
      this.text += chunk;
    });
  }

  received(): string {
    return this.text;
  }

  close(): void {
    this.request.destroy();
  }

  static async open(props: {
    url: string;
    cookie: string;
  }): Promise<OpenedStream> {
    return new Promise((resolve, reject) => {
      const request = get(
        props.url,
        { headers: { cookie: props.cookie } },
        (response) => {
          if (response.statusCode !== 200) {
            reject(new Error(`/events answered ${response.statusCode}`));
            return;
          }
          response.once('data', () => {
            resolve(stream);
          });
          const stream = new OpenedStream({ request, response });
        },
      );
      request.on('error', reject);
    });
  }
}
