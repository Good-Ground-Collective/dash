/** The Mermaid script Dash brings into a frame that has a diagram to draw. */
export interface DiagramLibrary {
  /** A `<script>` element holding all of Mermaid, so the frame loads nothing from outside. */
  markup(): string;
}
