import {useAtomValue} from '@effect/atom-react'
import {useMemo, useState} from 'react'
import {flushSync} from 'react-dom'
import {SectionControls, SectionFrame} from '~/components/inspector/SectionFrame'
import {useSectionRead} from '~/components/inspector/scope'
import {useTouched} from '~/components/inspector/touched'
import {outsideBySectionAtom} from '~/state/events'
import {BrowsPanel} from './BrowsPanel'
import {ColorPanel} from './ColorPanel'
import {FacialHairPanel} from './FacialHairPanel'
import {GroomPanel} from './GroomPanel'
import {changeLabels, hairValues, styleName, ZONES, type HairParams, type Zone} from './hair'
import {LashesPanel} from './LashesPanel'
import {StyleLibrary} from './StyleLibrary'

function HairContent({params, session}: {readonly params: HairParams; readonly session: string}) {
  const outside = useAtomValue(outsideBySectionAtom(session)).hair
  const touched = useTouched(
    useMemo(() => hairValues(params), [params]),
    outside,
  )
  const [zone, setZone] = useState<Zone>('all')
  const shared = {params, touched}
  return (
    <SectionControls
      outside={outside}
      touched={touched}
      names={changeLabels(touched.latest)}
      onReveal={(reveal, key) => {
        const [area, part] = key.split('.')
        const next = ZONES.find(entry => entry.id === part)?.id
        if (area === 'groom' && next !== undefined) flushSync(() => setZone(next))
        reveal()
      }}
    >
      <StyleLibrary params={params} touched={touched.at('style')} />
      {params.color !== null ? <ColorPanel {...shared} color={params.color} /> : null}
      {params.groom.length > 0 ? <GroomPanel {...shared} zone={zone} onZone={setZone} /> : null}
      <BrowsPanel {...shared} />
      <FacialHairPanel {...shared} />
      <LashesPanel {...shared} />
    </SectionControls>
  )
}

export function HairSection({session}: {readonly session: string}) {
  const read = useSectionRead('hair.params', {}, session)
  return (
    <SectionFrame
      sectionId="hair"
      session={session}
      read={read}
      meta={read.output === undefined ? undefined : styleName(read.output)}
    >
      {read.output !== undefined ? <HairContent params={read.output} session={session} /> : null}
    </SectionFrame>
  )
}
