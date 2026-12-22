// Writes apps/server/src/commands.json, the command list the CLI starts from, out of the contracts.
//
//   vp run commands:generate
//
// Run it after changing a command in packages/contracts/src/commands. A unit test fails when the
// file is behind (apps/server/test/spec.test.ts).
import {writeFileSync} from 'node:fs'
import {allCommands, cliCommand} from '../packages/contracts/src/index.ts'

const file = new URL('../apps/server/src/commands.json', import.meta.url)
writeFileSync(file, JSON.stringify(allCommands.map(cliCommand), null, 2) + '\n')
