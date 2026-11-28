// Makes a draft clip for every line that has no clip yet, using Sarvam's voices.
//
//   node --env-file=../.env voices.js          (from the demo folder)
//
// Clips you supply yourself go in demo/voice/<code>.mp3 and are never overwritten.
// Drafts are written to demo/voice-draft/<code>.mp3.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { LINES, VOICES } from './lines.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const own = path.join(here, 'voice')
const draft = path.join(here, 'voice-draft')
const LOCALE = { ta: 'ta-IN', en: 'en-IN' }

if (!process.env.SARVAM_API_KEY) {
  console.error('SARVAM_API_KEY is not set. Nothing was generated.')
  process.exit(1)
}
fs.mkdirSync(draft, { recursive: true })

let chars = 0
for (const [code, line] of Object.entries(LINES)) {
  const voice = VOICES[line.voice]
  if (fs.existsSync(path.join(own, `${code}.mp3`))) { console.log(`${code}: your own clip, kept`); continue }
  const file = path.join(draft, `${code}.mp3`)
  // Regenerate only when the words or the voice changed.
  const stamp = JSON.stringify([line.text, voice])
  if (fs.existsSync(file) && fs.existsSync(`${file}.txt`) && fs.readFileSync(`${file}.txt`, 'utf8') === stamp) continue
  const response = await fetch('https://api.sarvam.ai/text-to-speech', {
    method: 'POST',
    headers: { 'api-subscription-key': process.env.SARVAM_API_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: line.text, language_code: LOCALE[voice.lang], model: 'bulbul:v3', speaker: voice.speaker, pace: voice.pace, speech_sample_rate: 44100, output_audio_codec: 'mp3' }),
  })
  if (!response.ok) {
    console.error(`${code}: Sarvam returned ${response.status} ${(await response.text()).slice(0, 600)}`)
    process.exit(1)
  }
  const data = await response.json()
  fs.writeFileSync(file, Buffer.from((data.audios || []).join(''), 'base64'))
  fs.writeFileSync(`${file}.txt`, stamp)
  chars += line.text.length
  console.log(`${code}: draft written (${line.voice})`)
}
console.log(`Done. ${chars} characters sent, about Rs ${(chars * 3 / 1000).toFixed(1)} by the price list.`)
