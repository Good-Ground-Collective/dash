# Brand assets

## Dash icon (pebbles)

- `assets/brand/dash-icon.svg` is the master: a square 1024px artwork of three smiling pebbles in a tray on stripes.
- `apps/web/static/favicon.svg` is the master with a 230px-radius rounded-corner clip.
- `apple-touch-icon.png` (180px), `icon-192.png` and `icon-512.png` in `apps/web/static` are rendered from the master.
- `assets/brand/Dash.icon` is a layered Icon Composer file with three groups (pebbles, tray, stripes), for the future iOS app. It has no baked-in shading, because Liquid Glass supplies depth. Its layer SVGs in `assets/brand/Dash.icon/Assets` repeat the master's geometry with rounded coordinates, so update them alongside the master.

Apple's exact six-colour palette is kept intentionally (owner decision).

## Re-rendering the PNGs

Edit `assets/brand/dash-icon.svg` first, then mirror the change in `apps/web/static/favicon.svg` and the `assets/brand/Dash.icon` layers. To re-render the PNGs from the master, for example with `rsvg-convert`:

```sh
rsvg-convert -w 512 -h 512 assets/brand/dash-icon.svg -o apps/web/static/icon-512.png
rsvg-convert -w 192 -h 192 assets/brand/dash-icon.svg -o apps/web/static/icon-192.png
rsvg-convert -w 180 -h 180 assets/brand/dash-icon.svg -o apps/web/static/apple-touch-icon.png
```

These are example commands. The committed PNGs were not regenerated with these exact commands, so a re-render may differ slightly in pixels.

`assets/brand/Dash.icon/icon.json` is rewritten by Icon Composer in its own style, so `.prettierignore` skips `assets/brand/*.icon/`.
