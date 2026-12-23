// Whether the private character assets are available to this test process.
//
// Engine tests that read the character data are found automatically by
// test/support/run.mjs: any test whose static imports reach src/epic/tables.ts.
// A test that reads asset files some other way must say so on a line of its own:
//
//   // @needs-assets
//
// The runner skips those files when no assets are installed. For a single test
// inside an otherwise asset-free file, use the helper instead:
//
//   test('reads the head archive', {skip: skipWithoutAssets}, async () => {...})
import {existsSync} from 'node:fs'
import {join} from 'node:path'
import {epicRoot} from '../../../setup/epic-paths.mjs'
import {addonPath} from '../../../setup/addon-path.mjs'

const declared = process.env.EXH_TEST_ASSETS
export const assetsAvailable = declared ? declared === '1' : existsSync(join(epicRoot, 'Runtime'))
export const skipWithoutAssets = assetsAvailable ? false : 'needs the character assets (run `exh setup`)'

/**
 * `false` when the optional add-on file `name` is installed, else the reason to skip a test that
 * reads it: `test('…', {skip: skipWithoutAddon('anatomy/atlas.json')}, …)`.
 */
export const skipWithoutAddon = name =>
  existsSync(addonPath(name)) ? false : `needs the optional add-on file ${name}, which is not installed`
