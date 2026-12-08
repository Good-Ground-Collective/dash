/** Observes the work a scanner does, so a test can count it instead of timing it. */
export interface ScanProbe {
  /** Called with the number of characters a scan step reads. */
  visit(characters: number): void;
}

export const noScanProbe: ScanProbe = { visit: () => undefined };
