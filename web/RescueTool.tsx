'use client'

import { useEffect, useRef, useState, type PointerEvent } from 'react'
import QRCode from 'qrcode'
import { luminance } from '../src/image.mjs'
import { renderPixels, svgFromMatrix } from '../src/repair.mjs'
import styles from './rescue.module.css'

type Point = { x: number; y: number }
type Rect = { x: number; y: number; w: number; h: number }
type Pixels = { width: number; height: number; data: Uint8ClampedArray }
type Proof = { block: number; missingBits: number; rank: number; parityEquations: number; parityPassed: boolean }
type Result = { kind: string; reason?: string; explanation?: string; method?: string; matrix?: Uint8Array; size?: number; version?: number; level?: string; text?: string; proofs?: Proof[]; knownDataBits?: number; missingDataBits?: number; restoredStructure?: number; secondReader?: string }

function save(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob), a = document.createElement('a'); a.href = url; a.download = filename; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1500)
}

export function RescueTool({ verify }: { verify?: (pixels: Pixels, text: string) => Promise<boolean> }) {
  const [ready, setReady] = useState(false)
  const [pixels, setPixels] = useState<Pixels | null>(null), [corners, setCorners] = useState<Point[]>([]), [rectangles, setRectangles] = useState<Rect[]>([])
  const [mode, setMode] = useState<'corners' | 'damage'>('corners'), [version, setVersion] = useState(0), [threshold, setThreshold] = useState(127), [inverted, setInverted] = useState(false)
  const [result, setResult] = useState<Result | null>(null), [busy, setBusy] = useState(''), [error, setError] = useState(''), [draft, setDraft] = useState<Rect | null>(null), [include, setInclude] = useState(false)
  const [fileName, setFileName] = useState(''), [demo, setDemo] = useState(false)
  const canvas = useRef<HTMLCanvasElement>(null), output = useRef<HTMLCanvasElement>(null), worker = useRef<Worker | null>(null), start = useRef<Point | null>(null), generation = useRef(0), input = useRef<HTMLInputElement>(null), watchdog = useRef<ReturnType<typeof setTimeout> | null>(null)
  const stop = () => { generation.current++; if (watchdog.current) clearTimeout(watchdog.current); watchdog.current = null; worker.current?.terminate(); worker.current = null; setBusy('') }
  const invalidate = () => { stop(); setResult(null); setError('') }
  useEffect(() => { setReady(true) }, [])
  useEffect(() => () => { generation.current++; if (watchdog.current) clearTimeout(watchdog.current); worker.current?.terminate() }, [])

  useEffect(() => {
    const surface = canvas.current, ctx = surface?.getContext('2d'); if (!surface || !ctx || !pixels) return
    surface.width = pixels.width; surface.height = pixels.height; ctx.putImageData(new ImageData(new Uint8ClampedArray(pixels.data), pixels.width, pixels.height), 0, 0)
    const line = Math.max(2, pixels.width / 240); ctx.lineWidth = line
    for (const r of [...rectangles, ...(draft ? [draft] : [])]) { ctx.fillStyle = 'rgba(190, 32, 104, .3)'; ctx.fillRect(r.x, r.y, r.w, r.h); ctx.strokeStyle = '#9f164f'; ctx.strokeRect(r.x, r.y, r.w, r.h) }
    if (corners.length) {
      ctx.strokeStyle = '#315c00'; ctx.beginPath(); ctx.moveTo(corners[0].x, corners[0].y); corners.slice(1).forEach(p => ctx.lineTo(p.x, p.y)); if (corners.length === 4) ctx.closePath(); ctx.stroke()
      ctx.font = `bold ${Math.max(14, pixels.width / 35)}px sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
      corners.forEach((p, i) => { ctx.fillStyle = '#e0e111'; ctx.beginPath(); ctx.arc(p.x, p.y, Math.max(10, pixels.width / 55), 0, Math.PI * 2); ctx.fill(); ctx.fillStyle = '#171717'; ctx.fillText(String(i + 1), p.x, p.y) })
    }
  }, [pixels, corners, rectangles, draft])

  useEffect(() => {
    if (!result?.matrix || !result.size || !output.current) return
    const image = renderPixels(result.matrix, result.size, Math.max(4, Math.floor(1200 / (result.size + 8))))
    output.current.width = image.width; output.current.height = image.height
    output.current.getContext('2d')?.putImageData(new ImageData(image.data, image.width, image.height), 0, 0)
  }, [result])

  async function upload(file?: File) {
    if (!file) return
    invalidate(); const id = ++generation.current; setBusy('Opening image…'); setPixels(null); setCorners([]); setRectangles([]); setDemo(false); setFileName('')
    try {
      if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) throw new Error('Choose a PNG, JPEG or WebP image. Export PDF or design files as an image first.')
      if (file.size > 12 * 1024 * 1024) throw new Error('This image is over 12 MB. Export a smaller image and retry.')
      const image = await createImageBitmap(file, { imageOrientation: 'from-image' })
      try {
        if (image.width * image.height > 40_000_000) throw new Error('This image exceeds 40 megapixels. Crop to one QR before retrying.')
        const factor = Math.min(1, 1600 / Math.max(image.width, image.height)), temp = document.createElement('canvas')
        temp.width = Math.max(1, Math.round(image.width * factor)); temp.height = Math.max(1, Math.round(image.height * factor))
        const ctx = temp.getContext('2d', { willReadFrequently: true }); if (!ctx) throw new Error('Your browser could not open an image canvas.')
        ctx.fillStyle = 'white'; ctx.fillRect(0, 0, temp.width, temp.height); ctx.drawImage(image, 0, 0, temp.width, temp.height)
        const value = ctx.getImageData(0, 0, temp.width, temp.height)
        if (id !== generation.current) return
        setPixels({ data: value.data, width: value.width, height: value.height }); setThreshold(luminance(value).threshold); setFileName(file.name)
      } finally { image.close() }
    } catch (e) { if (id === generation.current) setError(e instanceof Error ? e.message : 'Image could not be opened. Try another file.') }
    finally { if (id === generation.current) setBusy('') }
  }

  async function demonstration() {
    invalidate(); const id = ++generation.current; setBusy('Preparing demonstration…')
    try {
      const qr = QRCode.create('https://tapx.pk/', { version: 4, errorCorrectionLevel: 'H' }), image = renderPixels(qr.modules.data, qr.modules.size, 12)
      // Synthetic torn finder: automatic scanners lose a locator. Assisted recovery uses the surviving evidence.
      const cuts = [{ x: 4 * 12, y: 4 * 12, w: 9 * 12, h: 9 * 12 }, { x: 18 * 12, y: 18 * 12, w: 5 * 12, h: 5 * 12 }]
      for (const cut of cuts) for (let y = cut.y; y < cut.y + cut.h; y++) for (let x = cut.x; x < cut.x + cut.w; x++) { const p = (y * image.width + x) * 4; image.data[p] = image.data[p + 1] = image.data[p + 2] = 255 }
      if (id !== generation.current) return
      setPixels(image); setThreshold(127); setVersion(4); setInverted(false); setCorners([{ x: 48, y: 48 }, { x: 444, y: 48 }, { x: 444, y: 444 }, { x: 48, y: 444 }]); setRectangles(cuts); setFileName('Synthetic torn QR — demonstration'); setDemo(true); setMode('damage')
    } catch { setError('The demonstration could not load. Try uploading a QR image.') }
    finally { if (id === generation.current) setBusy('') }
  }

  function position(event: PointerEvent<HTMLCanvasElement>) { const bounds = event.currentTarget.getBoundingClientRect(); return { x: Math.max(0, Math.min(pixels!.width, (event.clientX - bounds.left) * pixels!.width / bounds.width)), y: Math.max(0, Math.min(pixels!.height, (event.clientY - bounds.top) * pixels!.height / bounds.height)) } }
  function down(event: PointerEvent<HTMLCanvasElement>) {
    if (busy || !pixels) return; event.currentTarget.setPointerCapture(event.pointerId); const p = position(event); invalidate()
    if (mode === 'corners') { if (corners.length === 4) setCorners([p]); else setCorners([...corners, p]); return }
    start.current = p; setDraft({ ...p, w: 0, h: 0 })
  }
  function move(event: PointerEvent<HTMLCanvasElement>) { if (!start.current || !pixels) return; const p = position(event), a = start.current; setDraft({ x: Math.min(p.x, a.x), y: Math.min(p.y, a.y), w: Math.abs(p.x - a.x), h: Math.abs(p.y - a.y) }) }
  function up(event: PointerEvent<HTMLCanvasElement>) {
    if (start.current && pixels) { const p = position(event), a = start.current, r = { x: Math.min(p.x, a.x), y: Math.min(p.y, a.y), w: Math.abs(p.x - a.x), h: Math.abs(p.y - a.y) }; if (r.w >= 1 && r.h >= 1) setRectangles(old => [...old, r]); start.current = null; setDraft(null) }
  }

  function run(method: 'auto' | 'assisted') {
    if (!pixels || busy) return
    invalidate(); const id = ++generation.current; setBusy('Starting recovery…')
    let job: Worker
    try { job = new Worker(new URL('./rescue.worker.ts', import.meta.url)); worker.current = job }
    catch { stop(); setError('Your browser could not start the recovery worker. Retry in a current browser.'); return }
    watchdog.current = setTimeout(() => { if (id === generation.current) { stop(); setError('Recovery exceeded 30 seconds. Your image and selections are kept. Retry, or use a smaller, clearer image.') } }, 30000)
    job.onerror = () => { if (id === generation.current) { stop(); setError('The recovery worker could not run. Retry in a current browser.') } }
    job.onmessage = async event => {
      if (id !== generation.current) return
      if (event.data.progress) { setBusy(event.data.progress); return }
      job.terminate(); worker.current = null; if (watchdog.current) clearTimeout(watchdog.current); watchdog.current = null
      const next = event.data.result as Result
      if (next.kind === 'recovered' && verify && next.matrix && next.size) {
        setBusy('Checking with a second reader…')
        let secondTimer: ReturnType<typeof setTimeout> | null = null
        try {
          const checked = await Promise.race([verify(renderPixels(next.matrix, next.size), next.text!), new Promise<boolean>((_, reject) => { secondTimer = setTimeout(() => reject(new Error('Reader timeout')), 20000); watchdog.current = secondTimer })])
          if (!checked) { next.kind = 'unverified'; next.reason = 'The second reader did not confirm the reconstructed output. Downloads are locked. Retry with clearer evidence.' }
          else next.secondReader = 'Two independent readers agree on the output text.'
        } catch { next.kind = 'unverified'; next.reason = 'The second reader could not complete its check. Retry recovery; your image and selections are kept.' }
        finally { if (secondTimer) clearTimeout(secondTimer); if (watchdog.current === secondTimer) watchdog.current = null }
      }
      if (id !== generation.current) return
      setResult(next); setBusy('')
    }
    job.postMessage({ pixels, mode: method, corners, rectangles, version, threshold, inverted })
  }

  function report() {
    if (!result || result.kind !== 'recovered') return
    const { matrix, text, ...proof } = result
    save(new Blob([JSON.stringify({ tool: 'TapX QR Rescue', schemaVersion: 1, toolVersion: '0.1.0', generatedAt: new Date().toISOString(), ...proof, ...(include ? { decodedContent: text } : {}), inputEvidence: { width: pixels?.width, height: pixels?.height, corners, rectangles, selectedVersion: version, threshold, inverted }, assumptions: ['Unmarked data modules and selected geometry are trustworthy.', 'Readability and parity do not establish authenticity, safety or payment validity.'], source: 'https://tapx.pk/resources/free-tools/qr-repair' }, null, 2)], { type: 'application/json' }), 'tapx-qr-rescue-report.json')
  }

  return <div className={styles.tool}>
    <div className={styles.workspace}>
      <section className={styles.input} aria-labelledby="rescue-input">
        <h2 id="rescue-input">Start with the damaged QR</h2><p>One QR per image. PNG, JPEG or WebP, up to 12 MB. Processing stays on your device.</p>
        <label className={styles.file}>Choose a QR image<input ref={input} type="file" disabled={!ready} accept="image/png,image/jpeg,image/webp" onChange={e => upload(e.target.files?.[0])} /></label>
        {!ready && <p role="status">Loading the local recovery tool…</p>}<noscript><p>Enable JavaScript to run QR recovery locally in your browser.</p></noscript>
        <div className={styles.actions}><button type="button" onClick={demonstration} disabled={!!busy || !ready}>Try a torn-QR demo</button>{pixels && <button type="button" onClick={() => { invalidate(); setPixels(null); setCorners([]); setRectangles([]); setFileName(''); setDemo(false); setInclude(false); if (input.current) input.current.value = '' }}>Clear image</button>}</div>
        {error && <p className={styles.error} role="alert">{error}</p>}
        {pixels && <>
          <p className={styles.filename}>{fileName}{demo && <><br /><strong>Synthetic example, not a customer recovery.</strong></>}</p>
          <button type="button" className={styles.primary} disabled={!!busy} onClick={() => run('auto')}>Try automatic recovery</button>
          <div className={styles.editor}>
            <canvas ref={canvas} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => { start.current = null; setDraft(null) }} aria-label="QR image editor. Use the coordinate fields below as a keyboard alternative." />
          </div>
          <h3>Need more help? Mark the evidence.</h3><p>Select the QR’s outer corners clockwise: top-left, top-right, bottom-right, bottom-left. Exclude the white border. Then drag over torn, covered or unreadable areas.</p>
          <div className={styles.actions}><button type="button" aria-pressed={mode === 'corners'} disabled={!!busy} onClick={() => setMode('corners')}>Select corners ({corners.length}/4)</button><button type="button" aria-pressed={mode === 'damage'} disabled={!!busy} onClick={() => setMode('damage')}>Mark damage ({rectangles.length})</button><button type="button" disabled={!!busy || !rectangles.length} onClick={() => { invalidate(); setRectangles(rectangles.slice(0, -1)) }}>Undo damage</button><button type="button" disabled={!!busy || !corners.length} onClick={() => { invalidate(); setCorners([]) }}>Reset corners</button></div>
          <div className={styles.settings}><label>QR grid version<select value={version} disabled={!!busy} onChange={e => { invalidate(); setVersion(Number(e.target.value)) }}><option value="0">Auto — versions 1–12</option>{Array.from({ length: 40 }, (_, i) => <option key={i} value={i + 1}>Version {i + 1} · {21 + i * 4} × {21 + i * 4}</option>)}</select></label><label>Light / dark threshold: {threshold}<input type="range" min="1" max="254" value={threshold} disabled={!!busy} onChange={e => { invalidate(); setThreshold(Number(e.target.value)) }} /></label></div>
          <label className={styles.check}><input type="checkbox" checked={inverted} disabled={!!busy} onChange={e => { invalidate(); setInverted(e.target.checked) }} />Light squares on a dark background</label>
          <details className={styles.coordinates}><summary>Keyboard controls for corners and damage</summary><p>Coordinates use the displayed working image: {pixels.width} × {pixels.height} pixels.</p>{['Top-left', 'Top-right', 'Bottom-right', 'Bottom-left'].map((name, i) => <div className={styles.coordinateRow} key={name}><span>{name}</span>{(['x', 'y'] as const).map(axis => <label key={axis}>{axis.toUpperCase()}<input type="number" min="0" max={axis === 'x' ? pixels.width : pixels.height} value={corners[i]?.[axis] ?? ''} disabled={!!busy} onChange={e => { invalidate(); const copy = Array.from({ length: 4 }, (_, n) => corners[n] || { x: 0, y: 0 }); copy[i] = { ...copy[i], [axis]: Math.max(0, Math.min(axis === 'x' ? pixels.width : pixels.height, Number(e.target.value))) }; setCorners(copy) }} /></label>)}</div>)}<button type="button" disabled={!!busy} onClick={() => { invalidate(); setRectangles([...rectangles, { x: 0, y: 0, w: 20, h: 20 }]) }}>Add damage rectangle</button>{rectangles.map((r, i) => <div className={styles.rectFields} key={i}>{(['x', 'y', 'w', 'h'] as const).map(axis => <label key={axis}>Area {i + 1} {axis.toUpperCase()}<input type="number" min="0" max={axis === 'x' || axis === 'w' ? pixels.width : pixels.height} value={r[axis]} disabled={!!busy} onChange={e => { invalidate(); setRectangles(rectangles.map((old, n) => n === i ? { ...old, [axis]: Math.max(0, Math.min(axis === 'x' || axis === 'w' ? pixels.width : pixels.height, Number(e.target.value))) } : old)) }} /></label>)}</div>)}</details>
          <button type="button" className={styles.primary} disabled={!!busy || corners.length !== 4} onClick={() => run('assisted')}>Recover from marked evidence</button>
        </>}
      </section>
      <section className={styles.result} aria-labelledby="rescue-result">
        <h2 id="rescue-result">Recovery result</h2>
        {busy ? <div role="status"><p className={styles.status}>{busy}</p><p>You can cancel without losing your image or selections.</p><button type="button" onClick={stop}>Cancel recovery</button></div> : !result ? <div className={styles.empty}><div className={styles.comparison} aria-hidden="true"><span /><span /></div><h3>A readable QR needs readable evidence.</h3><p>Upload your photo or try the demonstration. If automatic reading fails, the assisted mode uses your damage marks and the QR’s error-correction rules.</p></div> : result.kind !== 'recovered' ? <div role="status"><h3>{result.kind === 'ambiguous' ? 'More than one possible recovery' : 'No verified recovery yet'}</h3><p>{result.reason}</p><p>Try a sharper photo, adjust the corners and threshold, or mark every damaged area. Do not mark intact areas unnecessarily.</p></div> : <>
          <p className={styles.success} role="status">{result.method === 'parity' ? 'Unique parity solution · output decoded' : 'Payload decoded · fresh QR checked'}</p>
          <canvas className={styles.output} ref={output} aria-label="Recovered QR. Contains the decoded content shown below." />
          <p>{result.explanation}</p>{result.secondReader && <p>{result.secondReader}</p>}
          <dl className={styles.facts}><div><dt>Output grid</dt><dd>Version {result.version} · {result.size} × {result.size}</dd></div><div><dt>Error correction</dt><dd>{result.level}</dd></div>{result.method === 'parity' && <><div><dt>Readable data bits preserved</dt><dd>{result.knownDataBits}</dd></div><div><dt>Missing data bits solved</dt><dd>{result.missingDataBits}</dd></div><div><dt>Structural modules restored</dt><dd>{result.restoredStructure}</dd></div></>}</dl>
          <details><summary>Inspect recovered content</summary><pre className={styles.payload}>{result.text || '(Empty text payload)'}</pre><p>Displayed as text. This tool never opens or fetches the destination.</p></details>
          <p className={styles.caution}>A readable QR is not proof that a link is safe, a product is genuine or a payment recipient is correct. Check the content with its owner before using it.</p>
          <div className={styles.actions}><button type="button" className={styles.primary} onClick={() => output.current?.toBlob(blob => { if (blob) save(blob, 'tapx-recovered-qr.png') }, 'image/png')}>Download PNG</button><button type="button" onClick={() => save(new Blob([svgFromMatrix(result.matrix!, result.size!)], { type: 'image/svg+xml' }), 'tapx-recovered-qr.svg')}>Download SVG</button></div>
          <p className={styles.small}>QR downloads contain the recovered content. Keep private QR files private. Test a printed proof before replacing damaged signage.</p>
          {result.proofs && <details><summary>Show mathematical recovery evidence</summary><div className={styles.tableWrap}><table><caption>Every block must have a unique solution and pass all parity equations.</caption><thead><tr><th>Block</th><th>Unknown bits</th><th>Rank</th><th>Equations</th></tr></thead><tbody>{result.proofs.map(p => <tr key={p.block}><td>{p.block}</td><td>{p.missingBits}</td><td>{p.rank}</td><td>{p.parityEquations}</td></tr>)}</tbody></table></div></details>}
          <label className={styles.check}><input type="checkbox" checked={include} onChange={e => setInclude(e.target.checked)} />Include decoded content in the JSON report</label><button type="button" onClick={report}>Download recovery report</button>
        </>}
      </section>
    </div>
    <p className={styles.urdu} lang="ur" dir="rtl">خراب QR کی واضح تصویر منتخب کریں۔ غائب یا ناقابلِ مطالعہ حصے نشان زد کریں۔ اگر کافی معلومات موجود نہ ہوں تو یہ ٹول اندازے سے نیا لنک نہیں بناتا۔</p>
  </div>
}
