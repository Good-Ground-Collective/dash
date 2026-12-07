import { StandardFrameWrapper } from '@dash/artifact-origin/frame-wrapping';
import { PostcssKitBuilder } from '@dash/artifact-origin/kit-building';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

import { ArtifactDocumentSamples } from '#support/artifacts/artifact-document-samples.ts';

const frameSchema = z.object({
  theme: z.enum(['characters', 'disciplined']),
  mode: z.enum(['light', 'dark']),
  width: z.number().nullable(),
  nonce: z.string(),
});

/** The artifact origin's own frame wrapper, built from its source and its pinned Mermaid, answering the Markdown, document and Mermaid samples. It is the origin's real conversion, kit and diagram script running in the stub's frame, not a copy of them. */
export class OriginDocumentStub {
  private wrapper: StandardFrameWrapper | null = null;

  /** The wrapper page for the sample `variantKey`, as the origin would write it for `frame`. */
  page(props: {
    variantKey: string;
    frame: z.input<typeof frameSchema>;
  }): string {
    const wrapper = this.load();
    const frame = frameSchema.parse(props.frame);
    if (props.variantKey === ArtifactDocumentSamples.READING_KEY) {
      return wrapper.document({
        markdown: ArtifactDocumentSamples.READING,
        frame,
      });
    }
    return props.variantKey === ArtifactDocumentSamples.NOTES_KEY
      ? wrapper.markdown({ markdown: ArtifactDocumentSamples.NOTES, frame })
      : wrapper.mermaid({ diagram: ArtifactDocumentSamples.DIAGRAM, frame });
  }

  private load(): StandardFrameWrapper {
    this.wrapper ??= OriginDocumentStub.build();
    return this.wrapper;
  }

  /** Whether `variantKey` is one of the sample documents. */
  static handles(variantKey: string): boolean {
    return (
      variantKey === ArtifactDocumentSamples.NOTES_KEY ||
      variantKey === ArtifactDocumentSamples.READING_KEY ||
      variantKey === ArtifactDocumentSamples.DIAGRAM_KEY
    );
  }

  private static build(): StandardFrameWrapper {
    const themeFiles = ['disciplined.css', 'characters.css'].map((name) =>
      readFileSync(
        new URL(`../../../../lib/theme/themes/${name}`, import.meta.url),
        'utf8',
      ),
    );
    return new StandardFrameWrapper({
      kitCss: new PostcssKitBuilder().build({
        themeFiles,
        proseCss: OriginDocumentStub.resolved(
          '@dash/artifact-origin/prose.css',
        ),
      }),
      mermaidSource: OriginDocumentStub.resolved('mermaid/dist/mermaid.min.js'),
    });
  }

  private static resolved(specifier: string): string {
    return readFileSync(fileURLToPath(import.meta.resolve(specifier)), 'utf8');
  }
}
