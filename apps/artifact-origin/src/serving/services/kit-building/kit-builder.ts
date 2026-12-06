/** Makes the kit stylesheet artifacts draw with from the web app's theme files. */
export interface KitBuilder {
  /** `dash-artifact.css`: the token blocks of every theme file, under `[data-theme][data-mode]`, with no font loads. */
  build(props: { themeFiles: readonly string[] }): string;
}
