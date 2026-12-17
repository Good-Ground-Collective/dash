import { createHash } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';

import type {
  AgentArtifact,
  agentArtifactKinds,
} from '@good-ground-collective/agentic-communication-standards';

import { ArtifactContentError } from '#src/services/artifact-publisher/artifact-errors.js';

type Kind = (typeof agentArtifactKinds)[number];
type MediaType =
  AgentArtifact['payload']['variants'][number]['content']['mediaType'];

/** A file that passed every check for its kind, with the bytes that were checked. */
export interface ArtifactContent {
  bytes: Buffer;
  sha256: string;
  mediaType: MediaType;
}

const htmlComment = /<!--[\s\S]*?-->/gu;

const viewportMeta =
  /<meta\b[^>]*?\sname\s*=\s*(?:"viewport"|'viewport'|viewport(?=[\s/>]))/iu;

const svgRoot =
  /^\uFEFF?\s*(?:<\?xml[^>]*\?>\s*)?(?:<!--[\s\S]*?-->\s*)*(?:<!DOCTYPE\s+svg\b[^>]*>\s*)?(?:<!--[\s\S]*?-->\s*)*<svg[\s>/]/iu;

/**
 * Decides whether a file can be handed to Dash as an artifact of a given kind. It reads the file
 * once and returns the bytes it checked, so what is hashed and written is what was approved.
 */
export class ArtifactContentCheck {
  static readonly MAX_BYTES = 2 * 1024 * 1024;

  /**
   * `file` names the file in every message. The bytes come from `readFrom` when it is given,
   * and from `file` otherwise.
   */
  static async load(props: {
    file: string;
    readFrom?: string | undefined;
    kind: Kind;
  }): Promise<ArtifactContent> {
    const { file, kind } = props;
    const source = props.readFrom ?? file;
    const info = await stat(source).catch(() => undefined);

    if (info === undefined || !info.isFile()) {
      throw new ArtifactContentError({ file, detail: 'it is not a file' });
    }
    if (info.size === 0) {
      throw new ArtifactContentError({ file, detail: 'it is empty' });
    }
    if (info.size > ArtifactContentCheck.MAX_BYTES) {
      throw new ArtifactContentError({
        file,
        detail: `it is ${info.size} bytes; the most an artifact may hold is ${ArtifactContentCheck.MAX_BYTES}`,
      });
    }

    const bytes = await readFile(source);

    return {
      bytes,
      sha256: createHash('sha256').update(bytes).digest('hex'),
      mediaType: ArtifactContentCheck.mediaType({ file, kind, bytes }),
    };
  }

  private static mediaType(props: {
    file: string;
    kind: Kind;
    bytes: Buffer;
  }): MediaType {
    const { file, kind, bytes } = props;

    if (kind === 'image') {
      return ArtifactContentCheck.imageType({ file, bytes });
    }

    const text = ArtifactContentCheck.text({ file, bytes });

    if (kind === 'html') {
      if (!viewportMeta.test(text.replace(htmlComment, ''))) {
        throw new ArtifactContentError({
          file,
          detail:
            'the HTML has no viewport meta tag; add <meta name="viewport" content="width=device-width, initial-scale=1">',
        });
      }
      return 'text/html';
    }

    return kind === 'markdown' || kind === 'document'
      ? 'text/markdown'
      : 'text/vnd.mermaid';
  }

  private static text(props: { file: string; bytes: Buffer }): string {
    try {
      const text = new TextDecoder('utf-8', { fatal: true }).decode(
        props.bytes,
      );

      if (text.includes('\0')) {
        throw new Error('NUL byte');
      }
      return text;
    } catch {
      throw new ArtifactContentError({
        file: props.file,
        detail: 'it is not UTF-8 text',
      });
    }
  }

  private static imageType(props: { file: string; bytes: Buffer }): MediaType {
    const { bytes } = props;

    if (bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) {
      return 'image/png';
    }
    if (bytes.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex'))) {
      return 'image/jpeg';
    }
    if (
      bytes.subarray(0, 4).toString('latin1') === 'RIFF' &&
      bytes.subarray(8, 12).toString('latin1') === 'WEBP'
    ) {
      return 'image/webp';
    }
    if (ArtifactContentCheck.isSvgDocument(bytes)) {
      return 'image/svg+xml';
    }

    throw new ArtifactContentError({
      file: props.file,
      detail: 'it is not a PNG, JPEG, WebP or SVG image',
    });
  }

  /** True when `<svg>` is the document's root, after an optional BOM, XML declaration, comments and DOCTYPE. */
  private static isSvgDocument(bytes: Buffer): boolean {
    return svgRoot.test(bytes.toString('utf8', 0, 4096));
  }
}
