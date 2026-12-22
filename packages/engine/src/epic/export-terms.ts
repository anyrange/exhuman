// End-user downloads only. Local saves and checkpoints never pass through here.
import type {ExportDocument, SessionStore} from '../types/epic.ts'

declare const document: ExportDocument
declare const sessionStorage: SessionStore

const agreementKey = 'humanoit.export.character.2026-12-10'
export function createExportConsent(): () => boolean | Promise<boolean> {
  return createExportNotice(
    agreementKey,
    'Character package terms',
    `
      <p>Character exports can include meshes, rig data, textures or hair from Epic Games.
      Review the <a href="./licenses/Unreal-Engine.txt" target="_blank" rel="noopener">publisher agreement</a> (December 10, 2026).</p>
      <p>By selecting “I agree and download”, I accept that agreement, including applicable royalty obligations,
      for this and subsequent covered exports. I have authority to agree for any organization I represent.</p>
      <p><a href="./licenses/index.html#exports" target="_blank" rel="noopener">Other asset terms and credits</a></p>`,
  )
}

/** The one consent every covered export asks for; it remembers the answer for the tab. */
export const confirmExport = createExportConsent()

// Each notice uses its own versioned key and fixed, application-owned text.
export function createExportNotice(key: string, title: string, content: string): () => boolean | Promise<boolean> {
  let accepted = false,
    pending: Promise<boolean> | null | undefined
  return function confirmExport(): boolean | Promise<boolean> {
    if (accepted) return true
    try {
      if (sessionStorage.getItem(key) === 'accepted') return true
    } catch {}
    if (pending) return pending
    const dialog = document.createElement('dialog')
    dialog.className = 'license-dialog'
    dialog.setAttribute('aria-label', title)
    dialog.innerHTML = `
      <h2>${title}</h2>
      ${content}
      <form method="dialog">
        <button value="cancel" autofocus>Cancel</button>
        <button value="agree">I agree and download</button>
      </form>`
    document.body.append(dialog)
    dialog.showModal()
    pending = new Promise<boolean>(resolve => {
      dialog.onclose = () => {
        accepted = dialog.returnValue === 'agree'
        if (accepted)
          try {
            sessionStorage.setItem(key, 'accepted')
          } catch {}
        dialog.remove()
        pending = null
        resolve(accepted)
      }
    })
    return pending
  }
}

// Shared text for the existing README files in covered archives. Keep their
// entry names stable so existing importers and project files still work.
export const epicExportNotice = [
  '',
  'For assets from Epic Games, retain the applicable notices and review the publisher terms before sharing.',
  'https://www.unrealengine.com/eula/unrealengine',
  'Unreal® is a trademark or registered trademark of Epic Games, Inc. in the United States of America and elsewhere.',
  'Unreal® Engine, Copyright 1998 - 2026, Epic Games, Inc. All rights reserved.',
]
