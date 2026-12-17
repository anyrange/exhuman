// Pose: body pose and strength, hands, feet, animation preview.
import {Play, Square} from 'lucide-react'
import {useState} from 'react'
import {act} from '../../lib/edit.ts'
import {Button} from '../../ui/Button.tsx'
import {Choices, SelectField, Toggle} from '../../ui/Fields.tsx'
import {Section} from '../../ui/Section.tsx'
import {Slider} from '../../ui/Slider.tsx'
import {Loading, PanelHeader, humanize} from './common.tsx'
import {useCatalog, useSessionState} from './data.ts'

type Side = 'both' | 'left' | 'right'

function Digits({session, area, presets}: {session: string; area: 'hands' | 'feet'; presets: string[]}) {
  const [side, setSide] = useState<Side>('both')
  const command = area === 'hands' ? 'hands.set' : 'feet.set'
  return (
    <Section title={area === 'hands' ? 'Hands' : 'Feet'} open={false}>
      <Choices
        label={`${area} side`}
        value={side}
        onChange={setSide}
        options={(['both', 'left', 'right'] as Side[]).map(s => ({value: s, label: humanize(s)}))}
      />
      <div className="chips">
        {presets.map(p => (
          <button key={p} type="button" className="chip" onClick={() => void act(session, command, {preset: p, side})}>
            {humanize(p)}
          </button>
        ))}
      </div>
    </Section>
  )
}

export function PosePanel({session}: {session: string}) {
  const {data: state, loading} = useSessionState(session)
  const poses = useCatalog<{id: string; name: string}>(session, 'poses')
  const hands = useCatalog<{id: string}>(session, 'handPresets').map(p => p.id)
  const feet = useCatalog<{id: string}>(session, 'footPresets').map(p => p.id)
  const clips = useCatalog<{id: string; seconds: number | null}>(session, 'clips')
  const [clip, setClip] = useState('Idle')
  const [time, setTime] = useState(0)
  if (loading || !state) return <Loading what="pose" />
  const posed = Object.keys(state.angles ?? {}).length + Object.keys(state.translations ?? {}).length
  return (
    <div className="panel">
      <PanelHeader title="Pose" />
      <Section title="Body pose">
        <Choices
          label="Pose"
          wrap
          value={state.pose ?? null}
          onChange={pose => void act(session, 'pose.set', {pose})}
          options={poses.map(p => ({value: p.id, label: p.name}))}
        />
        <Slider
          label="Strength"
          value={state.amount ?? 100}
          min={0}
          max={100}
          step={1}
          unit="%"
          onCommit={amount => void act(session, 'pose.set', {amount})}
        />
        <Toggle
          label="Corrective shapes"
          checked={state.correctives !== false}
          onChange={correctives => void act(session, 'pose.set', {correctives})}
        />
        {posed > 0 && (
          <div className="inline-form">
            <span className="muted">
              {posed} joint adjustment{posed === 1 ? '' : 's'} on top of the pose
            </span>
            <Button size="sm" variant="quiet" onClick={() => void act(session, 'pose.clear', {})}>
              Clear
            </Button>
          </div>
        )}
      </Section>
      <Digits session={session} area="hands" presets={hands} />
      <Digits session={session} area="feet" presets={feet} />
      <Section title="Animation preview" open={false}>
        <p className="panel-help">Shows a clip frame for renders. Not saved with the character.</p>
        <SelectField
          label="Clip"
          value={clip}
          options={clips.map(c => ({value: c.id, label: c.id}))}
          onChange={setClip}
        />
        <Slider
          label="Time"
          value={time}
          min={0}
          max={clips.find(c => c.id === clip)?.seconds ?? 10}
          step={0.05}
          unit="s"
          onCommit={t => {
            setTime(t)
            void act(session, 'animation.play', {clip, time: t})
          }}
        />
        <div className="inline-form">
          <Button
            size="sm"
            icon={<Play size={13} />}
            onClick={() => void act(session, 'animation.play', {clip, time, play: true})}
          >
            Play
          </Button>
          <Button size="sm" icon={<Square size={13} />} onClick={() => void act(session, 'animation.stop', {})}>
            Stop
          </Button>
        </div>
      </Section>
    </div>
  )
}
