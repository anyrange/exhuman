// Run with an optional directory of licensed BodyParts3D 4.0 OBJ files.
import {addonOutput} from '../../services/addon-path.mjs'
import {convertAtlas} from '../../services/package-convert.mjs'
import {writeFile} from 'node:fs/promises'
const bytes=await convertAtlas({directory:process.argv[2]})
await writeFile(addonOutput('anatomy/atlas.json'),bytes)
