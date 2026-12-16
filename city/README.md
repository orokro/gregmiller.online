# City theme demo

Standalone prototype of the top-down city theme: a scrolling page of dummy posts with a
procedural city underneath. Buildings line every street, posts sit on city blocks, and
traffic drives around without clipping or gridlocking.

```bash
npm run city            # http://localhost:5190 (also on your LAN for phones)
node city/test/soak.mjs # headless traffic soak test (see below)
```

URL options: `?mood=night|dusk|day`, `?tilt=0|1`, `?seed=N`, `?posts=N`. The settings in the
sidebar have the same toggles, plus roof tones / roof UV variety, "Show lanes" (the lane graph: blue lanes, pink = city-edge
entries, green/yellow/orange = straight/right/left paths), traffic density and pause.
Settings stick in localStorage.

## Layout (src/layout.js)

The city fills a **frame**: from the sidebar's inner edge (when it's pinned, 900px+; the
viewport edge when it's a drawer) to the right edge of the viewport, and from the top to the
bottom of the document.

```
            top row (cut by the page top), faces down
  ===============================================   street
  R |  L R  |  UUUUUUUUUUU  |  L R  | L
  R |  L R  |  L [post] R   |  L R  | L      outer columns (cut by the frame edge) face
  R |  L R  |  DDDDDDDDDDD  |  L R  | L      their avenue only; extra back-to-back columns
  ===============================================   appear on wide screens
            bottom row (cut by the page bottom), faces up
```

Rules: the buildings around a post stick out past it by 20-80% of their roof (never hidden,
never showing their backs); the top row, bottom row and outer columns are always cut by the
frame edges so the city reads as continuing off the page.

Every gap (post to frame edge, post to post) is solved to fit exactly, sharing any
difference from the default sizes between:
- where the frame edge cuts the edge row (`edgeRange`)
- street / avenue widths (`streetRange`)                     - lever 2
- depth of extra back-to-back columns/rows (`doubleRange`)
- how far the post's buildings stick out (`marginRange`)     - lever 3

Extra back-to-back columns (and rows, if the header/footer gap is tall) are added as the
space grows; both sides always get the same number. Building counts just follow the
lengths (lever 1). If a gap can't be fitted, a global scale for everything is tried
(`scaleRange`, lever 4). On narrow pages the side buildings are dropped and the avenue runs
off the edge; on very narrow pages (phones) the post's block runs off the edge.

The panel shows what the solver picked (scale, avenues per side, where the edges cut).

## Traffic (src/roads.js, src/traffic.js)

- Lanes are straight, one per direction, cars drive on the right.
- Turns are quarter ellipses tangent to both lanes (circles when both streets are the
  same width), so a turn always meets both lanes exactly.
- Each intersection is 4 quadrant cells. A car near the stop line asks for its path; it's
  granted only if every cell its whole body sweeps (cars are longer than a cell) is free (or held by a car ahead on the same
  path) and its exit lane has room. It gives cells back as its rear bumper clears them.
  Nobody waits while holding anything, so two cars can never block each other.
- Requests are served oldest-first; cars stuck behind a full exit lane pick another way.
- Car following is the Intelligent Driver Model, and every move is hard-clamped to the gap
  ahead, so cars can't overlap even on a bad frame.
- New cars only appear past the page edges or on off-screen roads (no pop-in).
- The signals show each approach's state: red = waiting for a slot, green = clear.

The sim is plain JS (no three.js), so `city/test/soak.mjs` runs it headless:
`node city/test/soak.mjs [minutes] [docW] [posts] [seed] [density]`. It checks every car
pair for overlap twice a second, reports anything stationary for more than 15s, and
checks no intersection reservation is left behind.

## Assets (public/models)

| file | was | now |
|---|---|---|
| kit.glb (building kit) | 100.6 MB | 1.15 MB |
| cars.glb (10 cars) | 10.8 MB | 0.6 MB |
| street_light.glb | 0.86 MB | 28 KB |

Textures resized (kit 512, cars/lamp 256) and converted to WebP, cars simplified to ~2k
triangles, geometry meshopt-compressed (three's `MeshoptDecoder`). Signal.glb (10 MB) isn't
used; signals are glow sprites.

## Rendering

- Fixed canvas, off-axis camera locked to the page (same idea as the site's engine): the
  ground plane matches the DOM exactly, anything with height parallaxes.
- Everything is instanced: one InstancedMesh per (kit part, material) and per (car, part),
  ~190 draw calls in total including shadows and post.
- Post: HDR scene target with MSAA, bloom (mip chain: stepped downsample + tent upsample, so
  small lights don't turn into flickering blocks), ACES, grade, vignette, grain, and an
  optional tilt-shift (off by default; doesn't sell the miniature look from straight above).
  See src/post.js.
- Night/dusk/day moods: src/main.js `MOODS`.
- Variety: every street lamp has its own bulb colour/strength (a few old ones flicker),
  every car its own headlight colour, headlights are cones on the road, and shop fronts are
  randomly mirrored / hue-shifted per building.

## Tuning

All sizes are in `src/config.js` (lane width, building scale, car scale, camera height,
traffic density and speeds, driving model).

## Roofs

Each building's roof gets a tone (greys, tar, blue-grey, warm) and optionally its own
texture scale/offset (`roofTint`, `roofSaturation`, `roofUvJitter` in config; toggles and a
"Roof colour" slider in the sidebar).

## Not done yet

- Porting into the site as a theme (the layout already works from content box rects).
- Mobile scroll sync: this demo uses a fixed canvas, the site engine's document-anchored
  strip will fix that when ported.
- Facade windows are lit, but from straight above you mostly see roofs; rooftop lights or
  lit skylights would add more night sparkle.
