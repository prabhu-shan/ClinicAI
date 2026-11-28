// HTTP server: serves the screens and the JSON API behind them.
// Starts with no secret keys. Speech and AI come from this copy's own keys if it has them,
// else from the shared demo service if one is reachable, else from the browser's speech
// and the built-in rules (see services.js).
import express from 'express'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import * as store from './store.js'
import * as intake from './intake.js'
import { parseDictation, parseAddition, KNOWN_MEDICINES } from './dictation.js'
import { parseVitals } from './vitals.js'
import * as services from './services.js'
import { usage } from './limits.js'
import { sharedUrl } from './shared.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const PUBLIC_DIR = path.join(here, '..', 'public')
const AUDIO_DIR = path.join(PUBLIC_DIR, 'audio')
const CLINIC_NAME = process.env.CLINIC_NAME || 'Demo Clinic'
const PORT = Number(process.env.PORT) || 3000

const app = express()
// Behind a hosting provider's proxy, TRUST_PROXY=1 makes req.ip the visitor's own address,
// which the per-visitor limit needs.
if (process.env.TRUST_PROXY) app.set('trust proxy', Number(process.env.TRUST_PROXY) || process.env.TRUST_PROXY)
app.use(express.json({ limit: '200kb' }))

const visitor = (req) => req.ip || 'unknown'
const HTTP_STATUS = { off: 503, limit: 429, failed: 502 }
// Tell the browser why a paid service did not answer, so it can fall back.
function refuse(res, error) {
  const code = error instanceof services.ServiceError ? error.code : 'failed'
  res.status(HTTP_STATUS[code]).json({ error: code === 'off' ? 'key not set' : error.message, code })
}

// Pre-recorded question clips, if any have been added to public/audio (see scripts/generate-audio.js).
function recordedClips() {
  try {
    return Object.fromEntries(
      fs.readdirSync(AUDIO_DIR)
        .filter((f) => /\.(mp3|wav|m4a|ogg)$/.test(f))
        .map((f) => [f.replace(/\.[^.]+$/, ''), `/audio/${f}`]),
    )
  } catch {
    return {}
  }
}

app.get('/api/health', (req, res) => res.json({ ok: true }))

// ai and sarvam say whether the service can be used; aiVia and speechVia say how:
// 'key' (this copy's own key), 'shared' (the shared demo service) or null.
app.get('/api/config', async (req, res) => {
  const { ai, speech } = await services.availability()
  res.json({ clinicName: CLINIC_NAME, ai: Boolean(ai), sarvam: Boolean(speech), aiVia: ai, speechVia: speech, clips: recordedClips() })
})

// ---- Patient intake -------------------------------------------------------

function sessionOr404(req, res) {
  const session = intake.getSession(req.body?.sessionId)
  if (!session) res.status(404).json({ error: 'This intake has expired. Please start again.' })
  return session
}

app.post('/api/intake/start', (req, res) => {
  const session = intake.startSession(req.body?.lang)
  res.json({ sessionId: session.id, lang: session.lang, prompt: intake.currentPrompt(session) })
})

app.post('/api/intake/answer', async (req, res) => {
  const session = sessionOr404(req, res)
  if (!session) return
  const text = String(req.body?.text || '').slice(0, 800)

  // A longer reply is sorted by the AI first. If that is unavailable or slow,
  // the reply is taken as the answer to the question asked, exactly as without AI.
  let understood = null
  if (intake.wantsUnderstanding(session, text) && (await services.availability()).ai) {
    const field = session.redo ?? session.order[session.pos]
    const missing = session.order.filter((f) => !session.answers[f])
    try {
      understood = await services.understand(visitor(req), intake.understandingRequest(session.lang, field, text, missing))
    } catch (error) {
      console.warn('Intake understanding skipped:', error.message)
    }
  }
  const result = intake.answer(session, text, understood)
  res.json({ ...result, prompt: intake.currentPrompt(session) })
})

app.post('/api/intake/redo', (req, res) => {
  const session = sessionOr404(req, res)
  if (!session) return
  if (!intake.redo(session, req.body?.field)) return res.status(400).json({ error: 'Unknown question.' })
  res.json({ prompt: intake.currentPrompt(session) })
})

app.post('/api/intake/confirm', (req, res) => {
  const session = sessionOr404(req, res)
  if (!session) return
  const visit = store.createVisit(intake.buildVisit(session))
  intake.endSession(session.id)

  if (visit.urgent) store.addAlert(`Token ${visit.token} needs attention now: ${visit.urgentReasons.join(', ').toLowerCase()}`)

  // The English summary is an extra. The token is issued without waiting for it.
  services.availability().then(({ ai }) => {
    if (!ai) return
    return services.summarise(visitor(req), visit.intake).then((aiSummary) => store.updateVisit(visit.id, { aiSummary }))
  }).catch((error) => console.warn('AI summary skipped:', error.message))

  res.json({ id: visit.id, token: visit.token, urgent: visit.urgent, say: intake.tokenLine(visit.lang, visit.token, visit.urgent) })
})

// "Call the receptionist": a person is always one tap away.
app.post('/api/help', (req, res) => {
  const session = intake.getSession(req.body?.sessionId)
  store.addAlert('A patient at the intake screen is asking for help')
  res.json({ say: intake.LINES[session?.lang || req.body?.lang || 'en'].help })
})

// ---- Staff screens --------------------------------------------------------

app.get('/api/queue', (req, res) => {
  res.json({ visits: store.listQueue(), alerts: store.openAlerts() })
})

app.post('/api/alerts/:id/ack', (req, res) => {
  res.json({ ok: Boolean(store.ackAlert(req.params.id)) })
})

app.get('/api/visits/:id', (req, res) => {
  const visit = store.getVisit(req.params.id)
  if (!visit) return res.status(404).json({ error: 'Visit not found.' })
  res.json(visit)
})

// Nurse: parse spoken readings into a draft. Nothing is saved until the PUT below.
app.post('/api/vitals/parse', (req, res) => {
  res.json(parseVitals(req.body?.text))
})

app.put('/api/visits/:id/vitals', (req, res) => {
  const { bp = '', temp = '', weight = '', pulse = '', spo2 = '' } = req.body || {}
  const clean = (value) => String(value).slice(0, 20)
  const visit = store.updateVisit(req.params.id, {
    vitals: { bp: clean(bp), temp: clean(temp), weight: clean(weight), pulse: clean(pulse), spo2: clean(spo2), savedAt: new Date().toISOString() },
  })
  if (!visit) return res.status(404).json({ error: 'Visit not found.' })
  res.json(visit)
})

// Doctor: parse dictation into a draft prescription. Nothing is saved until the doctor confirms.
app.post('/api/dictation/parse', async (req, res) => {
  const text = String(req.body?.text || '').slice(0, 4000)
  // A few words such as "for five days" add to a line already on screen. The built-in rules read these.
  const addition = parseAddition(text)
  if (addition) return res.json({ diagnosis: '', medicines: [], advice: '', source: 'rules', addition })
  const rules = parseDictation(text)
  const { ai } = await services.availability()
  if (!ai || !text.trim()) return res.json({ ...rules, ai: ai ? 'not used' : 'not available' })
  try {
    res.json({ ...(await services.dictation(visitor(req), text)), ai: 'used', via: ai })
  } catch (error) {
    console.warn('AI dictation skipped:', error.message)
    res.json({ ...rules, ai: `unavailable: ${error.message}` })
  }
})

// Doctor: the advice in the patient's language, when the doctor switches it over.
// The doctor reads the result on screen before saving; nothing is translated on its own.
app.post('/api/advice/translate', async (req, res) => {
  const text = String(req.body?.text || '').trim().slice(0, 600)
  if (!text) return res.status(400).json({ error: 'There is no advice to translate yet.' })
  if (req.body?.lang !== 'ta') return res.status(400).json({ error: 'Only Tamil is available for now.' })
  try {
    res.json(await services.translate(visitor(req), text, 'ta'))
  } catch (error) {
    refuse(res, error)
  }
})

const FREQS = new Set(['', 'OD', '1-0-0', '0-1-0', '0-0-1', '1-0-1', '1-1-0', '0-1-1', '1-1-1', '1-1-1-1', 'SOS', 'WEEKLY'])

app.put('/api/visits/:id/prescription', (req, res) => {
  const body = req.body || {}
  const text = (value, max) => String(value ?? '').trim().slice(0, max)
  const listed = (Array.isArray(body.medicines) ? body.medicines : []).filter((m) => text(m?.name, 80))
  // The doctor confirms every medicine line on screen. A line without that is not saved.
  if (listed.some((m) => m.confirmed !== true)) {
    return res.status(400).json({ error: 'Each medicine line must be confirmed by the doctor before saving.' })
  }
  const medicines = listed
    .map((m) => ({
      name: text(m.name, 80),
      form: text(m.form, 20),
      strength: text(m.strength, 30),
      freq: FREQS.has(m.freq) ? m.freq : '',
      food: ['after', 'before'].includes(m.food) ? m.food : '',
      durationN: Number(m.durationN) > 0 ? Math.round(Number(m.durationN)) : null,
      durationUnit: ['day', 'week', 'month'].includes(m.durationUnit) ? m.durationUnit : 'day',
    }))
    .filter((m) => m.name)
    .slice(0, 20)

  const visit = store.updateVisit(req.params.id, {
    status: 'done',
    prescription: {
      diagnosis: text(body.diagnosis, 300),
      medicines,
      advice: text(body.advice, 600),
      // When the doctor switched the advice to the patient's language: which one, and the English it came from.
      adviceLang: body.adviceLang === 'ta' ? 'ta' : 'en',
      adviceEn: body.adviceLang === 'ta' ? text(body.adviceEn, 600) : '',
      heard: text(body.heard, 4000),
      confirmedAt: new Date().toISOString(),
    },
  })
  if (!visit) return res.status(404).json({ error: 'Visit not found.' })
  res.json(visit)
})

// A ready-made patient, so the doctor screen can be tried without doing an intake first.
app.post('/api/sample', (req, res) => {
  const session = intake.startSession('ta')
  for (const text of ['லட்சுமி', '52', 'மூன்று நாளா காய்ச்சல், தலை வலி', '3 நாட்கள்', 'இருமல் இருக்கு, சளி இல்லை', 'சர்க்கரை இருக்கு, metformin சாப்பிடுறேன்', 'இல்லை']) {
    intake.answer(session, text)
  }
  const visit = store.createVisit({ ...intake.buildVisit(session), sample: true })
  intake.endSession(session.id)
  res.json(visit)
})

// ---- Speech (Sarvam) ------------------------------------------------------

// A held-button clip is short. 3 MB is over a minute in every format a browser records.
const audioBody = express.raw({ type: () => true, limit: '3mb' })
const keytermsFor = (kind) => (kind === 'dictation' ? [...KNOWN_MEDICINES] : [])

app.post('/api/stt', audioBody, async (req, res) => {
  if (!Buffer.isBuffer(req.body) || !req.body.length) return res.status(400).json({ error: 'No audio received.' })
  try {
    const started = Date.now()
    const result = await services.transcribe(visitor(req), req.body, req.get('content-type') || 'audio/webm', req.query.lang, keytermsFor(req.query.kind))
    res.json({ ...result, ms: Date.now() - started })
  } catch (error) {
    refuse(res, error)
  }
})

app.post('/api/tts', async (req, res) => {
  const text = String(req.body?.text || '').trim().slice(0, 600)
  if (!text) return res.status(400).json({ error: 'No text to speak.' })
  try {
    res.type('audio/mpeg').send(await services.synthesise(visitor(req), text, req.body?.lang === 'ta' ? 'ta' : 'en'))
  } catch (error) {
    refuse(res, error)
  }
})

// ---- The shared demo service ----------------------------------------------
// Switched on with SHARE_KEYS=on, on the one copy that holds keys for everyone else.
// These are narrow jobs with fixed prompts and short inputs, not a general proxy:
// a caller can have a clip transcribed, a line spoken, or clinic text sorted, and nothing else.
// They only ever use this copy's own keys, and every call passes the spend limits.

if (process.env.SHARE_KEYS === 'on') {
  const short = (value, max) => String(value ?? '').slice(0, max)
  const own = (res, need) => {
    if (services.ownStatus('')[need]) return true
    res.status(503).json({ error: 'not available here', code: 'off' })
    return false
  }

  app.get('/api/shared/status', (req, res) => res.json(services.ownStatus(visitor(req))))

  app.post('/api/shared/stt', audioBody, async (req, res) => {
    if (!own(res, 'speech')) return
    if (!Buffer.isBuffer(req.body) || !req.body.length) return res.status(400).json({ error: 'No audio received.' })
    try {
      res.json(await services.transcribe(visitor(req), req.body, req.get('content-type') || 'audio/webm', req.query.lang === 'ta' ? 'ta' : 'en', keytermsFor(req.query.kind)))
    } catch (error) {
      refuse(res, error)
    }
  })

  app.post('/api/shared/tts', async (req, res) => {
    if (!own(res, 'speech')) return
    const text = short(req.body?.text, 400).trim()
    if (!text) return res.status(400).json({ error: 'No text to speak.' })
    try {
      res.type('audio/mpeg').send(await services.synthesise(visitor(req), text, req.body?.lang === 'ta' ? 'ta' : 'en'))
    } catch (error) {
      refuse(res, error)
    }
  })

  app.post('/api/shared/understand', async (req, res) => {
    if (!own(res, 'ai')) return
    const b = req.body || {}
    const input = intake.understandingRequest(b.lang, b.field, b.reply, Array.isArray(b.missing) ? b.missing : [])
    if (!input || !input.reply.trim()) return res.status(400).json({ error: 'Unknown question or empty reply.' })
    try {
      res.json(await services.understand(visitor(req), input))
    } catch (error) {
      refuse(res, error)
    }
  })

  app.post('/api/shared/summary', async (req, res) => {
    if (!own(res, 'ai')) return
    const i = req.body?.intake || {}
    const clean = {
      name: short(i.name, 120), ageText: short(i.ageText, 60), problem: short(i.problem, 800), duration: short(i.duration, 200),
      history: short(i.history, 600), allergy: short(i.allergy, 300), other: short(i.other, 800),
      followUps: (Array.isArray(i.followUps) ? i.followUps : []).slice(0, 4).map((f) => ({ question: short(f?.question, 200), answer: short(f?.answer, 400) })),
    }
    try {
      res.json(await services.summarise(visitor(req), clean))
    } catch (error) {
      refuse(res, error)
    }
  })

  app.post('/api/shared/translate', async (req, res) => {
    if (!own(res, 'ai')) return
    const text = short(req.body?.text, 600).trim()
    if (!text || req.body?.lang !== 'ta') return res.status(400).json({ error: 'Nothing to translate, or the language is not available.' })
    try {
      res.json(await services.translate(visitor(req), text, 'ta'))
    } catch (error) {
      refuse(res, error)
    }
  })

  app.post('/api/shared/dictation', async (req, res) => {
    if (!own(res, 'ai')) return
    const text = short(req.body?.text, 2000)
    if (!text.trim()) return res.status(400).json({ error: 'No dictation received.' })
    try {
      res.json(await services.dictation(visitor(req), text))
    } catch (error) {
      refuse(res, error)
    }
  })
}

// ---- Screens --------------------------------------------------------------

app.use(express.static(PUBLIC_DIR, { extensions: ['html'] }))

app.use((error, req, res, next) => {
  console.error(error)
  res.status(error.status || 500).json({ error: 'Something went wrong on the server.' })
})

// HOST=127.0.0.1 keeps the app reachable only through a web server on the same machine.
app.listen(PORT, process.env.HOST || undefined, async () => {
  const how = { key: 'on, with this copy\'s own key', shared: `on, through the shared demo service at ${sharedUrl()}` }
  const { ai, speech } = await services.availability()
  const { budgetRupees, off } = usage()
  console.log(`Nalam is running for ${CLINIC_NAME} at http://localhost:${PORT}`)
  console.log(`  AI (Claude):     ${how[ai] || 'not available, using the built-in rules'}`)
  console.log(`  Speech (Sarvam): ${how[speech] || 'not available, using the browser\'s built-in speech'}`)
  if (ai === 'key' || speech === 'key') console.log(`  Daily budget for paid calls: Rs ${budgetRupees}${off ? ' (paid services are switched off)' : ''}`)
  if (process.env.SHARE_KEYS === 'on') console.log('  Sharing these services with keyless copies at /api/shared')
})
