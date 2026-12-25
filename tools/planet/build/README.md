# Building places

Everything people built on the planet (and big things that aren't ground, trees or rocks) is made here in code, beforehand:
`places/<key>.mjs` puts shapes together with a kit; `make.mjs` works out how open every corner is to the light, makes simpler
versions for further away, bends it onto the ball and packs it into `web/app/planet/assets/places/<key>.bin`. The page only
loads that. What moves or can be used there gets a little code in `web/app/planet/places/<key>.js`.

    cd tools/planet/build
    node --import ../web.mjs make.mjs <key ...|all>       # a few seconds each; prints sizes, triangles per version, counts

Look at it: `~/axdio-worker/tools/look.sh <sheet> "level=3&clouds=300&at=<key>" "a=stand('<key>',turn,tilt,eye,hour,fov)" ...`
(turn: degrees to the left from the place's front; eye: metres over the ground; hour 0-24 there). Add `&x=..&z=..` metres to
the first address, or `stand(['<key>', x, z], ...)` to stand somewhere else in the place's own metres.

## A place
`export default k => { ... }`, and `export const where = '<place key>'` if the file has another name than its place in
`assets/world/places.json` (its `d`, `f` (front), `h`, `r`: flat ground of radius r). Think flat: x to the place's left hand, z ahead,
y up, metres; the bending is done for you. The true ground's height is used: `k.at(x, z, turn)` stands on it.

- `k.at(x, z, turn, y)` a kit standing there (y over the ground there); `k.with({ small: true })` a kit whose pieces all get that.
- `k.add(what, colour, shape, { x, y, z, turn, tilt, lean, by, wear, glow, lit, vary, paint, solid, thin, soft, small, inside })`
  - `what`: 'plain','felt','knit','rib','denim','cotton','canvas','corduroy','wool','velvet','silk','leather','suede','quilt','lace','straw','rope','rubber','wood','paint','worn','brass','steel','hammered','glaze','horn','cork','paper','fur','feather','vinyl','glass','planks','painted','parquet','logs','plaster','brick','ashlar','rubble','shingles','rooftiles','slateroof','thatch','tiles','marble','concrete','sheet','rust','carpet','canvasroof','hay'
  - `by: 'uv'` when a grain should run along the shape (planks, wood, cloth, roofs; the grain is v), else the picture lies on from three sides.
  - `lit` 0-1: glows when it gets dark (windows, lamps); `glow`: always (magic, screens). `wear` 0-1: rubbed finish on edges.
  - `solid: true | 'round' | 'ramp'`; for whole houses rather one `k.solid({ box: [x, z, half w, half d, turn], y: [from, to] })` by hand.
  - `small: true` for things under about half a metre (only drawn from nearby), `inside: true` for what's in rooms.
- `k.S`: shapes: `box post lathe ball tube beam plate sheet roof stairs hang circle join move turn size warp smooth` (see shapes.mjs).
- `k.seat(x, y, z, turn, kind)`, `k.spot(id, x, y, z, { r, say })`, `k.lamp(x, y, z, { colour, power, reach, flicker, when })`, `k.sign(text, x, y, z, turn, w, h, { ink, font })`, `k.mark(name, x, y, z, turn)`, `k.part(name, x, y, z, turn, kit => ...)` (moves by itself), `k.clear(x, z, r)` (nothing grows there).

## Its live code
    export default function live(w, p) { return { frame(dt) {}, use(id, spot) {}, gone() {} }; }
`p`: `parts` (Object3D by name, `.home` = { d, f, h, p, q }), `marks` ({ d, f, h }), `spots`, `seats`, `lamps` (change `.on` 0-1). Turning a part: `parts.x.quaternion.copy(parts.x.home.q).multiply(q)`.
`w`: `time` (seconds, the same for everyone), `night` 0-1, `music` { on, beat (goes up by 1 per beat), kick 0-1, energy 0-1, bass, mid, high, colour }, `awake(key)` whether that great instrument is awake for this player,
`fx` { notes(p, n, colour), burst(p, n, colours, speed, life), smoke(p, size, colour) } with p a real place (metres from the planet's middle), `sound` { play(name, { at: d, vol, rate }) }, `me` { d, y, f }.
No allocations per frame, nothing at all when far away (frame is only called while the place is loaded).

## What good looks like
- One idea per place that one gets from 200 m away; at 10 m it has layers (big shape, middle parts, small things); at 1 m the materials carry it.
- Toy-like: generous rounded shapes, 10-15 % too big details (door handles, shutters, lamps), nothing perfectly straight or level: lean by a degree or two, sag a roof, vary sizes and colours (lists of colours, `vary`).
- Sunk in: foundations go 0.2-0.3 m into the ground, stones and planters at the feet, wear where people walk.
- Doors 2.1-2.4 m, seats .42-.5 m, tables .72 m, steps .17 m, rails .95 m; people are 1.5 m tall.
- Palettes of the regions as in PLANET-PLAN.md. No neon, no plastic. Warm light at night.
- Budgets: a house up to 12k triangles at its finest, a whole place up to 150k (a town 500k), of which one sees much less thanks to the simpler versions. Files up to about 400 KB for a place, 2 MB for the town.
- Solids: everything one could walk into, floors and stairs one can stand on. No places where one gets stuck.
