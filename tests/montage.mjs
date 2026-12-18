// Hilfswerkzeug: alle Bilder eines Ordners (Präfix) zu einer Übersicht zusammensetzen
//   node tests/montage.mjs <ordner> <präfix> <ausgabe.png> [spalten=4] [breite=300]
import fs from 'node:fs'
import path from 'node:path'
import { launchBrowser } from './lib.mjs'
const [dir, prefix, out, cols = '4', width = '300'] = process.argv.slice(2)
const files = fs.readdirSync(dir).filter((f) => f.startsWith(prefix) && f.endsWith('.png')).sort()
const html = `<body style="margin:0;background:#222"><div style="display:grid;grid-template-columns:repeat(${cols},${width}px);gap:2px">${files.map((f) => `<div style="color:#fff;font:12px sans-serif">${f}<br><img width=${width} src="${f}"></div>`).join('')}</div>`
fs.writeFileSync(path.join(dir, '_m.html'), html)
const browser = await launchBrowser()
try {
  const page = await browser.newPage({ viewport: { width: Number(cols) * (Number(width) + 2), height: 800 } })
  await page.goto('file://' + path.resolve(dir, '_m.html'))
  await page.waitForLoadState('load')
  await page.screenshot({ path: out, fullPage: true })
} finally { await browser.close() }
