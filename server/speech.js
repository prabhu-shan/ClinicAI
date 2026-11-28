// Optional upgrade, used only when SARVAM_API_KEY is set: Sarvam AI speech
// recognition and Tamil voice. Without a key the browser's built-in speech is used.
// Request shapes follow docs.sarvam.ai (speech-to-text and text-to-speech, read 27 Nov 2026).

const BASE = 'https://api.sarvam.ai'
const LOCALE = { ta: 'ta-IN', en: 'en-IN' }

export const sarvamEnabled = () => Boolean(process.env.SARVAM_API_KEY)

async function failure(response) {
  let detail = ''
  try {
    detail = (await response.json())?.error?.message || ''
  } catch {
    // Non-JSON error body: the status code is all we have.
  }
  return new Error(`Sarvam returned ${response.status}${detail ? `: ${detail}` : ''}`)
}

// audio: Buffer from the browser's MediaRecorder. keyterms: words to listen for (medicine names).
export async function transcribe(audio, mimeType, lang, keyterms = []) {
  const form = new FormData()
  const extension = mimeType.includes('mp4') ? 'm4a' : mimeType.includes('ogg') ? 'ogg' : mimeType.includes('wav') ? 'wav' : 'webm'
  form.append('file', new Blob([audio], { type: mimeType }), `speech.${extension}`)
  form.append('model', process.env.SARVAM_STT_MODEL || 'saaras:v4')
  form.append('language_code', LOCALE[lang] || 'unknown')
  // codemix keeps English words in English and Tamil words in Tamil script,
  // which is how patients in Tamil Nadu actually speak.
  form.append('mode', lang === 'ta' ? 'codemix' : 'transcribe')
  if (keyterms.length) form.append('keyterms', JSON.stringify(keyterms.slice(0, 50)))

  const response = await fetch(`${BASE}/speech-to-text`, {
    method: 'POST',
    headers: { 'api-subscription-key': process.env.SARVAM_API_KEY },
    body: form,
    signal: AbortSignal.timeout(20_000),
  })
  if (!response.ok) throw await failure(response)
  const data = await response.json()
  return { text: data.transcript || '', language: data.language_code || '' }
}

// Returns MP3 bytes for one short spoken line.
export async function synthesise(text, lang) {
  const body = {
    text: text.slice(0, 2500),
    language_code: LOCALE[lang] || 'en-IN',
    output_audio_codec: 'mp3',
  }
  if (process.env.SARVAM_TTS_MODEL) body.model = process.env.SARVAM_TTS_MODEL
  if (process.env.SARVAM_TTS_SPEAKER) body.speaker = process.env.SARVAM_TTS_SPEAKER

  const response = await fetch(`${BASE}/text-to-speech`, {
    method: 'POST',
    headers: { 'api-subscription-key': process.env.SARVAM_API_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20_000),
  })
  if (!response.ok) throw await failure(response)
  const data = await response.json()
  return Buffer.from((data.audios || []).join(''), 'base64')
}
