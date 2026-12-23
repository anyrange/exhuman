// Where exhuman keeps private state. Character assets, converted packages and
// local tools live under the assets folder, never in the checkout.
import {homedir} from 'node:os'
import {join} from 'node:path'

export const exhHome = (env = process.env, home = homedir()) => env.EXH_HOME || join(home, '.exhuman')
export const assetsDir = (env = process.env, home = homedir()) =>
  env.EXH_ASSETS_DIR || join(exhHome(env, home), 'assets')
