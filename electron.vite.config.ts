import { resolve } from 'node:path'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'
import { execSync } from 'node:child_process'

/** Which commit this build is, for /version (src/shared/version.ts). Empty outside git. */
function buildInfo(): { commit: string; date: string; dirty: boolean } {
  const git = (cmd: string): string => {
    try {
      return execSync(`git ${cmd}`, { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim()
    } catch {
      return ''
    }
  }
  return { commit: git('rev-parse --short HEAD'), date: new Date().toISOString(), dirty: git('status --porcelain --untracked-files=no') !== '' }
}

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin()],
    define: { __WUMPY_BUILD__: JSON.stringify(buildInfo()) },
    resolve: {
      alias: { '@shared': resolve('src/shared') }
    }
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
    resolve: {
      alias: { '@shared': resolve('src/shared') }
    }
  },
  renderer: {
    root: 'src/renderer',
    build: {
      rollupOptions: {
        input: { index: resolve('src/renderer/index.html') }
      }
    },
    resolve: {
      alias: {
        '@renderer': resolve('src/renderer/src'),
        '@shared': resolve('src/shared')
      }
    },
    plugins: [react()]
  }
})
