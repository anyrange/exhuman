---
'@anyrange/exhuman': minor
---

A face can wear the person's own skin. `exh skin.photo face.png` reads freckles, moles, blush, folds and the shadow of a beard from a portrait and lays them on the face, without the light of the room, the hair, the brows or the eyes. `match` does it with the portrait you give it (`--only face,colors` leaves it out). It is saved in the project, can be undone, is in exported GLBs, and works in character scripts as `skin: {photo: 'face.png'}`. The skin colour still comes from `skin.set`.
