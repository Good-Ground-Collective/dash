/** One file of the kit an agent previews its artifact with. */
export interface KitPreviewFile {
  name: string;
  content: string;
}

/** The kit as an agent can open it locally: the stylesheet and bridge the origin injects into every frame, written out as plain files. */
export interface KitPreview {
  /** `dash-artifact.css` and the bridge script, built from the same sources the origin serves. */
  files(): KitPreviewFile[];
}
