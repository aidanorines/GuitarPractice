import { defineConfig } from 'electron-vite'
import { alphaTab } from '@coderline/alphatab-vite'

export default defineConfig({
  main: {},
  preload: {},
  renderer: {
    // Copies alphaTab's font/ and soundfont/ into the renderer's public dir
    // (src/renderer/public, gitignored) and bundles its worker and worklet entries.
    // Vite then serves them in dev and copies them to out/renderer at build.
    plugins: [alphaTab()]
  }
})
