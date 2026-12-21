#!/usr/bin/env node
// exhuman CLI entry. The implementation is TypeScript run with Node's native
// type stripping (Node >= 22.18), so there is no build step.
import {enableCompileCache} from 'node:module'

enableCompileCache()
const {main} = await import('../src/cli.ts')
const code = await main(process.argv.slice(2))
if (code >= 0) process.exitCode = code
