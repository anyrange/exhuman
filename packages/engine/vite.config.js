import {defineConfig,lazyPlugins} from 'vite-plus'
import {engineConfig} from './vite.engine.js'
export default defineConfig(env=>{
  const config=engineConfig(env)
  return {...config,plugins:lazyPlugins(config.plugins)}
})
