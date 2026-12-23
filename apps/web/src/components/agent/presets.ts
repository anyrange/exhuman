export type PresetId = 'recreate' | 'outfit' | 'hair' | 'older' | 'natural' | 'portrait'

export interface Preset {
  readonly id: PresetId
  readonly name: string
  readonly about: string
  /** What the message begins as. The person can change it. */
  readonly text: string
  /** It works from photos, so it waits for one. What to add is said here. */
  readonly photos?: string
}

/** Ready-made ways to begin a chat. `recreate` starts the agents that make a person part by part. */
export const PRESETS: ReadonlyArray<Preset> = [
  {
    id: 'recreate',
    name: 'Recreate a person from photos',
    about: 'Agents make them part by part and compare each part with your photos.',
    text: '',
    photos: 'A portrait and one of the whole person work best. Up to 8, from any side.',
  },
  {
    id: 'outfit',
    name: 'Copy an outfit from a photo',
    about: 'The closest clothes, shoes and colours.',
    text: 'Dress the character like the person in the photo: the same garments, colours and fit, as close as you can.',
    photos: 'One that shows the whole outfit works best.',
  },
  {
    id: 'hair',
    name: 'Copy a hairstyle from a photo',
    about: 'Cut, parting, texture and colour.',
    text: 'Give the character the hair of the person in the photo: length, cut, parting, texture and colour.',
    photos: 'One from the front, and one from the side if you have it.',
  },
  {
    id: 'older',
    name: 'Make them older',
    about: 'Ten years, in the face, skin and hair.',
    text: 'Make the character look ten years older, in the face, the skin and the hair. Keep them recognisable.',
  },
  {
    id: 'natural',
    name: 'Make the face more natural',
    about: 'Looks from every side and mends what seems off.',
    text: 'Look at the face from the front and both sides, mend what seems unnatural, and tell me what you changed.',
  },
  {
    id: 'portrait',
    name: 'Set up a portrait',
    about: 'Pose, expression, light and framing.',
    text: 'Set up a portrait: a relaxed pose, a slight smile, soft light and a close framing. Show me the result.',
  },
]

/** The message once a preset is chosen. What someone wrote themselves is never thrown away. */
export const withPreset = (written: string, preset: Preset) => {
  const own = PRESETS.some(({text}) => text === written) ? '' : written.trim()
  return own === '' ? preset.text : preset.text === '' ? own : `${own}\n\n${preset.text}`
}

export const presetOf = (id: PresetId | undefined) => PRESETS.find(preset => preset.id === id)
