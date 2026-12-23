// Writes apps/server/src/commands.json, the command list the CLI starts from, out of the contracts, and
// apps/server/src/catalog.json, the ids and ranges the guide, the search and the errors know, out of the engine.
//
//   vp run commands:generate
//
// Run it after changing a command in packages/contracts/src/commands, or a garment, hairstyle or control of
// the engine. A unit test fails when a file is behind (apps/server/test/spec.test.ts, scripts/test/catalog.test.ts).
import {writeFileSync} from 'node:fs'
import {allCommands, cliCommand} from '../packages/contracts/src/index.ts'
import {catalog, catalogText} from './catalog.ts'

const file = new URL('../apps/server/src/commands.json', import.meta.url)
writeFileSync(file, JSON.stringify(allCommands.map(cliCommand), null, 2) + '\n')
writeFileSync(new URL('../apps/server/src/catalog.json', import.meta.url), catalogText(await catalog()))
