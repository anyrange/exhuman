// Lee Perry-Smith's Infinite scan. See public/licenses/LipScan.txt.
import {readFileSync,writeFileSync,mkdirSync,existsSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {addonOutput} from '../../services/addon-path.mjs'
import {homedir} from 'node:os'
import {join} from 'node:path'
import {convertLips} from '../../services/package-convert.mjs'
const cache=join(homedir(),'Humanoit','PrivateAssets','Models','LPSHead')
mkdirSync(cache,{recursive:true})
const src='https://casual-effects.com/g3d/data10/research/model/lpshead/lpshead.zip'
const file=join(cache,'lpshead.zip')
if(!existsSync(file))execFileSync('curl',['-fLsS',src,'-o',file])
writeFileSync(addonOutput('portrait/lip-scan/height.r8'),convertLips(readFileSync(file)))
