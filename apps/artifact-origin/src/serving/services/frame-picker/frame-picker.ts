/** The script Dash injects into every frame so a person can point at an element and see where comments are pinned. */
export interface FramePicker {
  /** The body of an inline `<script>` that waits for the parent's `picker` and `pins` messages and posts anchors under `nonce`. It never contains `</script`. */
  script(props: { nonce: string }): string;
}
