// @ts-nocheck -- phase-1 untyped; remove when typed (batch B12)
import {inheritTables} from '../epic/worker-tables.ts'

// Chrome can omit the service worker client ID for nested workers. Use
// the parent's verified tables instead of requesting private files again.
// Install this handler before importing modules that read tables on load.
let section
self.onmessage = async ({data}) => {
  try {
    if (!section) {
      inheritTables(data.tables)
      if (!data.stream) {
        const {bake} = await import('./preview-section.ts')
        return await bake(data)
      }
      const {sittingSection} = await import('./sitting-section.ts')
      section = await sittingSection(data.input)
    }
    const {samples, transfer} = section(data, progress => self.postMessage({progress}))
    self.postMessage({samples}, transfer)
  } catch (error) {
    self.postMessage({error: error.message, stack: error.stack})
  }
}
