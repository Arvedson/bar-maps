# Arvedson · BAR maps

Maps for [Beyond All Reason](https://www.beyondallreason.info/) by Arvedson, with a 3D preview of each one in the browser:
**https://arvedson.github.io/bar-maps/**

| Map | Size | Status | Download |
|---|---|---|---|
| Hades Caldera | 18x18, 4v4–6v6 | In progress | [hades_caldera.sdz](https://github.com/Arvedson/bar-maps/releases/download/hades-caldera-1.2/hades_caldera.sdz) |
| Ember Fork | 10x10, 1v1 | In review | [ember_fork.sdz](https://github.com/Arvedson/bar-maps/releases/download/v1/ember_fork.sdz) |
| Basalt Isle | 12x12, 1v1 | In review | [basalt_isle.sdz](https://github.com/Arvedson/bar-maps/releases/download/v1/basalt_isle.sdz) |

To play one, put the `.sdz` in BAR's `data/maps` folder.

## Updating the site

- **Status changes** (a map gets accepted): edit `status` in `maps.json` (`accepted`, `review` or `wip`), then run `node tools/build-pages.js`.
- **A new map or a new build**: run `node tools/export.js path/to/map.sdz maps/<id>`. It writes the heightmap, the texture as PNG, the metal spots and the features. Convert `texture.png` into `texture.jpg` (4096) and `texture_2k.jpg` (2048). Add `topdown.jpg`, `card.jpg` (640), `passability.png` and `signature.jpg`. Add the map to `maps.json` and run `node tools/build-pages.js`.
- **Testing locally**: run `node tools/serve.js`, then open http://localhost:8642/.

The 3D viewer (`viewer.js`) uses [three.js](https://threejs.org/) 0.160 from unpkg.
