---
'@anyrange/exhuman': minor
---

A head can take its shape from a 3D scan. `exh face.likeness head.glb` (or `.obj`) finds the face on the mesh, whatever its size, side or up axis, lays it over the character and pulls the skin onto it. The answer lists how far each region is from the mesh in mm, before and after, and a head that would not get closer stays as it was. Strength, `none`, undo and `face: {photo: 'head.glb'}` in scripts work as with a portrait.
