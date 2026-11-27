import jsQR from 'jsqr'
import QRCode from 'qrcode'
import { repairGrid, renderPixels } from '../src/repair.mjs'
import { luminance, transformed, sampleGrid } from '../src/image.mjs'

type Pixels = { data: Uint8ClampedArray; width: number; height: number }
const qrCreate = QRCode.create as unknown as (data: unknown, options: unknown) => { modules: { size: number; data: Uint8Array } }
const bytesEqual = (a: ArrayLike<number>, b: ArrayLike<number>) => a.length === b.length && Array.from(a).every((v, i) => v === b[i])

self.onmessage = (event: MessageEvent) => {
  try {
    const { pixels, mode, corners, rectangles, version, threshold, inverted } = event.data
    if (mode === 'auto') {
      const detected: { code: NonNullable<ReturnType<typeof jsQR>>; label: string }[] = []
      const value = luminance(pixels).threshold
      for (const [label, image] of [['Original image', pixels], ['Contrast stretch', transformed(pixels, 'stretch', value)], ['Binary threshold', transformed(pixels, 'binary', value)]] as [string, Pixels][]) {
        self.postMessage({ progress: `Checking ${label.toLowerCase()}…` })
        const code = jsQR(image.data, image.width, image.height, { inversionAttempts: 'attemptBoth' })
        if (code) detected.push({ code, label })
      }
      if (!detected.length) { self.postMessage({ result: { kind: 'insufficient', reason: 'Automatic reading could not recover this QR. Select its four outer corners and mark missing areas below.' } }); return }
      if (detected.some(d => !bytesEqual(d.code.binaryData, detected[0].code.binaryData) || d.code.data !== detected[0].code.data)) {
        self.postMessage({ result: { kind: 'ambiguous', reason: 'Image treatments produced different payloads. Crop to one QR and retry. No output was created.' } }); return
      }
      const { code, label } = detected[0]
      // Recreate actual decoded bytes, never a URL guessed from visible text.
      let output = null
      for (const level of ['H', 'Q', 'M', 'L']) {
        try {
          const qr = qrCreate([{ data: new Uint8Array(code.binaryData), mode: 'byte' }], { errorCorrectionLevel: level })
          const raster = renderPixels(qr.modules.data, qr.modules.size)
          const check = jsQR(raster.data, raster.width, raster.height)
          if (check && bytesEqual(check.binaryData, code.binaryData) && check.data === code.data) { output = { ...qr.modules, level }; break }
        } catch { /* Try the next explicit capacity level. */ }
      }
      if (!output) throw new Error('The payload was decoded but could not be recreated without changing its meaning. Use assisted grid recovery to preserve the original symbol.')
      self.postMessage({ result: { kind: 'recovered', method: 'decoded', matrix: output.data, size: output.size, level: output.level,
        text: code.data, originalVersion: code.version, treatments: detected.map(d => d.label), version: (output.size - 17) / 4,
        explanation: `Read using ${label.toLowerCase()}. A fresh QR was encoded and read back with identical payload bytes and text. Original segmentation and metadata are not preserved by this mode.` } })
      return
    }
    const versions = version === 0 ? Array.from({ length: 12 }, (_, i) => i + 1) : [version]
    const solutions = []
    let lastReason = ''
    for (const v of versions) {
      self.postMessage({ progress: `Solving QR version ${v}${version === 0 ? ' of 12' : ''}…` })
      const size = 17 + v * 4, grid = sampleGrid(pixels, corners, size, threshold, rectangles, inverted)
      const result = repairGrid(grid, size)
      if (result.kind === 'ambiguous') { self.postMessage({ result }); return }
      if (result.kind !== 'recovered') { lastReason = result.reason || ''; continue }
      const raster = renderPixels(result.matrix, size, Math.max(4, Math.floor(1050 / (size + 8))))
      const check = jsQR(raster.data, raster.width, raster.height)
      if (check) solutions.push({ ...result, text: check.data, method: 'parity', explanation: 'A unique solution satisfies every parity equation and preserves all unmarked data bits. The reconstructed symbol was decoded again. This result depends on your corner, grid and damage selections being correct.' })
    }
    if (solutions.length === 1) self.postMessage({ result: solutions[0] })
    else self.postMessage({ result: { kind: solutions.length ? 'ambiguous' : 'insufficient', reason: solutions.length ? 'More than one grid produced a readable solution. Select the correct version explicitly. No output was created.' : lastReason || 'No verified recovery. Improve the photo or adjust the grid and marked damage.' } })
  } catch (error) {
    self.postMessage({ result: { kind: 'insufficient', reason: error instanceof Error ? error.message : 'Recovery failed. Try a clearer image.' } })
  }
}
