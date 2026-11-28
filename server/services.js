// One place that decides how each paid job is done:
//   1. with this copy's own key, counted against its spend limits, or
//   2. through the shared demo service, when this copy has no key, or
//   3. not at all: the caller then uses browser speech or the built-in rules.
// Every function takes the visitor (a network address) so limits can be per visitor.
import * as ai from './ai.js'
import * as speech from './speech.js'
import * as limits from './limits.js'
import { sharedUrl, sharedStatus, sharedCall } from './shared.js'

ai.onUsage((used) => limits.addSpend(limits.cost.llm(used)))

// code: 'off' (no key and no shared service), 'limit' (a spend limit was reached), 'failed'.
export class ServiceError extends Error {
  constructor(code, message) {
    super(message)
    this.code = code
  }
}

function guard(visitor) {
  const no = limits.refusal(visitor)
  if (no) throw new ServiceError('limit', no)
  limits.countCall(visitor)
}

async function viaShared(path, body, options) {
  try {
    return await sharedCall(path, body, options)
  } catch (error) {
    throw new ServiceError(error.status === 429 ? 'limit' : 'failed', error.message)
  }
}

const hasSpeechKey = () => speech.sarvamEnabled()
const hasAiKey = () => ai.aiEnabled()

// How speech and AI are available right now: 'key', 'shared' or null.
export async function availability() {
  // Switched off, or today's budget used up: say so up front, so screens fall back straight away.
  const blocked = Boolean(limits.refusal(''))
  const shared = sharedUrl() && (!hasSpeechKey() || !hasAiKey()) ? await sharedStatus() : { speech: false, ai: false }
  return {
    speech: hasSpeechKey() ? (blocked ? null : 'key') : shared.speech ? 'shared' : null,
    ai: hasAiKey() ? (blocked ? null : 'key') : shared.ai ? 'shared' : null,
  }
}

// What this copy can offer to others, for the shared status endpoint.
export function ownStatus(visitor) {
  const open = !limits.refusal(visitor)
  return { speech: hasSpeechKey() && open, ai: hasAiKey() && open }
}

// Short spoken lines repeat (the read-back question, the token line), so keep the last few.
const spoken = new Map()

export async function transcribe(visitor, audio, mimeType, lang, keyterms = []) {
  if (hasSpeechKey()) {
    guard(visitor)
    limits.addSpend(limits.cost.stt(audio.length))
    return speech.transcribe(audio, mimeType, lang, keyterms)
  }
  if (!sharedUrl()) throw new ServiceError('off', 'key not set')
  const kind = keyterms.length ? 'dictation' : 'intake'
  const response = await viaShared(`/api/shared/stt?lang=${lang === 'ta' ? 'ta' : 'en'}&kind=${kind}`, audio, { contentType: mimeType })
  return response.json()
}

export async function synthesise(visitor, text, lang) {
  const key = `${lang}:${text}`
  if (spoken.has(key)) return spoken.get(key)
  let audio
  if (hasSpeechKey()) {
    guard(visitor)
    limits.addSpend(limits.cost.tts(text.length))
    audio = await speech.synthesise(text, lang)
  } else {
    if (!sharedUrl()) throw new ServiceError('off', 'key not set')
    const response = await viaShared('/api/shared/tts', { text, lang })
    audio = Buffer.from(await response.arrayBuffer())
  }
  spoken.set(key, audio)
  if (spoken.size > 200) spoken.delete(spoken.keys().next().value)
  return audio
}

async function claude(visitor, path, input, direct) {
  if (hasAiKey()) {
    guard(visitor)
    try {
      return await direct(input)
    } catch (error) {
      throw new ServiceError('failed', ai.describeError(error))
    }
  }
  if (!sharedUrl()) throw new ServiceError('off', 'key not set')
  return (await viaShared(path, input)).json()
}

export const understand = (visitor, input) => claude(visitor, '/api/shared/understand', input, ai.understandIntake)
export const summarise = (visitor, intake) => claude(visitor, '/api/shared/summary', { intake }, ({ intake: i }) => ai.summariseIntake(i))
export const dictation = (visitor, text) => claude(visitor, '/api/shared/dictation', { text }, ({ text: t }) => ai.structureDictation(t))
export const translate = (visitor, text, lang) => claude(visitor, '/api/shared/translate', { text, lang }, ({ text: t, lang: l }) => ai.translateAdvice(t, l))
