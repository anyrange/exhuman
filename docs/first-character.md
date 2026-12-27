# Your first character

Six steps from a neutral body to an exported, rigged character. Every command below runs as
printed, in an empty folder. Each step also says where the same edit lives in the web UI
(`exh ui --session hero`), so you can follow along in a browser.

## 1. Body

Open a session and set measurements. Every value you set becomes a pinned target the solver keeps;
`--pin height` holds the height while the rest changes.

```sh
exh --session hero session.open --preset neutral
exh --session hero render front --width 720 --height 960 --out before.png
exh --session hero body.set masculine-feminine=1.2 waist=70 hip=100 --pin height
exh --session hero render front --width 720 --height 960 --out body.png
```

Web UI: **Body**. Masculine/Feminine is under Global, Waist and Hip under Lower Torso. The pin next
to a value pins it, and **Clear pins** releases them all.

## 2. Face and skin

Shape sliders run from −100 to 100. Tones, finishes and eye presets are listed in
[Built in](built-in.md).

```sh
exh --session hero face.set noseLength=-15 jawWidth=-25 cheekbone=30 eyeSize=10
exh --session hero skin.set --tone 6 --finish 'Soft matte'
exh --session hero eyes.preset 4
exh --session hero render face --width 720 --height 960 --out face.png
```

`exh --session hero character.vary 17` changes body and face together into someone else: the same number always
gives the same person. `--strength` says how far to go, `--keep height,waist` what must stay. The skin, hair and
clothes stay as they are, so change those too for a crowd.

Web UI: **Face** for the shape sliders, grouped by feature. **Skin** for the tone swatches, the
finish and the eye presets.

## 3. Hair

Epic's studio grooms or procedural cuts, with any colour; brows and lashes too.

```sh
exh --session hero hair.set Hair_M_BobStraight --color '#3b2417'
exh --session hero brows.set --color '#2a1a12' --density 80
exh --session hero render face-three-quarter --width 720 --height 960 --out hair.png
```

For a short men's cut, fade the nape and the sides and shade the scalp under them, then add stubble:

```sh
exh --session hero hair.set Hair_S_Casual --color '#1a1310'
exh --session hero hair.groom taper=75
exh --session hero stubble.set --amount 40 --scalp 70
```

A beard or a mustache is made of strands. Pick a style, then change its length (millimetres at the
chin), density, colour or single zones:

```sh
exh --session hero beard.set full --length 25 --density 90
exh --session hero beard.set --gray 20 cheeks=50
```

Web UI: **Hair**, with Style, Color, Brows and Lashes. Taper, stubble and beards are CLI and MCP only.

## 4. Clothing

A look replaces the whole outfit. `clothing.add` adds one garment, shoe or accessory on top and
can dye it.

```sh
exh --session hero clothing.look plum
exh --session hero clothing.add beanie --color '#6d2f3a'
exh --session hero render three-quarter --width 720 --height 960 --out outfit.png
```

`clothing.fit` changes the cut. The classic trousers are drafted from the body's own measurements, so
they fit any figure; ease and leg opening are in millimetres around one leg:

```sh
exh --session hero clothing.add trousers
exh --session hero clothing.fit trousers thighEase=145 kneeEase=140 hem=485 pleat=18
exh --session hero clothing.fit trousers --fabric denim
```

Button hair clips sit on whatever hair is worn, or on a bare scalp. Add as many as you like; each
takes the next free place:

```sh
exh --session hero clothing.add buttonClip --color '#f2b632'
exh --session hero clothing.fit buttonClip around=80 height=55 scale=130 --side right
```

Nail polish is one color, or five from the thumb to the little finger:

```sh
exh --session hero hands.set --polish '#b3123a'
exh --session hero feet.set --polish '#f28fb0,#ffd166,#7bdcb5,#8ecae6,#c8a2e8'
```

Web UI: **Clothing**. Outfits replace everything worn. The Library adds single pieces. Each row
under Wearing opens to dye, fit, hide or remove it.

## 5. Pose and light

```sh
exh --session hero pose.set stride
exh --session hero scene.light sand lightAngle=35
exh --session hero render three-quarter --width 720 --height 960 --out pose.png
```

Web UI: **Pose** (Body pose, Hands, Feet, Joints, Animation) and **Scene** (Mood, lights,
Backdrop).

## 6. Render and export

A contact sheet shows the whole character in one picture. The exports go where `--out` says.

```sh
exh --session hero render.sheet --out sheet.png
exh --session hero export glb --out hero.glb
exh --session hero export csv --out hero.csv
exh --session hero session.save hero.exhuman
```

Web UI: **Export** in the top bar picks a format and downloads the file. The Snapshots tab under
the viewport keeps named states.

`hero.glb` is a rigged GLB in the current pose (Y-up, metres, clothing and baked hair included).
`hero.csv` holds every body measurement. `hero.exhuman` is the editable project. Open it again as
a new session with:

```sh
exh --session copy session.open --path hero.exhuman
```

## Try a look and come back

Snapshots keep a state you can return to. This tries one look, saves it, tries another, then goes
back:

```sh
exh --session hero clothing.look heather
exh --session hero snapshot.create heather
exh --session hero clothing.look midnight
exh --session hero snapshot.restore heather
```

All formats: [Save and export](export.md). All commands: [CLI](cli.md).
