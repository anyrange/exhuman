import {woolPixels} from './shader-wool.ts'
import {ribPixels} from './night/knitCrew-yarn.ts'

// @ts-expect-error clothing/shader-wool.ts (B20) is untyped: woolPixels() makes the pixels when given none
const wool = woolPixels(),
  // @ts-expect-error clothing/night/knitCrew-yarn.ts (B18) is untyped: ribPixels() makes the pixels when given none
  rib = ribPixels()
self.postMessage({wool, rib}, [wool.buffer, rib.buffer])
