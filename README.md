# LayerForge

LayerForge is a browser-based cartoon and anime layer studio for turning a flat image into an editable illustration stack. It is designed for character art, cel-style artwork, and clean images with visible outlines and separated color regions.

## Features

- Upload PNG, JPG, WEBP, or SVG artwork locally in the browser.
- Detect up to six dominant color/subject regions and present them as named layers.
- Toggle layer visibility, adjust opacity, recolor regions, and reorder the stack.
- Compare the original artwork with the edited composite.
- Reset edits without losing the uploaded source image.
- Export the current composition as PNG, layered SVG, layered PSD, or EPS.
- Keep artwork local in the browser; no upload account or backend is required.

## Export formats

**PSD** is a real Photoshop-readable layered file. Each detected region is exported as an independent RGBA layer with its current visibility, opacity, and color treatment. It is the best option when the next editing step happens in Photoshop.

**SVG** is exported with named Inkscape/Illustrator layer groups and one embedded image per detected region. Illustrator can open the layer groups and the artwork is easy to place or compose, but the current detector produces raster masks rather than true Bézier paths. Use Illustrator Image Trace or Inkscape Trace Bitmap when editable vector paths are required.

**EPS** is exported as Illustrator-compatible flattened RGB artwork. EPS does not reliably carry a modern layer stack, so use PSD for editable layers and SVG for a named-layer composition. EPS is useful for applications or print workflows that still require a PostScript container.

**PNG** remains the simplest flattened preview/export format.

## Run locally

```bash
pnpm install
pnpm dev
```

Then open the Vite preview. The project uses a client-only React/Vite stack and has no required server or database.

## Technical notes

Layer detection is intentionally conservative: it quantizes the image palette, assigns pixels to the nearest dominant color cluster, and keeps each mask in memory. This works best for clean cartoon, anime, sticker, and cel-animation images. Occluded or hidden geometry cannot be recovered from a flat raster source automatically.

The project is maintained on GitHub at [Mohamadx2/Layereiz](https://github.com/Mohamadx2/Layereiz). The next vector-focused milestone would add contour tracing and Bézier path cleanup so SVG/EPS exports contain real vector geometry instead of embedded raster masks.
