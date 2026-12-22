// Renders and exports: files on disk, plus the bytes for MCP image content.
import {writeFile} from 'node:fs/promises'
import {
  EPIC_NOTICE,
  NAMED_VIEW_NAMES,
  NAMED_VIEWS,
  type FrameRequest,
  type NamedView,
  type RenderInput,
} from '@exhuman/contracts'
import {ExhError} from '../errors.ts'
import type {Handlers} from './handler.ts'

function stamp() {
  return new Date().toISOString().replace(/[-:]/g, '').replace(/\..*/, '').replace('T', '-')
}

export async function renderFrame(env: any, input: FrameRequest) {
  return renderOne(
    env,
    {...input, transparent: false},
    {
      format: input.format,
      quality: input.quality,
      settle: false,
    },
  )
}

async function renderOne(
  env: any,
  input: typeof RenderInput.Type,
  encode: {format?: 'png' | 'jpeg' | 'webp'; quality?: number; settle?: boolean} = {},
) {
  const named = NAMED_VIEWS[input.view as NamedView]
  if (!named && !input.camera)
    throw new ExhError(
      'invalid_input',
      `Unknown view "${input.view}".`,
      `Use one of: ${NAMED_VIEW_NAMES.join(', ')}, or pass --camera.`,
    )
  const view = input.angle ?? named?.view ?? 'front'
  const crop = input.crop ?? named?.crop ?? 'full'
  await env.session.setViewport(input.width, input.height)
  const format = encode.format ?? 'png'
  const rendered = await env.session.renderStill({
    view,
    crop,
    ...(input.camera !== undefined ? {camera: input.camera} : {}),
    width: input.width,
    height: input.height,
    transparent: input.transparent,
    ...(input.background !== undefined ? {background: input.background} : {}),
    format,
    ...(encode.quality !== undefined ? {quality: encode.quality} : {}),
    ...(encode.settle !== undefined ? {settle: encode.settle} : {}),
  })
  return {
    width: rendered.image.width,
    height: rendered.image.height,
    bytes: rendered.image.bytes as Uint8Array,
    camera: rendered.camera as unknown,
    settling: Boolean(rendered.settling),
  }
}

export const outputHandlers: Handlers = {
  async render(env, input) {
    const image = await renderOne(env, input)
    const bytes = Buffer.from(image.bytes)
    const path = await env.services.outputPath(
      'renders',
      env.session.name,
      input.out,
      env.cwd,
      `${stamp()}-${input.view}.png`,
    )
    await writeFile(path, bytes)
    env.session.emit('render', {path, view: input.view})
    return {
      path,
      width: image.width,
      height: image.height,
      view: input.view,
      bytes: bytes.length,
      camera: image.camera,
      notice: EPIC_NOTICE,
      imageBase64: bytes.toString('base64'),
    }
  },
  async 'render.sheet'(env, input) {
    const tiles = []
    for (const view of input.views) {
      const image = await renderOne(env, {
        view,
        width: input.tileWidth,
        height: input.tileHeight,
        transparent: input.transparent,
        background: input.background,
      } as any)
      tiles.push({
        label: view,
        image: {format: 'png' as const, width: image.width, height: image.height, bytes: image.bytes},
      })
    }
    const columns = input.columns ?? Math.min(5, tiles.length)
    const sheet = await env.session.renderSheet({
      tiles,
      columns,
      tileWidth: input.tileWidth,
      tileHeight: input.tileHeight,
    })
    const bytes = Buffer.from(sheet.bytes)
    const path = await env.services.outputPath('renders', env.session.name, input.out, env.cwd, `${stamp()}-sheet.png`)
    await writeFile(path, bytes)
    env.session.emit('render', {path, view: 'sheet'})
    return {
      path,
      width: sheet.width,
      height: sheet.height,
      views: input.views,
      bytes: bytes.length,
      notice: EPIC_NOTICE,
      imageBase64: bytes.toString('base64'),
    }
  },
  async export(env, input) {
    let name: string,
      bytes: Buffer,
      notices: string[] = []
    if (input.format === 'project') {
      const project = await env.session.saveProject()
      name = project.name
      bytes = Buffer.from(project.bytes)
    } else {
      const file = await env.session.exportFile(input.format, input.resolution)
      name = file.name
      bytes = Buffer.from(file.bytes)
      notices = file.notices ?? []
    }
    const path = await env.services.outputPath('exports', env.session.name, input.out, env.cwd, name)
    await writeFile(path, bytes)
    env.session.emit('export', {path, format: input.format})
    const result: Record<string, unknown> = {
      path,
      format: input.format,
      bytes: bytes.length,
      notices: input.format === 'csv' ? notices : [EPIC_NOTICE, ...notices],
    }
    if (name.endsWith('.glb')) {
      const {inspectGlb} = await import('../glb.ts')
      const {meshNames, ...glb} = inspectGlb(bytes)
      result.glb = {...glb, meshNames: meshNames.slice(0, 40)}
    }
    return result as any
  },
}
