/** The script Dash injects into a document's frame so a person can select a passage to comment on it and see where earlier comments sit. */
export interface FrameTextAnchors {
  /** The body of an inline `<script>` that reports the passage a person selects, draws the passages Dash asks it to mark, and posts under `nonce`. It never contains `</script`. */
  script(props: { nonce: string }): string;
}
