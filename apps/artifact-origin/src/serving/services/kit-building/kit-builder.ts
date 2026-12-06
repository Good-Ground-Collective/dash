/** Makes the kit stylesheet artifacts draw with: the web app's theme tokens, and the prose styles that dress Markdown and Mermaid pages in them. */
export interface KitBuilder {
  /** `dash-artifact.css`: the token blocks of every theme file, under `[data-theme][data-mode]`, with no font loads, followed by `proseCss` as it is. */
  build(props: { themeFiles: readonly string[]; proseCss: string }): string;
}
