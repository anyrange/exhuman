import {woolPixels} from './shader-wool.ts'
import {ribPixels} from './night/knitCrew-yarn.ts'

const wool = woolPixels(),
  rib = ribPixels()
self.postMessage({wool, rib}, [wool.buffer, rib.buffer])
