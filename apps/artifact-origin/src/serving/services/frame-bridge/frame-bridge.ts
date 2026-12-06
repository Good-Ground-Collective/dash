/** The script Dash injects into every frame so the artifact can talk to its parent. */
export interface FrameBridge {
  /** The body of an inline `<script>` that installs `window.dash` and posts to the parent under `nonce`. It never contains `</script`. */
  script(props: { nonce: string }): string;
}
