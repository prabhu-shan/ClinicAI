// One-off helper: record the fixed intake questions as audio clips, so the kiosk
// speaks with the same natural voice on every device and needs no key at run time.
//
//   SARVAM_API_KEY=... node scripts/generate-audio.js
//
// Clips are written to public/audio/<lang>-<question>.mp3 and played before any other voice.
// You can also record these lines yourself and save them under the same file names.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { LINES } from '../server/intake.js'
import { sarvamEnabled, synthesise } from '../server/speech.js'

const outDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'audio')

if (!sarvamEnabled()) {
  console.error('SARVAM_API_KEY is not set. Nothing was generated.')
  process.exit(1)
}

fs.mkdirSync(outDir, { recursive: true })
for (const [lang, lines] of Object.entries(LINES)) {
  for (const [id, text] of Object.entries(lines)) {
    const file = path.join(outDir, `${lang}-${id}.mp3`)
    fs.writeFileSync(file, await synthesise(text, lang))
    console.log(`wrote ${path.relative(process.cwd(), file)}  "${text}"`)
  }
}
