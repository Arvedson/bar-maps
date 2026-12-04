# The features' models and textures

`tools/features.js` (run by `tools/export.js`) copies into this folder, unchanged except for gzip,
the models and textures a map's features use: from the map's own archive when it ships them,
otherwise from Beyond All Reason's game package (the version is in each map's `features.json`,
field `game`). None of it was made for this site.

Who made each set and under what licence comes from Beyond All Reason's `REUSE.toml` and
`.github/file-license-assignments.json` (checked 2026-12-04). `licenses.json` holds the same table
for the tools: `tools/stage.js` publishes only the sets marked `publish`, and a file in no set is not
published.

| Files | What they are | Author | Licence | Published |
|---|---|---|---|---|
| `fir_tree_*.s3o`, `tex/tree_fir_tall_5_*` | the engine trees (`treetype0..15`) | Wildfire Games (0 A.D.) | [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/) | yes, credited on the map pages |
| `brdf.png` | the BRDF lookup table of BAR's model shader (`modelmaterials_gl4/brdf_0.png`) | Beyond All Reason | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) | yes |
| `rocks30/*`, `tex/rocks30_*` | the rocks30 rock set (`features/rocks30.lua`) | Beherith | none to share: the models are not in BAR's public repository, and BAR's `LICENSE.md` says purchased and stock material ships only inside the game | no |
| `pilha_crystal_*`, `tex/pilha_crystal_*` | the pilha crystals (`features/pilha_crystal.lua`) | Beyond All Reason | none recorded | no |
| `tex/editor_geovent_crack.dds.gz` | the geo vent's ground crack (`features/geovent.lua`) | PtaQ | BAR Project License (`LicenseRef-BAR-CLA-1.0`): use within Beyond All Reason only | no |

Where a set is not published, the published site draws the viewer's own simple stand-ins; a local
copy of the site shows the game's models. Before publishing a new set, check its record in BAR's
repository and add it to `licenses.json`.

The fir trees are shared under CC BY-SA 3.0 as they come, with credit to Wildfire Games (0 A.D.).

Author of this note and of the viewer code: Arvedson.
