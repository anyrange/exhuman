---
'@anyrange/exhuman': minor
---

`match` fits the character to reference pictures by itself: `exh match turnaround.png face.png` finds the figures in the sheet, then changes body measurements, arms and legs, face and colors until they agree. It answers with a score for each view, face feature and color, what the pictures hide, what is still off with the command that helps, and a comparison picture. It is one undo step and never leaves the character worse than before. `render.compare` now also finds the outline on simple backgrounds that are not one plain color, and says why when it cannot.
