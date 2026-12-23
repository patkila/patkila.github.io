// node dev/terrain-spike.mjs "zone=cave" 332 1313  : which draw or GL upload makes those frames slow.
import { chromium } from 'playwright-core'

const [query = 'zone=cave', ...watch] = process.argv.slice(2)
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'] })
try {
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } })
  await page.goto(`http://localhost:5199/?manual=1&auto=1&bot=1&seed=1&${query}`)
  await page.waitForSelector('body[data-ready]', { state: 'attached', timeout: 60000 })
  console.log(await page.evaluate((watch) => {
    const { renderer, scene } = window.__game
    const gl = renderer.getContext(), px = new Uint8Array(4), out = []
    let frame = 0
    const describe = (o, m) => `${o.type} '${o.name || o.parent?.name || ''}' ${m.type} '${m.name}' verts ${o.geometry?.getAttribute('position')?.count} inst ${o.count ?? '-'} transparent ${m.transparent}`
    const note = (what, ms) => { if (watch.includes(frame) && ms > 1) out.push(`frame ${frame}: ${what} ${ms.toFixed(1)} ms`) }
    const draw = renderer.renderBufferDirect
    renderer.renderBufferDirect = function (camera, sc, geometry, material, object, group) {
      const t = performance.now()
      draw.call(this, camera, sc, geometry, material, object, group)
      note(describe(object, material), performance.now() - t)
    }
    for (const name of ['bufferData', 'bufferSubData', 'texImage2D', 'texSubImage2D', 'texStorage2D', 'linkProgram', 'useProgram', 'renderbufferStorageMultisample', 'framebufferTexture2D', 'generateMipmap', 'blitFramebuffer', 'readPixels', 'getProgramParameter', 'getUniformLocation', 'clear', 'drawArrays', 'drawElements', 'drawElementsInstanced']) {
      const f = gl[name].bind(gl)
      gl[name] = (...a) => {
        const t = performance.now(), r = f(...a)
        note(`gl.${name}`, performance.now() - t)
        return r
      }
    }
    const last = Math.max(...watch)
    for (; frame <= last; frame++) {
      const t = performance.now()
      window.__step(1 / 60)
      const ms = performance.now() - t
      if (watch.includes(frame)) out.push(`frame ${frame}: whole step ${ms.toFixed(1)} ms, s=${window.__game.player.s.toFixed(0)}, geometries ${renderer.info.memory.geometries} textures ${renderer.info.memory.textures}`)
      gl.bindFramebuffer(gl.FRAMEBUFFER, null)
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px)
    }
    return out.join('\n')
  }, watch.map(Number)))
} finally {
  await browser.close()
}
