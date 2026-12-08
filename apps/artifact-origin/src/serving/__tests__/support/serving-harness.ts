import Fastify, { type FastifyInstance } from 'fastify';

import { InMemoryArtifactBytes } from '#src/serving/__tests__/support/in-memory-artifact-bytes.ts';
import { InMemoryArtifactVersions } from '#src/serving/__tests__/support/in-memory-artifact-versions.ts';
import type { ArtifactVariantMetadata } from '#src/serving/contracts/artifact-version-metadata.ts';
import { ServingModule } from '#src/serving/module.ts';
import { InlineDiagramLibrary } from '#src/serving/services/diagram-library/inline-diagram-library.ts';
import { FileDocumentRuntime } from '#src/serving/services/document-runtime/file-document-runtime.ts';
import { FileFrameBridge } from '#src/serving/services/frame-bridge/file-frame-bridge.ts';
import { FileFrameTextAnchors } from '#src/serving/services/frame-text-anchors/file-frame-text-anchors.ts';
import { FileFramePicker } from '#src/serving/services/frame-picker/file-frame-picker.ts';
import { KitFrameWrapper } from '#src/serving/services/frame-wrapping/kit-frame-wrapper.ts';
import { MarkdownItMarkdownRenderer } from '#src/serving/services/markdown-rendering/markdown-it-markdown-renderer.ts';

/** What the harness serves. */
export class ServingFixtures {
  static readonly WEB_ORIGIN = 'https://dash.example.test';
  static readonly KIT_CSS = "[data-theme='disciplined'] { --ink: #111; }";
  static readonly VERSION_ID = '30000000-0000-4000-8000-000000000001';
  static readonly DOCUMENT_VERSION_ID = '30000000-0000-4000-8000-000000000002';
  static readonly THUMBNAIL_SHA = 'c'.repeat(64);
  static readonly HTML =
    '<!doctype html><html lang="en"><head><title>Login</title><style>body{color:red}</style></head><body><h1>Sign in</h1></body></html>';
  static readonly PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  static readonly NONCE = 'frame-nonce-1234';
  static readonly MERMAID_SOURCE = 'globalThis.mermaid = { fake: true };';
  static readonly MARKDOWN =
    '# Notes\n\n<script>alert(1)</script>\n\n| a | b |\n|---|---|\n| 1 | 2 |\n';
  static readonly MARKDOWN_WITH_DIAGRAM =
    '# Flow\n\n```mermaid\ngraph TD\n  A --> B\n```\n';
  static readonly DOCUMENT =
    '# Plan\n\nFirst paragraph.\n\n| a | b |\n|---|---|\n| 1 | 2 |\n';
  static readonly MERMAID = 'graph TD\n  A["<b>Start</b>"] --> B\n';

  /** The path that asks for `variantKey` of `VERSION_ID`, with `query` after it. */
  static frameUrl(variantKey: string, query = ''): string {
    return `/v/${ServingFixtures.VERSION_ID}/${variantKey}${query}`;
  }

  /** A variant of `VERSION_ID` held at `objectKey`. */
  static variant(
    key: string,
    mediaType: ArtifactVariantMetadata['mediaType'],
    objectKey: string,
  ): ArtifactVariantMetadata {
    return { key, mediaType, sha256: 'd'.repeat(64), bytes: 10, objectKey };
  }
}

/** The module over one accepted version, with an HTML variant `a`, an image variant `shot`, a Markdown variant `notes`, a Markdown variant `flow` with a Mermaid fence, a Mermaid variant `diagram` and a variant `gone` whose object is missing, and one thumbnail, all held in memory. */
export class ServingHarness {
  static module(): ServingModule {
    const bytes = new InMemoryArtifactBytes();
    bytes.put('owner/html', new TextEncoder().encode(ServingFixtures.HTML));
    bytes.put('owner/png', ServingFixtures.PNG);
    bytes.put('owner/md', new TextEncoder().encode(ServingFixtures.MARKDOWN));
    bytes.put(
      'owner/md-diagram',
      new TextEncoder().encode(ServingFixtures.MARKDOWN_WITH_DIAGRAM),
    );
    bytes.put(
      'owner/mermaid',
      new TextEncoder().encode(ServingFixtures.MERMAID),
    );
    bytes.put(
      `thumbnails/${ServingFixtures.THUMBNAIL_SHA}.png`,
      ServingFixtures.PNG,
    );

    const versions = new InMemoryArtifactVersions();
    versions.add({
      versionId: ServingFixtures.VERSION_ID,
      kind: 'html',
      variants: [
        ServingFixtures.variant('a', 'text/html', 'owner/html'),
        ServingFixtures.variant('shot', 'image/png', 'owner/png'),
        ServingFixtures.variant('notes', 'text/markdown', 'owner/md'),
        ServingFixtures.variant('flow', 'text/markdown', 'owner/md-diagram'),
        ServingFixtures.variant('diagram', 'text/vnd.mermaid', 'owner/mermaid'),
        ServingFixtures.variant('gone', 'text/html', 'owner/missing'),
      ],
    });

    bytes.put('owner/doc', new TextEncoder().encode(ServingFixtures.DOCUMENT));
    versions.add({
      versionId: ServingFixtures.DOCUMENT_VERSION_ID,
      kind: 'document',
      variants: [ServingFixtures.variant('doc', 'text/markdown', 'owner/doc')],
    });

    return new ServingModule({
      versions,
      bytes,
      wrapper: new KitFrameWrapper({
        kitCss: ServingFixtures.KIT_CSS,
        bridge: new FileFrameBridge(),
        picker: new FileFramePicker(),
        textAnchors: new FileFrameTextAnchors(),
        markdown: new MarkdownItMarkdownRenderer(),
        runtime: new FileDocumentRuntime(),
        diagrams: new InlineDiagramLibrary({
          source: ServingFixtures.MERMAID_SOURCE,
        }),
      }),
      webOrigin: ServingFixtures.WEB_ORIGIN,
      logLevel: 'silent',
      build: { version: 'v1.2.3', commit: 'abc123' },
    });
  }

  /** A ready app serving the module. */
  static async app(): Promise<FastifyInstance> {
    const app = Fastify({ logger: false });
    ServingHarness.module().register(app);
    await app.ready();
    return app;
  }
}
