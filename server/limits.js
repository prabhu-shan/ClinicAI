// Spend limits for the paid services (Sarvam speech and Claude).
// A copy of this app that holds keys can be reached by anyone who has its address,
// so every paid call is counted here first. When a limit is reached the call is
// refused and the caller falls back to browser speech and the built-in rules.
import fs from 'node:fs'
import path from 'node:path'

const DATA_DIR = process.env.DATA_DIR || path.resolve('data')
const FILE = path.join(DATA_DIR, 'usage.json')
const TIME_ZONE = process.env.CLINIC_TZ || 'Asia/Kolkata'

function setting(name, fallback) {
  const raw = process.env[name]
  const n = Number(raw)
  return raw !== undefined && raw !== '' && Number.isFinite(n) && n >= 0 ? n : fallback
}

export const limitConfig = () => ({
  // PAID_SERVICES=off is the kill switch: no paid call is made at all.
  off: process.env.PAID_SERVICES === 'off',
  dailyPaise: setting('DAILY_BUDGET_RUPEES', 100) * 100,
  // Paid calls one visitor (one network address) may make in a day. 0 = no limit.
  visitorCalls: setting('VISITOR_DAILY_CALLS', 300),
})

// Estimates only, from the public price lists read on 27 Nov 2026. The providers' own
// dashboards are the real bill; these numbers exist to stop a runaway day.
const STT_PAISE_PER_MINUTE = setting('STT_PAISE_PER_MINUTE', 49)
const TTS_PAISE_PER_1000_CHARS = setting('TTS_PAISE_PER_1000_CHARS', 300)
const RUPEES_PER_DOLLAR = setting('RUPEES_PER_DOLLAR', 90)
// US dollars per million tokens: [input, output].
const MODEL_PRICES = [[/haiku/, [0.1, 0.5]], [/sonnet/, [3, 15]], [/./, [4, 20]]]

export const cost = {
  // The clip's length is not known without decoding it, so it is estimated from its size
  // at a typical speech bitrate. This errs on the high side for other formats.
  stt: (bytes) => Math.max(1, Math.ceil((bytes / 4000 / 60) * STT_PAISE_PER_MINUTE)),
  tts: (chars) => Math.max(1, Math.ceil((chars / 1000) * TTS_PAISE_PER_1000_CHARS)),
  llm: ({ model, input, output }) => {
    const [inPrice, outPrice] = MODEL_PRICES.find(([pattern]) => pattern.test(model))[1]
    return ((input * inPrice + output * outPrice) / 1e6) * RUPEES_PER_DOLLAR * 100
  },
}

let state = { day: '', spentPaise: 0, calls: 0, visitors: {} }
try {
  state = { ...state, ...JSON.parse(fs.readFileSync(FILE, 'utf8')) }
} catch {
  // First run: nothing spent yet.
}

function today() {
  return new Date().toLocaleDateString('en-CA', { timeZone: TIME_ZONE })
}

function current() {
  if (state.day !== today()) state = { day: today(), spentPaise: 0, calls: 0, visitors: {} }
  return state
}

let saveTimer = null
function save() {
  // Many calls arrive close together during one visit; one write a second is enough.
  saveTimer ??= setTimeout(() => {
    saveTimer = null
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true })
      fs.writeFileSync(FILE, JSON.stringify(state))
    } catch (error) {
      console.warn('Could not save usage:', error.message)
    }
  }, 1000).unref()
}

// Why a paid call may not be made right now, or null if it may.
export function refusal(visitor) {
  const config = limitConfig()
  const s = current()
  if (config.off) return 'paid services are switched off'
  if (s.spentPaise >= config.dailyPaise) return "today's budget for the AI services is used up"
  if (config.visitorCalls && (s.visitors[visitor] || 0) >= config.visitorCalls) return "this device has reached today's limit"
  return null
}

export function countCall(visitor) {
  const s = current()
  s.calls += 1
  s.visitors[visitor] = (s.visitors[visitor] || 0) + 1
  save()
}

export function addSpend(paise) {
  current().spentPaise += paise
  save()
}

export function usage() {
  const s = current()
  const config = limitConfig()
  return { day: s.day, calls: s.calls, visitors: Object.keys(s.visitors).length, spentRupees: Math.round(s.spentPaise) / 100, budgetRupees: config.dailyPaise / 100, off: config.off }
}

// For tests.
export function resetUsage() {
  state = { day: today(), spentPaise: 0, calls: 0, visitors: {} }
}
