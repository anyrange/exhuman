# Game engines

`exh export game` writes a GLB that Godot, Unreal Engine, Unity and Three.js import as one skinned
character: metres, Y-up, facing +Z, standing in an A-pose.

```sh
exh --session hero export game --bones godot --lod 1,0.5,0.25 --resolution 1024 --out hero.glb
```

This writes `hero_LOD0.glb`, `hero_LOD1.glb` and `hero_LOD2.glb`. The files hold the fitted outfit
with its fabric weave, the baked hair, and one skeleton that every mesh is skinned to. The soles stand
at height 0, and skin that clothes hide is left out, so that it cannot show through them. `export glb`
keeps the current pose and the full facial rig instead.

## Options

| Option | Values | Default |
| --- | --- | --- |
| `--bones` | `mixamo` (`mixamorigHips`), `mixamo-colon` (`mixamorig:Hips`), `godot` (Humanoid), `ue5` (Mannequin) | `mixamo` |
| `--twist-bones` | Keep 8 twist bones in the arms and legs: 60 bones instead of 52 | off |
| `--lod` | Up to 6 levels, most detailed first. Either shares of the triangles (`1,0.5,0.25`) or budgets (`1,100000,40000`, where `1` is full detail) | `1` |
| `--expressions` | `false` leaves out the 51 ARKit blendshapes of the face | on |
| `--full-body` | Keep the skin under the clothes, for example to change clothes in the game | off |
| `--hair` | `layered`: a cut-out core with soft blended edges over it. `mask`: only cut out, the cheapest. `blend`: one blended mesh. `shell`: one closed opaque surface, for a stylised look. `none`: no hair | `layered` |
| `--face-hair` | Brows and lashes. `cards`: single hairs, blended. `solid`: one closed shape per brow and lid. `none`: left out | `cards` |
| `--textures` | `jpeg` for every texture without alpha, or `png` for lossless ones (about five times larger). `none`: no images at all, see [below](#without-textures) | `jpeg` |
| `--resolution` | Highest texture height. The skin atlas is twice as wide: head and body lie side by side | `2048` |

The levels share one error budget for the whole character, so seams and laces shrink first and the
face stays closest to the original. At full detail, garments over 30,000 triangles (laced shoes) lose
what moves the surface by less than 0.25 mm. Around 60,000 it still holds up at conversation distance. Chains and glasses are the first
parts to break.

## Without textures

```sh
exh --session hero export game --textures none --lod 1,40000 --out hero.glb
```

The file has no images. Skin, eyes and teeth keep their colours in `COLOR_0`, one per vertex, and every part of a
garment is a material with one colour. Hair becomes a `shell` and brows and lashes become `solid`, because cards
get their outline from a picture. Everything is opaque except glass, which makes it a good start for a toon
shader or an outline pass. Fine paint such as freckles is lost, and so is more of the face at low levels.

## Result

The written files are read back and checked. `game` in the result has:

- `lods`: path, size, triangles, vertices, bones, meshes, materials, textures and `deviation` (how
  far the surface may be from the full mesh, in metres) of each file
- `materials`: name, alpha mode and texture sizes, and `expressions`: the blendshape names
- `lift`: how far the character was raised to stand on its soles, and `hiddenSkin`: the triangles of skin
  left out under clothes
- `valid`, and `problems` with a `level`, `severity`, `code` and `message`

An `error` means that an engine would import the file wrongly: skin weights that do not add up to 1,
a missing or misnamed bone, a bone away from its bind pose, a missing texture, unreadable vertices,
a wrong size or a wrong up axis. A `warning` is worth a look: `lod_target` (more triangles than you
asked for) or `lod_coarse` (use this level at a distance).

## Materials

The files carry standard glTF materials. Some of the look needs a shader in your engine:

| Material | What to do |
| --- | --- |
| `Fitted body` | Opaque. Use a subsurface profile. Ignore the alpha of the base colour |
| `Left eye`, `Right eye` | Opaque. The alpha of the base colour is iris height, not opacity. Add a smooth clear coat |
| `Baked hair cards` | Cut out, both sides, multiplied by `COLOR_0`. Alpha to coverage or dithering softens the edges. The anisotropy map gives the strand direction |
| `Hair fringe` | The same cards, blended. Draw it after the core and without writing depth |
| `Individual brow hairs`, `Articulated lashes` | Blended, both sides, multiplied by `COLOR_0` |
| `Hair shell`, `Solid brows`, `Solid lashes` | Opaque, one colour each. The shell is rigid: it follows the head bone |
| Clothes | Parts that differ only in colour share a material: their colour is in `COLOR_0`. In Unreal, check that the material reads the vertex colour. Some weave textures repeat through `KHR_texture_transform`: if your importer ignores it, set the tiling by hand |

Blendshapes are only on the meshes that they move. The skin is two meshes with one material: `Fitted body
face` has them, `Fitted body` has none. Set a blendshape by name on every mesh that has it.

One blended hair mesh cannot sort its own strands, so locks at the back show through the front. The
core of `layered` hair writes depth and hides them. `mask` hair looks harder and thinner at the hairline;
use it for crowds and phones.

## Engine notes

- **Godot**: import with `--bones godot`, then assign a `BoneMap` with `SkeletonProfileHumanoid`:
  the names match. Godot makes LODs of its own; for these files, set the visibility range of each.
- **Unreal Engine**: `--bones ue5 --twist-bones`. The names match the Mannequin, but the rest pose is
  this character's own A-pose, so make an IK Retargeter instead of sharing the Mannequin's skeleton.
  Import LOD0 as a skeletal mesh, then add the other files as its LODs.
- **Unity**: use a glTF importer such as glTFast. For a Humanoid avatar, map the bones by hand.
- **Three.js**: keep the default `mixamo` names. Three.js drops the colon of `mixamo-colon` names.

For the cleanest skin in Unreal, use the textures of `exh export maps`: import the base colour as
sRGB and everything else as linear (`materials.json` in the ZIP lists each map), flip the green
channel of the normal map (it follows the OpenGL convention), and connect the occlusion map to
ambient occlusion.

## Limits

- Skin stays for 25 mm inside every opening, under sheer clothes, and where one can
  look under loose ones, such as skirts. It sits 4 mm or more below
  tight cloth, but a speck can still show beside a narrow strap when the hip bends by 90°.
- Exported [clips](animation.md) (`--clips Idle,walk`) are in the first level only. Other animations have to
  be retargeted to the exported A-pose.
- Cloth is skinned, not simulated, and the live skin and strand lighting stays in the editor.
- The files are made from Epic Games' content: see the [terms](export.md#terms).
