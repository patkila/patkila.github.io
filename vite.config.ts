import { readFileSync } from 'node:fs'
import { defineConfig, type Plugin } from 'vite'

/** Folds the built script into index.html: one file that also runs from disk by double click. */
const singleFile = (): Plugin => ({
  name: 'single-file',
  apply: 'build',
  enforce: 'post',
  generateBundle(_, bundle) {
    const html = bundle['index.html']
    if (html?.type !== 'asset') this.error('index.html is missing from the bundle')
    const text = (path: string) => readFileSync(path, 'utf8').trim()
    const licence = `<!--\nGoatfall\n\n${text('LICENSE')}\n\nIncludes three.js\n\n${text('node_modules/three/LICENSE')}\n-->\n`
    let page = String(html.source).replace(/(?=<html)/, () => licence)
    for (const [name, file] of Object.entries(bundle)) {
      if (file.type !== 'chunk') continue
      const code = file.code.replaceAll('</script', '<\\/script')
      page = page.replace(/<script type="module"[^>]* src="[^"]*"><\/script>/, () => `<script type="module">${code}</script>`)
      delete bundle[name]
    }
    html.source = page
    if (Object.keys(bundle).length > 1 || /<script[^>]* src=/.test(page)) this.error('the build is more than one file')
  },
})

// HMR is off so a page under test never reloads while another file is being edited.
export default defineConfig({
  base: './',
  plugins: [singleFile()],
  server: { port: 5199, strictPort: true, hmr: false },
  build: { target: 'es2022', chunkSizeWarningLimit: 2000 },
})
