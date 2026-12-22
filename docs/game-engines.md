# Game engines

`exh export game` writes a GLB that Godot, Unreal Engine, Unity and Three.js import as one skinned
character: metres, Y-up, facing +Z, standing in an A-pose.

```sh
exh --session hero export game --bones godot --lod 1,0.5,0.25 --resolution 1024 --out hero.glb
```

This writes `hero_LOD0.glb`, `hero_LOD1.glb` and `hero_LOD2.glb`. The files hold the fitted outfit
with its fabric weave, the baked hair, and one skeleton that every mesh is skinned to. `export glb`
keeps the current pose and the full facial rig instead.

## Options

| Option | Values | Default |
| --- | --- | --- |
| `--bones` | `mixamo` (`mixamorigHips`), `mixamo-colon` (`mixamorig:Hips`), `godot` (Humanoid), `ue5` (Mannequin) | `mixamo` |
| `--twist-bones` | Keep 8 twist bones in the arms and legs: 60 bones instead of 52 | off |
| `--lod` | Up to 6 levels, most detailed first. Either shares of the triangles (`1,0.5,0.25`) or budgets (`1,100000,40000`, where `1` is full detail) | `1` |
| `--expressions` | `false` leaves out the 51 ARKit blendshapes of the face | on |
| `--resolution` | Highest texture height. The skin atlas is twice as wide: head and body lie side by side | `2048` |

The levels share one error budget for the whole character, so seams and laces shrink first and the
face stays closest to the original. A dressed character has 500,000 to 700,000 triangles at full
detail. Around 60,000 it still holds up at conversation distance. Chains and glasses are the first
parts to break.

## Result

The written files are read back and checked. `game` in the result has:

- `lods`: path, size, triangles, vertices, bones, meshes, materials, textures and `deviation` (how
  far the surface may be from the full mesh, in metres) of each file
- `materials`: name, alpha mode and texture sizes, and `expressions`: the blendshape names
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
| `Baked hair cards` | Blended, both sides, multiplied by `COLOR_0`. For masked hair, start at a cutoff of 0.24 and use dithering or alpha to coverage. The anisotropy map gives the strand direction |
| `Individual brow hairs`, `Articulated lashes` | Blended, both sides, multiplied by `COLOR_0` |
| Fabrics | The weave textures repeat through `KHR_texture_transform`. If your importer ignores it, set the tiling by hand |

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

- Covered skin sits 2 mm or more below tight clothes, so that it does not show through when a joint
  bends. On coarse levels a speck can still show at a sharply bent knee or elbow.
- Animations are not included. Retarget them to the exported A-pose.
- Cloth is skinned, not simulated, and the live skin and strand lighting stays in the editor.
- The files are made from Epic Games' content: see the [terms](export.md#terms).
