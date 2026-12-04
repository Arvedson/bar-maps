#!/bin/sh
# Turns the PNGs export.js wrote into the JPEGs the viewer loads (needs ffmpeg; FFMPEG=path to pick
# one). The normals and the splat detail textures keep full colour resolution (4:4:4): they are data.
#   sh tools/jpegs.sh maps/<id>
set -e
D="$1"; FF="${FFMPEG:-ffmpeg}"
jpg() { "$FF" -loglevel error -y -i "$1" $3 "$2"; }
jpg "$D/texture.png" "$D/texture.jpg" "-q:v 3"
jpg "$D/texture.png" "$D/texture_2k.jpg" "-vf scale=2048:-2:flags=area -q:v 3"
jpg "$D/normal.png" "$D/normal.jpg" "-pix_fmt yuvj444p -q:v 3"
jpg "$D/normal.png" "$D/normal_2k.jpg" "-vf scale=2048:-2:flags=area -pix_fmt yuvj444p -q:v 3"
jpg "$D/heightnormal.png" "$D/heightnormal.jpg" "-pix_fmt yuvj444p -q:v 2"
[ -f "$D/specular.png" ] && jpg "$D/specular.png" "$D/specular.jpg" "-q:v 4"
for k in 1 2 3 4; do [ -f "$D/dnts$k.png" ] && jpg "$D/dnts$k.png" "$D/dnts$k.jpg" "-pix_fmt yuvj444p -q:v 3"; done
for n in px nx py ny pz nz; do [ -f "$D/sky_$n.png" ] && jpg "$D/sky_$n.png" "$D/sky_$n.jpg" "-q:v 3"; done
rm -f "$D/texture.png" "$D/normal.png" "$D/heightnormal.png" "$D/specular.png" "$D"/dnts?.png "$D"/sky_??.png
ls -la "$D"
