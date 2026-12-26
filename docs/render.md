# Render and check

## Find faults without looking

`exh qa` measures the posed character and lists what is wrong, worst first:

```sh
exh -s hero qa
```

```json
{
  "ok": false,
  "findings": [
    {
      "code": "garment-through-garment",
      "severity": "error",
      "message": "Denim cutoffs comes through Washed hoodie",
      "where": "waist",
      "got": "37.5 cm2, 7.4 mm deep",
      "fix": "exh clothing.fit hoodie ease=47"
    }
  ]
}
```

`ok` is true when nothing is an error or a warning. `fix` is a call to try, not a promise: run it, then run
`qa` again. Add your `--session` to it. `--min-severity warning` leaves out the notes, and `--only
skin-through-garment,hand-in-body` runs only those checks. On a dressed character it takes about half a second.

| Code | Reported when |
| --- | --- |
| `skin-through-garment` | Skin shows through the clothes over it, a neckline or collar included: from 0.3 cm² |
| `garment-through-garment` | An inner garment comes at least 2 mm through the outer one, on 1.5 cm² or more |
| `garment-floating` | A garment stands more than 20 mm off the body where it should rest on it |
| `feet-below-floor`, `feet-above-floor` | The lowest sole is more than 4 mm off the floor |
| `hand-in-body` | A hand or forearm is at least 3 mm inside the body |
| `hand-in-garment` | A hand is inside clothes that are not its own sleeve |
| `hair-in-head` | More than 6 % of the strands run through the skin |
| `eyelid-in-eye`, `lashes-in-eye` | An eyeball comes through its lid, or lashes go into it |
| `lips-cross` | The lips go at least 1.5 mm through each other |
| `target-missed` | The body solver could not reach a measurement you asked for |
| `same-slot` | Two visible garments for the same place |
| `garment-hidden` | A garment is in the outfit but hidden, and nothing is worn in its place |
| `out-of-frame` | The default front view cuts something off |
| `bare-top`, `bare-bottom` | Note: nothing is worn there |
| `unusual-proportions` | Note: outside the usual range of people |
| `export-pose`, `export-heavy` | Note: what `export glb` binds, and when `export game` needs detail levels |

Only what can be seen from outside counts: skin and cloth that cross in an armpit are left out. `qa` does not
judge taste, likeness, colors or folds. Look at a render for those.

## Toon style

```sh
exh -s hero scene.style toon
exh -s hero scene.light daylight lightAngle=-35
exh -s hero render face-three-quarter
```

Every colour gets one light and one shadow tone, shapes get ink lines, and strands become closed locks with a band
of light. `--lines 0..100` sets the thickness of the lines, `--shadow 0..100` the depth of the shadow tone. Light
from the side gives the shadow a clear shape. The character is the same underneath: `scene.style realistic` brings
the old picture back, and exports are not affected. For a file in this style, see
[without textures](game-engines.md#without-textures). Compare with a photo, or match one, in the realistic style.

In the web UI it is under **Scene**, **Style**.

## Rulers

`--rulers` draws a scale in cm over `render` and `render.sheet`: heights along the side with a tick every 10 cm,
widths along the bottom, and the heights of chin, shoulders, chest, waist, hip and knee.

```sh
exh -s hero render.sheet --views front,left,back --rulers
exh -s hero render front --rulers
```

Heights count from the soles of the bare feet. The scale holds in the plane through the middle of the body; a hand
held toward the camera looks larger. Views from above or below have no single scale, so `render top --rulers`
is refused and a sheet leaves that tile without one. Exports never carry rulers.

## What an edit changed

`render.diff` draws two states with one camera: before, after, and the change marked.

```sh
exh -s hero snapshot.create before
exh -s hero hair.set bob
exh -s hero render.diff before          # the snapshot against now
exh -s hero render.diff 12 15 --view face   # two revisions of `exh history`
```

It answers with `changedPercent`, the share of each body area that changed (`areas`), and the values that differ
(`diff`). Clothes count for the part of the body they cover. The session keeps its state and its history, also when a
render fails.
