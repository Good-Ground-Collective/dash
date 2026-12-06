/** What reading a document's markup found. */
export interface MarkupFindings {
  viewport: boolean;
  base: boolean;
  refresh: boolean;
  scripts: boolean;
  externalReferences: string[];
  unreadable: string | null;
}

/** A named attribute and its value, as the document spells them. */
export type MarkupAttribute = readonly [name: string, value: string];
