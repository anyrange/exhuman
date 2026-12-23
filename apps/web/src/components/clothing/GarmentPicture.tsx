import {useState, type ReactNode} from 'react'
import {cn} from '~/lib/utils'
import {flatOf, type Flat, type Garment} from './clothing'

interface Drawing {
  readonly outline: string
  readonly seams?: string
}

const DRAWINGS: Readonly<Record<Flat, Drawing>> = {
  tee: {
    outline: 'M17 8c1.5 2.5 12.5 2.5 14 0l5 2 6.5 8.5-5.5 4-3-3V40H14V19.5l-3 3-5.5-4L12 10Z',
    seams: 'M14 19.5 13.2 13M34 19.5l.8-6.5M14 37h20M16.5 9.5c2.5 3 12.5 3 15 0',
  },
  longSleeve: {
    outline: 'M17 8c1.5 2.5 12.5 2.5 14 0l5 2c3 4 5 14 6.5 25l-5 1.5L34 22v18H14V22l-3.5 14.5-5-1.5C7 24 9 14 12 10Z',
    seams: 'M14 22l-.8-8M34 22l.8-8M14 37h20M6 32.5l5 1.5M42 32.5 37 34M16.5 9.5c2.5 3 12.5 3 15 0',
  },
  coat: {
    outline: 'M17 6l7 3 7-3 5.5 3c3 4 4.5 14 5.5 24l-5 1-3-11v20H14V23l-3 11-5-1C7 23 8.5 13 11.5 9Z',
    seams: 'M24 9v34M17 6l4 9 3-3 3 3 4-9M17 29h4M27 29h4M26 19h.1M26 25h.1M26 36h.1',
  },
  dress: {
    outline: 'M17.5 5v6c1.5 2 1 5-.5 8L10 42h28l-7-23c-1.5-3-2-6-.5-8V5l-6.5 5Z',
    seams: 'M17 19h14M20 22l-3 20M28 22l3 20',
  },
  skirt: {
    outline: 'M15 11h18l7 27H8Z',
    seams: 'M14 15h20M19 15l-4.5 23M24 15v23M29 15l4.5 23',
  },
  shorts: {
    outline: 'M13 12h22l4 22H26l-2-11-2 11H9Z',
    seams: 'M12.5 16h23M24 16v7M16 16c0 3-1 4-3.5 5M32 16c0 3 1 4 3.5 5',
  },
  trousers: {
    outline: 'M15 5h18l3 38h-8.5L24 17l-3.5 26H12Z',
    seams: 'M14.7 9h18.6M24 9v8M18 9c0 3-1 4-3.7 5M30 9c0 3 1 4 3.7 5',
  },
  tights: {
    outline: 'M16 5h16c1 12 .5 22-1.5 31l3.5 6h-6.5l-2-5L24 16l-1.5 21-2 5H14l3.5-6C15.5 27 15 17 16 5Z',
    seams: 'M15.8 10h16.4',
  },
  shoe: {
    outline: 'M6 18c3 2.5 8 2 10-1l12 8c4 2 11 1.5 14 6v4H6Z',
    seams: 'M6 31h36M19 19l-2.5 3.5M22.5 21.5 20 25M26 24l-2.5 3.5',
  },
  boot: {
    outline: 'M13 5h14v17c3 4 12 4 14 10v7H13Z',
    seams: 'M13 35h28M22 5v15M18 10h4M18 14.5h4M18 19h4M22 20c-1 3-5 5-9 5',
  },
  cap: {
    outline: 'M9 30C8 16 14 8 24 8s16 8 15 22v6H9Z',
    seams: 'M9 29h30M15 29v7M21 29v7M27 29v7M33 29v7M18 27c0-7 1-13 3-18M30 27c0-7-1-13-3-18',
  },
  glasses: {
    outline: 'M5 20c0-3 3-4 8-4s9 1 9 4c0 6-3 11-9 11s-8-5-8-11ZM26 20c0-3 4-4 9-4s8 1 8 4c0 6-2 11-8 11s-9-5-9-11Z',
    seams: 'M22 20c1-1.5 3-1.5 4 0',
  },
  necklace: {
    outline: 'M24 34l4 4-4 5-4-5Z',
    seams: 'M9 6c0 14 6 24 15 28 9-4 15-14 15-28',
  },
  belt: {
    outline: 'M4 19h40v10H4ZM18 16h12v16H18Z',
    seams: 'M21 20h6v8h-6M35 24h.1M39 24h.1M8 21.5h7M8 26.5h7',
  },
  ring: {
    outline: 'M24 14a13 13 0 1 0 0 26 13 13 0 0 0 0-26Zm0 5a8 8 0 1 1 0 16 8 8 0 0 1 0-16Z',
    seams: 'M19 14.5 24 8l5 6.5',
  },
  band: {
    outline: 'M6 21c0-4 8-7 18-7s18 3 18 7v6c0 4-8 7-18 7S6 31 6 27Z',
    seams: 'M6 21c0 4 8 7 18 7s18-3 18-7',
  },
  button: {
    outline: 'M4 21h40v6H4ZM24 9a15 15 0 1 0 0 30 15 15 0 0 0 0-30Z',
    seams: 'M24 13a11 11 0 1 0 0 22 11 11 0 0 0 0-22M20 20l8 8M28 20l-8 8',
  },
}

export function GarmentFlat({flat, color}: {readonly flat: Flat; readonly color?: string | undefined}) {
  const {outline, seams} = DRAWINGS[flat]
  return (
    <svg viewBox="0 0 48 48" className="size-full" aria-hidden>
      <path
        d={outline}
        fillRule="evenodd"
        className={cn(
          'stroke-foreground/70',
          color === undefined && 'fill-[color-mix(in_oklab,var(--foreground)_12%,var(--background))]',
        )}
        style={color === undefined ? undefined : {fill: color}}
        strokeWidth={1.3}
        strokeLinejoin="round"
      />
      {seams !== undefined ? (
        <path
          d={seams}
          fill="none"
          className={color === undefined ? 'stroke-foreground/45' : 'stroke-white mix-blend-difference opacity-45'}
          strokeWidth={1}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ) : null}
    </svg>
  )
}

export type PictureState = 'none' | 'loading' | 'loaded' | 'failed'

interface Settled {
  readonly src: string
  readonly loaded: boolean
}

/** Where a picture stands: a settled answer only counts for the address it came from. */
export const pictureState = (src: string | null, settled: Settled | undefined): PictureState =>
  src === null ? 'none' : settled?.src !== src ? 'loading' : settled.loaded ? 'loaded' : 'failed'

/**
 * A rendered picture from the daemon over its drawing. The drawing shows while the picture loads
 * and stays when there is none or it fails, so the tile never changes size. The parent is
 * `relative` and sets the size; the picture fills it, on the surface the renders stand on.
 */
export function Pictured({src, children}: {readonly src: string | null; readonly children: ReactNode}) {
  const [settled, setSettled] = useState<Settled | undefined>(undefined)
  const state = pictureState(src, settled)
  return (
    <>
      {state === 'loaded' ? null : children}
      {src !== null && state !== 'failed' ? (
        <img
          src={src}
          alt=""
          loading="lazy"
          decoding="async"
          draggable={false}
          onLoad={() => setSettled({src, loaded: true})}
          onError={() => setSettled({src, loaded: false})}
          className={cn(
            'absolute inset-0 size-full bg-photo object-contain dark:brightness-[0.82]',
            state === 'loaded' ? 'opacity-100' : 'opacity-0',
          )}
        />
      ) : null}
    </>
  )
}

export function GarmentPicture({garment, color}: {readonly garment: Garment; readonly color?: string | undefined}) {
  return (
    <Pictured src={garment.picture}>
      <GarmentFlat flat={flatOf(garment)} color={color} />
    </Pictured>
  )
}
