import { FenceAwareMarkdownBlockScanner } from '#src/bodies/markdown/markdown-block-scanner.js';
import type { MarkdownBlockScanner } from '#src/bodies/markdown/markdown-block-scanner.js';
import type { FenceAwareMarkdownBlockScannerProps } from '#src/bodies/markdown/markdown-block-scanner-props.js';

/** @deprecated Renamed to `MarkdownBlockScanner`. */
export type MarkdownBlocks = MarkdownBlockScanner;

/** @deprecated Renamed to `FenceAwareMarkdownBlockScanner`. */
export class FenceAwareMarkdownBlocks extends FenceAwareMarkdownBlockScanner {}

/** @deprecated Renamed to `FenceAwareMarkdownBlockScannerProps`. */
export type FenceAwareMarkdownBlocksProps = FenceAwareMarkdownBlockScannerProps;
