import {call} from '~/components/inspector/calls'
import {useCatalog, type Catalog} from '~/components/inspector/catalog'
import {CatalogNotice} from '~/components/inspector/CatalogNotice'
import {ControlGroup} from '~/components/inspector/ControlGroup'
import {OptionGrid} from '~/components/inspector/OptionGrid'
import {useAction} from '~/components/inspector/useAction'
import {flatOf, wornLook, type Garment, type Look, type Wardrobe} from './clothing'
import {GarmentFlat, Pictured} from './GarmentPicture'

const PICTURED = 4

function LookPicture({look, garments}: {readonly look: Look; readonly garments: ReadonlyArray<Garment>}) {
  const pieces = look.garments
    .flatMap(id => garments.find(garment => garment.id === id) ?? [])
    .toReversed()
    .slice(0, PICTURED)
  // Until the outfit's own picture is there (or when it has none), its last pieces stand for it.
  return (
    <Pictured src={look.picture}>
      <span className="absolute inset-1.5 grid grid-cols-2 grid-rows-2 gap-1">
        {pieces.map(garment => (
          <span key={garment.id} className="flex min-h-0 min-w-0 items-center justify-center overflow-hidden">
            <GarmentFlat flat={flatOf(garment)} />
          </span>
        ))}
      </span>
    </Pictured>
  )
}

export function OutfitLibrary({
  wardrobe,
  garments,
}: {
  readonly wardrobe: Wardrobe
  readonly garments: Catalog<Garment>
}) {
  const looks = useCatalog('looks')
  const action = useAction('clothing:look')
  const names = new Map(garments.rows.map(garment => [garment.id, garment.name]))
  return (
    <ControlGroup title="Outfits" meta="replace everything worn">
      <CatalogNotice catalog={looks} what="outfits" />
      <OptionGrid
        label="Outfits"
        columns={3}
        picture="outfit"
        options={looks.rows.map(look => ({
          id: look.id,
          label: look.name,
          detail: `${look.garments.length} pieces`,
          title: look.garments.map(id => names.get(id) ?? id).join(', '),
          picture: <LookPicture look={look} garments={garments.rows} />,
        }))}
        value={wornLook(wardrobe.items, looks.rows)?.id}
        pending={action.pending}
        problem={action.problem}
        onSelect={look => {
          if (action.pending === undefined) void action.run(call('clothing.look', {look}), look)
        }}
      />
    </ControlGroup>
  )
}
