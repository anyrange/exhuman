import type {KnownCommandName} from '@exhuman/contracts'
import {Brush, Eye, Footprints, Lamp, PersonStanding, ScanFace, Shirt, type LucideIcon} from 'lucide-react'
import type {SectionId} from '~/state/eventLog'

export interface SectionDef {
  readonly id: SectionId
  readonly label: string
  readonly icon: LucideIcon
  readonly params?: KnownCommandName
  readonly commands: ReadonlyArray<KnownCommandName>
}

export const SECTIONS: ReadonlyArray<SectionDef> = [
  {
    id: 'body',
    label: 'Body',
    icon: PersonStanding,
    params: 'body.params',
    commands: ['body.set', 'body.pin', 'body.unpin-all', 'body.detail', 'body.measure'],
  },
  {
    id: 'face',
    label: 'Face',
    icon: ScanFace,
    params: 'face.params',
    commands: ['face.set', 'face.expression'],
  },
  {
    id: 'look',
    label: 'Skin & eyes',
    icon: Eye,
    params: 'look.params',
    commands: ['skin.set', 'eyes.set', 'eyes.preset', 'makeup.set'],
  },
  {
    id: 'hair',
    label: 'Hair',
    icon: Brush,
    params: 'hair.params',
    commands: ['hair.set', 'hair.color', 'hair.groom', 'brows.set', 'beard.set', 'stubble.set', 'lashes.set'],
  },
  {
    id: 'clothing',
    label: 'Clothing',
    icon: Shirt,
    params: 'clothing.list',
    commands: [
      'clothing.add',
      'clothing.look',
      'clothing.dye',
      'clothing.visible',
      'clothing.fit',
      'clothing.settle',
      'clothing.remove',
    ],
  },
  {
    id: 'pose',
    label: 'Pose',
    icon: Footprints,
    params: 'pose.params',
    commands: ['pose.set', 'pose.joint', 'pose.clear', 'hands.set', 'feet.set', 'animation.play', 'animation.stop'],
  },
  {
    id: 'scene',
    label: 'Scene',
    icon: Lamp,
    params: 'scene.params',
    commands: ['scene.light', 'scene.backdrop', 'scene.style'],
  },
]

export const sectionById = (id: string) => SECTIONS.find(section => section.id === id)
