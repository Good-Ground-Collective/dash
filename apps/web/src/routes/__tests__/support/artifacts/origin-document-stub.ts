import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

import { ArtifactDocumentSamples } from '#support/artifacts/artifact-document-samples.ts';

const originRoot = new URL(
  '../../../../../../artifact-origin/',
  import.meta.url,
);

const frameSchema = z.object({
  theme: z.enum(['characters', 'disciplined']),
  mode: z.enum(['light', 'dark']),
  width: z.number().nullable(),
  nonce: z.string(),
});

type Frame = z.output<typeof frameSchema>;

/** The part of the origin's frame wrapper the stub calls. */
interface OriginFrameWrapper {
  markdown(props: { markdown: string; frame: Frame }): string;
  mermaid(props: { diagram: string; frame: Frame }): string;
}

const wrapperModuleSchema = z.object({
  StandardFrameWrapper:
    z.custom<
      new (props: {
        kitCss: string;
        mermaidSource: string;
      }) => OriginFrameWrapper
    >(),
});

const kitModuleSchema = z.object({
  PostcssKitBuilder: z.custom<
    new () => {
      build(props: { themeFiles: string[]; proseCss: string }): string;
    }
  >(),
});

/** The artifact origin's own frame wrapper, built from its source and its pinned Mermaid, answering the Markdown and Mermaid samples. It is the origin's real conversion, kit and diagram script running in the stub's frame, not a copy of them. */
export class OriginDocumentStub {
  private wrapper: Promise<OriginFrameWrapper> | null = null;

  /** The wrapper page for the sample `variantKey`, as the origin would write it for `frame`. */
  async page(props: {
    variantKey: string;
    frame: z.input<typeof frameSchema>;
  }): Promise<string> {
    const wrapper = await this.load();
    const frame = frameSchema.parse(props.frame);
    return props.variantKey === ArtifactDocumentSamples.NOTES_KEY
      ? wrapper.markdown({ markdown: ArtifactDocumentSamples.NOTES, frame })
      : wrapper.mermaid({ diagram: ArtifactDocumentSamples.DIAGRAM, frame });
  }

  private load(): Promise<OriginFrameWrapper> {
    this.wrapper ??= OriginDocumentStub.build();
    return this.wrapper;
  }

  /** Whether `variantKey` is one of the sample documents. */
  static handles(variantKey: string): boolean {
    return (
      variantKey === ArtifactDocumentSamples.NOTES_KEY ||
      variantKey === ArtifactDocumentSamples.DIAGRAM_KEY
    );
  }

  private static async build(): Promise<OriginFrameWrapper> {
    const { StandardFrameWrapper: wrapperClass } = wrapperModuleSchema.parse(
      await import(
        OriginDocumentStub.originFile(
          'src/serving/services/frame-wrapping/standard-frame-wrapper.ts',
        ).href
      ),
    );
    const { PostcssKitBuilder: kitBuilderClass } = kitModuleSchema.parse(
      await import(
        OriginDocumentStub.originFile(
          'src/serving/services/kit-building/postcss-kit-builder.ts',
        ).href
      ),
    );
    const themeFiles = ['disciplined.css', 'characters.css'].map((name) =>
      readFileSync(
        new URL(`../web/src/lib/theme/themes/${name}`, originRoot),
        'utf8',
      ),
    );
    const proseCss = readFileSync(
      OriginDocumentStub.originFile('src/serving/resources/prose/prose.css'),
      'utf8',
    );
    const mermaidSource = readFileSync(
      fileURLToPath(
        OriginDocumentStub.originFile(
          'node_modules/mermaid/dist/mermaid.min.js',
        ),
      ),
      'utf8',
    );
    return new wrapperClass({
      kitCss: new kitBuilderClass().build({ themeFiles, proseCss }),
      mermaidSource,
    });
  }

  private static originFile(path: string): URL {
    return new URL(path, originRoot);
  }
}
