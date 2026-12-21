// The editor's Vite configuration without the Vite+ wrapper. vite.config.js wraps it for the vp
// tools; the exh daemon (apps/server/src/daemon/engine.ts) loads this file as its config, so the
// published CLI runs on plain Vite and does not depend on vite-plus and its test runner.
import {packageService} from '../setup/package-service.mjs'
import {epicLocal} from '../setup/epic-local.mjs'
import {clothUnavailable} from '../setup/cloth-unavailable.mjs'
import {previewVersionPlugin} from '../setup/preview-version.mjs'
import {fileURLToPath} from 'node:url'
// Several studios launch Vite against the same package. A second optimizer
// must never replace a running editor's lazy export and worker chunks.
const portIndex=process.argv.indexOf('--port')
const port=portIndex>=0?process.argv[portIndex+1]:process.argv.find(a=>a.startsWith('--port='))?.slice(7)
const devPort=5848
const cacheKey=/^\d{1,5}$/.test(port)?port:String(devPort)
// plugins is a function so the vp wrapper can create them lazily.
export function engineConfig({mode}){
  const web=mode==='web'
  const plugins=[epicLocal,packageService,clothUnavailable]
  return {
    // Resolve the original NixieFX ColorPicker imports within this project.
    resolve:{alias:{'@/editor':fileURLToPath(new URL('./src/app/nixie/vfx-editor/editor',import.meta.url)),
      '@/lib':fileURLToPath(new URL('./src/app/nixie/vfx-editor/lib',import.meta.url))}},
    esbuild:{jsx:'automatic'},
    cacheDir:'node_modules/.vite-humanoit-'+cacheKey,
    base:web?'/':'./',worker:{format:'es',plugins:()=>[previewVersionPlugin(web)]},
    plugins:()=>[previewVersionPlugin(web),...plugins],
    optimizeDeps:{include:['react','react-dom','react-dom/client','react/jsx-runtime','lucide-react','clsx','tailwind-merge','three','three/addons/loaders/GLTFLoader.js','three/addons/loaders/OBJLoader.js','three/addons/loaders/DRACOLoader.js','three/addons/libs/meshopt_decoder.module.js','three/addons/controls/OrbitControls.js','three/addons/exporters/GLTFExporter.js','three/addons/exporters/OBJExporter.js','fflate','lucide','meshoptimizer/meshopt_simplifier.module.js','three-mesh-bvh']},
    server:{hmr:false,host:'127.0.0.1',port:devPort,strictPort:true,
      watch:{ignored:['**/output/**','**/tmp/hair-research/**']},
      // Local model assets, portraits, research output and this checkout's EXH_HOME
      // (sessions, renders, the daemon's token) are never editor resources.
      fs:{deny:['.env','.env.*','*.{crt,pem}','**/.git/**','**/tmp/hair-research/**','**/.exh-home/**']}},
    preview:{host:'127.0.0.1',port:5848,strictPort:true},
    build:{outDir:web?'output/web':'dist',copyPublicDir:false,target:'es2022',chunkSizeWarningLimit:800,
      rollupOptions:{input:{editor:'editor.html',index:'index.html'}}}
  }
}
// The plain Vite config the daemon loads.
export default env=>{
  const config=engineConfig(env)
  return {...config,plugins:config.plugins()}
}
