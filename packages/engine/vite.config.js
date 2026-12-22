import {defineConfig, lazyPlugins} from 'vite-plus'
import {engineConfig} from './vite.engine.js'

export default defineConfig(() => {
  const config = engineConfig()
  return {...config, plugins: lazyPlugins(config.plugins)}
})
