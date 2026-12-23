---
'@anyrange/exhuman': minor
---

Hair can be fitted to a photo. `exh hair.match face.png` finds the hair in a portrait, looks at the character from where the picture was taken, and tries cuts and groom values until both outlines agree; then it takes the color from the picture. `--style` keeps to one cut. Rooted cuts got two new controls in `hair.groom`: `crown` lifts the hair at the top without widening the sides, and `hairline` moves the line over the forehead up or down. `part=100` no longer breaks a rooted cut. The agents that recreate a person use it, and leave the measured shape of the face alone afterwards.
