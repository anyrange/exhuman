---
'@anyrange/exhuman': minor
---

A face can look like the person, not only like the sliders. `match` now sculpts the face after the portrait once the sliders have done what they can: lids, nose, lips, brows and jaw go to where the pictures have them, seen from the front and, with a turnaround sheet, from three quarters. The irises get the person's size. `exh face.likeness face.png` does it alone, `--strength 70` weakens it, `none` removes it, and character scripts say `face: {photo: 'face.png'}`. The answer lists how far each feature is off in mm, and a face that would not get closer stays as it was. The skin from a portrait also no longer shows a thin line where the hair began.
