// Renders docs/pitch-deck.html to docs/pitch-deck.pdf, one section per page.
//
//   node deck.js            (from the demo folder)
//
// Fill in LINKS when the addresses exist; an empty one is left off the title page.
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { chromium } from 'playwright'

const LINKS = {
  'Code': 'https://github.com/prabhu-shan/ClinicAI',
  'Demo video': 'https://youtu.be/61_ZLIyB9Ww',
  'Live demo': 'https://nalam.kansovhq.com',
}

const docs = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'docs')
const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
await page.goto(pathToFileURL(path.join(docs, 'pitch-deck.html')).href)
await page.evaluate((links) => {
  const shown = Object.entries(links).filter(([, url]) => url)
  const line = document.querySelector('#links')
  line.hidden = !shown.length
  line.innerHTML = shown.map(([name, url]) => `<b>${name}:</b> ${url}`).join('<br>')
}, LINKS)
await page.evaluate(() => document.fonts.ready)

// A page whose text runs past its edge would be cut off in the PDF, so say so.
const overflowing = await page.evaluate(() => [...document.querySelectorAll('section')].map((s, i) => (s.scrollHeight > s.clientHeight + 1 ? i + 1 : 0)).filter(Boolean))
await page.pdf({ path: path.join(docs, 'pitch-deck.pdf'), width: '1280px', height: '720px', printBackground: true })
await browser.close()
console.log(`Wrote docs/pitch-deck.pdf${overflowing.length ? `  WARNING: text overflows on page ${overflowing.join(', ')}` : ''}`)
