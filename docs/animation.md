# Animation

A character comes with four clips: `Idle` (recorded, 45 s), `wave`, `lookAround` and `walk`. Make your
own from poses or [import one](#bring-in-a-clip); they are saved in the project.

```sh
exh --session hero render.frames walk left --count 8        # a contact sheet of moments
exh --session hero animation.play wave --time 0.8           # hold one moment, for any render
exh --session hero export game --clips Idle,walk --out hero.glb
exh --session hero export animation --clip wave --out wave.glb
```

## Make a clip

```sh
exh --session hero animation.make bow --keys '[
  {"time": 0, "pose": "relaxed"},
  {"time": 0.8, "joints": {"spine_02": [0,0,-25], "spine_04": [0,0,-15], "head": [0,0,-12]}, "move": [0,0,-6]},
  {"time": 1.3},
  {"time": 2.2, "pose": "relaxed", "expression": "softSmile"}
]'
exh --session hero render.frames bow left
```

- A key lists only what changes; the rest stays as the key before it left it. A key with only a time holds.
- `pose` starts the body afresh. `joints` are degrees on top of it, with the axes of `pose.joint`. `hands`,
  `expression` and `gaze` take what `hands.set` and `face.expression` take.
- Feet stay where they stand while the hips `move` (cm) and the joints turn. `lift` names the foot that
  is in the air; where it comes down, the body follows. `heel` rolls a standing foot onto its toes or heel.
- `--loop true` flows from the last key back into the first. A looped walk stays on the spot, and `speed`
  in the answer says how fast to move the character.
- Breathing, blinks and small eye movements are added; `--life false` leaves them out.

## Bring in a clip

```sh
exh --session hero animation.import dance.fbx --name dance
exh --session hero animation.import pack.glb --take Run --loop true --in-place true
exh --session hero render.frames dance front
exh --session hero pose.from-clip dance --time 1.2
```

`.fbx` and `.glb` files up to 100 MB, with the bone names of Mixamo, MetaHuman and Unreal, or SOMA. The motion is
fitted to the body. Feet are planted if the file has toes and a standing rest pose (from Mixamo: FBX with
skin); `feet` in the answer says so. `--from` and `--to` cut a part out, `--take` picks one of several
motions. The clip is saved in the project and works wherever a clip does; the face stays as it
is. Check that the licence of the motion allows what you do with it.

## In the files

`export animation` writes all 1,185 joints, so the face moves as it does in a render. `export game` writes
the 52 humanoid bones and blendshape weights at a fraction of the size. Both stand on y = 0 and carry the
outfit and the hair. Clothes are skinned: they follow the body but do not swing.
