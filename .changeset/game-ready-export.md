---
'@anyrange/exhuman': minor
---

`export game` files are ready to use in a game: clothes bend exactly like the skin under them, skin that clothes hide is left out (`--full-body` keeps it), and the soles stand at height 0. Files are less than half the size: textures without alpha are JPEGs (`--textures png` for lossless ones), equal textures are shared, blendshapes are only on the meshes they move, and laced shoes have fewer triangles and materials. Hair is a cut-out core with soft blended edges, which no longer shows the back of the head through the front (`--hair mask` or `blend` for the alternatives).
