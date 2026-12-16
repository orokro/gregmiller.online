# City theme demo

Standalone prototype of the top-down city theme: a scrolling page of dummy posts with a
procedural city underneath. Buildings line every street, posts sit on city blocks, and
traffic drives around without clipping or gridlocking.

```bash
npm run city            # http://localhost:5190 (also on your LAN for phones)
node city/test/soak.mjs # headless traffic soak test (see below)
```

URL options: `?mood=night|dusk|day`, `?tilt=0|1`, `?seed=N`, `?posts=N`. The panel top-right
has the same toggles, plus "Show lanes" (the lane graph: blue lanes, pink = city-edge
entries, green/yellow/orange = straight/right/left paths), traffic density and pause.
Settings stick in localStorage.

## Layout (src/layout.js)

```
DDDDDDDDDDDDDDD      top row, faces down onto the first street
===============      horizontal street (cars enter/leave past the page edges)
R | UUUUUUU | L      side blocks face the vertical streets,
R | L [ ] R | L      the block under each post faces out on all 4 sides
R | DDDDDDD | L
===============
UUUUUUUUUUUUUUU      bottom row, faces up
```

Horizontal streets sit above the first post, in the middle of each gap between posts, and
below the last post. Vertical streets run left and right of the post column. If the screen
is too narrow for side blocks (phones), the vertical streets are dropped and each row of
blocks spans the full width.

## Traffic (src/roads.js, src/traffic.js)

- Lanes are straight, one per direction, cars drive on the right.
- Turns are exact quarter circles tangent to both lanes, so the radius always fits.
- Each intersection is 4 quadrant cells. A car near the stop line asks for its path; it's
  granted only if every cell the path sweeps is free (or held by a car ahead on the same
  path) and its exit lane has room. It gives cells back as its rear bumper clears them.
  Nobody waits while holding anything, so two cars can never block each other.
- Requests are served oldest-first; cars stuck behind a full exit lane pick another way.
- Car following is the Intelligent Driver Model, and every move is hard-clamped to the gap
  ahead, so cars can't overlap even on a bad frame.
- New cars only appear past the page edges or on off-screen roads (no pop-in).
- The signals show each approach's state: red = waiting for a slot, green = clear.

The sim is plain JS (no three.js), so `city/test/soak.mjs` runs it headless:
`node city/test/soak.mjs [minutes] [docW] [posts] [seed] [density]`. It checks every car
pair for overlap twice a second and reports anything stationary for more than 15s.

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
- Post: HDR scene target with MSAA, bloom, ACES, grade, vignette, grain, and tilt-shift
  (blur outside a horizontal band). See src/post.js.
- Night/dusk/day moods: src/main.js `MOODS`.

## Tuning

All sizes are in `src/config.js` (lane width, building scale, car scale, camera height,
traffic density and speeds, driving model).

## Not done yet

- Porting into the site as a theme (the layout already works from content box rects).
- Mobile scroll sync: this demo uses a fixed canvas, the site engine's document-anchored
  strip will fix that when ported.
- Facade windows are lit, but from straight above you mostly see roofs; rooftop lights or
  lit skylights would add more night sparkle.
