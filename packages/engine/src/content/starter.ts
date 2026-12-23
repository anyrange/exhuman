// Versioned first-party recipes. These stable IDs are part of saved projects.
// The character meshes, solver tables and optional fabric maps are separate.
import {builtInFeet} from './foot-presets.ts'
import {builtInHands} from './hand-presets.ts'
import {nightPresets} from './night.ts'
import petiteRaw from '../survey/petite.raw.json' with {type: 'json'}

export const petite = {
  id: 'asian',
  name: 'Petite',
  fit: 'petite',
  outfit: ['sandShorts', 'sandTop'],
  sourceRaw: petiteRaw,
  whiteness: 0.7,
  skinBodyDefinition: 10,
  detail: {
    length: -57,
    abdomen: -22,
    survey: {
      neckLift: 0.6,
      shoulderLevel: 3,
      throatTop: 0.6,
      throatBase: 6.6,
      neckChest: 10.2,
      collarChest: 9.4,
      napeTop: -2.6,
      napeMid: 10.3,
      napeBase: 10.2,
      neckBack: 6.1,
      napeSlope: 12.5,
      trapezius: 11.6,
      shoulderBlade: 3.4,
    },
  },
}

export const starter = {
  id: 'exhuman-starter',
  revision: 3,
  title: 'Starter',
  publisher: 'Humanoit',
  dependencies: ['character'],
  bodies: [petite],
  hands: builtInHands,
  feet: builtInFeet,
  faces: [{id: 'neutral', label: 'Neutral'}],
  garments: [
    {id: 'sandTop', type: 'sandTop', name: 'Sand crop top'},
    {id: 'sandShorts', type: 'sandShorts', name: 'Sand track shorts'},
    {id: 'sweater', type: 'sweater', name: 'Foldover sweater'},
    {id: 'pleats', type: 'skirt', name: 'Knife-pleated skirt'},
    {id: 'tights', type: 'stocking', name: 'Sheer tights'},
    {id: 'opaqueTights', type: 'stocking', name: 'Opaque tights'},
    {id: 'garter', type: 'ribbon', name: 'Satin garter'},
    ...nightPresets,
    // exhuman: the tour tee's cut, full length and without the print (atelier.ts, tourTee-print.ts).
    // Not an After Hours card, so it needs no product shot.
    {id: 'plainTee', type: 'tourTee', name: 'Plain tee', slot: 'top'},
    // Several can be worn at once, so it has no slot (clothing/hair-clip.ts).
    {id: 'buttonClip', type: 'buttonClip', name: 'Button hair clip'},
  ],
}
