import { z } from 'zod';

import { ArtifactMailboxFixtures } from '#src/questions/__tests__/support/artifacts/artifact-mailbox-fixtures.ts';
import type { VariantContent } from '#src/questions/__tests__/support/artifacts/artifact-mailbox-fixtures.ts';
import type { QuestionsHarness } from '#src/questions/__tests__/support/questions-harness.ts';

const artifactRequestsPropsSchema = z.object({
  served: z.custom<QuestionsHarness>(),
});

/** What an artifact content route answered. */
export interface ArtifactResponse {
  statusCode: number;
  body: string;
}

/** Requests to the artifact content routes of a running `QuestionsHarness`. */
export class ArtifactRequests {
  private readonly served: QuestionsHarness;

  constructor(props: z.input<typeof artifactRequestsPropsSchema>) {
    this.served = artifactRequestsPropsSchema.parse(props).served;
  }

  /** Uploads `body`, as the bench named `seth-laptop` unless a part is replaced. A `mediaType` of `null` sends none, and the digest defaults to the body's own. */
  async put(props: {
    body: Buffer;
    mediaType?: string | null;
    sha256?: string;
    authorization?: string;
    reporterName?: string;
    contentType?: string;
  }): Promise<ArtifactResponse> {
    const headers = new Map<string, string>([
      ['authorization', props.authorization ?? this.served.benchKey()],
      ['content-type', props.contentType ?? 'application/octet-stream'],
    ]);
    if (props.mediaType !== null) {
      headers.set('x-artifact-media-type', props.mediaType ?? 'text/html');
    }
    return this.send({
      method: 'PUT',
      reporterName: props.reporterName ?? 'seth-laptop',
      sha256: props.sha256 ?? ArtifactMailboxFixtures.sha256(props.body),
      headers,
      body: props.body,
    });
  }

  /** Asks whether the key's principal holds the content with this digest. */
  async head(props: {
    sha256: string;
    authorization?: string;
    reporterName?: string;
  }): Promise<ArtifactResponse> {
    return this.send({
      method: 'HEAD',
      reporterName: props.reporterName ?? 'seth-laptop',
      sha256: props.sha256,
      headers: new Map([
        ['authorization', props.authorization ?? this.served.benchKey()],
      ]),
    });
  }

  /** Uploads one variant's content with the bench key, and throws when it is refused. */
  async upload(content: VariantContent): Promise<void> {
    const response = await this.put({
      body: content.bytes,
      mediaType: content.mediaType,
    });
    if (response.statusCode >= 300) {
      throw new Error(`The upload was refused: ${response.body}`);
    }
  }

  async uploadAll(contents: VariantContent[]): Promise<void> {
    for (const content of contents) {
      await this.upload(content);
    }
  }

  private async send(props: {
    method: 'PUT' | 'HEAD';
    reporterName: string;
    sha256: string;
    headers: Map<string, string>;
    body?: Buffer;
  }): Promise<ArtifactResponse> {
    const request = {
      method: props.method,
      url: `/api/agents/${props.reporterName}/artifacts/${props.sha256}`,
      headers: Object.fromEntries(props.headers),
    };
    const response = await this.served.app.inject(
      props.body === undefined ? request : { ...request, payload: props.body },
    );
    return { statusCode: response.statusCode, body: response.body };
  }
}
