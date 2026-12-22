import {inheritTables} from '../epic/worker-tables.ts'
import type {SectionInput, SectionMessage, StreamSection} from '../types/motion.ts'

// Chrome can omit the service worker client ID for nested workers. Use
// the parent's verified tables instead of requesting private files again.
// Install this handler before importing modules that read tables on load.
let section: StreamSection | undefined
self.onmessage = async ({data}: MessageEvent<SectionMessage>) => {
  try {
    if (!section) {
      inheritTables(data.tables)
      if (!data.stream) {
        const {bake} = await import('./preview-section.ts')
        return await bake(data as SectionInput)
      }
      const {sittingSection} = await import('./sitting-section.ts')
      section = await sittingSection(data.input!)
    }
    const {samples, transfer} = section(data, (progress: number) => self.postMessage({progress}))
    self.postMessage({samples}, transfer)
  } catch (error) {
    self.postMessage({error: (error as Error).message, stack: (error as Error).stack})
  }
}
