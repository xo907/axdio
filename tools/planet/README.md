# How the planet is made

What people load is in `web/app/planet/`; it needs no build step. This folder holds what made parts of it, so they can be made again.

- `three-entry.js`: what `web/app/planet/lib/three.js` consists of, and the command that packs it.
- `bake/`: works out the ground (mountains, rivers, roads, places) into `web/app/planet/assets/world/`.
- `assets/`: fetches and squeezes textures and models into `web/app/planet/assets/`.
- `dev/`: pages to look at one thing at a time.
