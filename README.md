# Arvedson · BAR maps

Maps for [Beyond All Reason](https://www.beyondallreason.info/) by Arvedson, with a 3D preview of each one in the browser:
**https://arvedson.github.io/bar-maps/**

| Map | Size | Version | Status | Download |
|---|---|---|---|---|
| Violet Massif | 24x14, 4v4 | 1.0 | In review | [violet_massif.sdz](https://github.com/Arvedson/bar-maps/releases/download/violet-massif-1.0/violet_massif.sdz) |
| Hades Caldera | 18x18, 4v4–6v6 | 1.2 | In review | [hades_caldera.sdz](https://github.com/Arvedson/bar-maps/releases/download/hades-caldera-1.2/hades_caldera.sdz) |
| Ember Fork | 10x10, 1v1 | 2.0 (v1 also in the viewer) | In review | [ember_fork.sdz](https://github.com/Arvedson/bar-maps/releases/download/v2.0/ember_fork.sdz) (v1: [ember_fork.sdz](https://github.com/Arvedson/bar-maps/releases/download/v1/ember_fork.sdz)) |
| Basalt Isle | 12x12, 1v1 | 2.0 (v1 also in the viewer) | In review | [basalt_isle.sdz](https://github.com/Arvedson/bar-maps/releases/download/v2.0/basalt_isle.sdz) (v1: [basalt_isle.sdz](https://github.com/Arvedson/bar-maps/releases/download/v1/basalt_isle.sdz)) |

To play one, put the `.sdz` in BAR's `data/maps` folder.

## Updating the site

- **Status changes** (a map gets accepted): edit `status` in `maps.json` (`accepted`, `review` or `wip`), then run `node tools/build-pages.js`.
- **A new map or a new build**: run `node tools/export.js path/to/map.sdz maps/<id>`, then `sh tools/jpegs.sh maps/<id>` (needs ffmpeg). Together they write everything the engine draws the map with: the heightmap and its normals, the ground texture, the detail normal and specular maps, the splat distribution and splat detail textures, the sky, the light, fog and water of `mapinfo.lua`, the metal spots, geos, features and start positions; and `features.json` with the models and textures the map's features use, copied into the shared `models/` from the map's archive or, when it does not ship them, from BAR's own game package (found in the BAR install, or `BAR_DATA`). They also write the full-resolution set: `texture.dds.gz`, `detail.dds.gz` and `specular.dds.gz` are the game's own compressed textures (DXT1/DXT5, gzipped), and `splat_full.png` and `dnts*_full.png` the splat textures at their own size. Add `topdown.jpg`, `card.jpg` (640), `passability.png` and `signature.jpg` from the map's build previews. Add the map to `maps.json` and run `node tools/build-pages.js`.
- **A new version of a map**: move the current files of `maps/<id>` (all but `index.html`) into a folder of their own, such as `maps/<id>/v1/`, and export the new build into `maps/<id>` as above. In `maps.json`, list the old one first under the map's `versions` (`version`, `dir`, `date`, `download`, `downloadSize`), set the map's `version`, `download` and `downloadSize` to the new one's (leave `download` out until the release exists: the page then offers the newest download there is), and say what changed in `changes`. The map page shows a button per version (`?version=<name>`); switching keeps the camera where it is.
- **Testing locally**: run `node tools/serve.js`, then open http://localhost:8642/.
- **Publishing**: in a checkout of this repository, run `node tools/stage.js <checkout>` from the site's folder, then commit and push; GitHub Pages serves `main`. The stage step leaves out the game's model files the site may not share (see below).

The 3D viewer (`viewer.js`) uses [three.js](https://threejs.org/) 0.160 from unpkg. It shades the ground, the water and the sky with the engine's own formulas (Recoil's map and bump water shaders: detail and splat normals, specular, the sun, fog, the water's reflection and colour), so a map looks in the browser the way it looks in the game. Trees, rocks, crystals and geo cracks are the game's own models and textures, placed on the ground and lit the way the game's model shader does it (`viewer-models.js`, from each map's `features.json`); hiding them takes their shadows with them. Only the sets whose licence lets anyone share them are published (`models/licenses.json`, `models/LICENSES.md`): the 0 A.D. fir trees (CC BY-SA 3.0, credited on each map page). Beyond All Reason's rocks, crystals and geo vent crack may only be used inside the game, so the published site draws simple stand-ins for them; a local copy of the site shows them as the game does. Grass, dust and caustics are left out. To line it up with a screenshot from the game, `mapViewer.setCamera(x, y, z, dirX, dirY, dirZ, fov)` in the browser console takes the game's camera position and direction.

- **Textures**: on a computer the viewer loads the full-resolution set, the same texels the game draws (a map of 10x10 downloads about 48 MB, 12x12 about 58 MB, with progress in the corner), and the heightmap at the game's own spacing. Phones, and browsers without S3TC textures or `DecompressionStream`, get the JPEGs and every second height. `?tex=jpg` or `?tex=full` in the address picks one.
- **The map as the game shows it**: the viewer's own marks (metal spots, geo vents, start positions) start hidden. Hovering a metal spot still shows its value, read from the ground under the cursor; the "Metal & geo" box shows the marks.
- **Full screen**: the button in the viewer's corner or the F key (Esc leaves). Where the browser has no full screen for a page element, or does not answer the request, the viewer covers the window instead.
