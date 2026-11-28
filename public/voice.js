// Voice in and out for every screen: push-to-talk listening and speaking a line aloud.
//
// Listening: Sarvam through the server when it is available (this copy's own key or the
// shared demo service), else the browser's built-in speech recognition. If Sarvam stops
// answering, the next press uses the browser instead. The Speech test page can pin either one.
// Speaking: a pre-recorded clip if one exists, else Sarvam's voice, else the browser's voice.

const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition
const LOCALE = { ta: 'ta-IN', en: 'en-IN' }
const IS_ANDROID = /Android/i.test(navigator.userAgent)

export const MIC_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v4"/></svg>'

let configPromise = null
export function getConfig() {
  configPromise ??= fetch('/api/config').then((r) => r.json())
  return configPromise
}

export function getPref(key) {
  try { return localStorage.getItem(key) } catch { return null }
}
export function setPref(key, value) {
  try { localStorage.setItem(key, value) } catch { /* private window: the choice lasts for this page only */ }
}

export const browserCanListen = () => Boolean(Recognition)

// Set when the server could not transcribe or speak, so this page stops asking it.
let serverListeningDown = false
let serverVoiceDown = false

// 'browser', 'server' (Sarvam) or 'none' (typing only).
export function listenMode(config) {
  const server = config.sarvam && !serverListeningDown
  if (server && getPref('stt') !== 'browser') return 'server'
  if (Recognition) return 'browser'
  return server ? 'server' : 'none'
}

// Hold the button (or Space / Enter) to talk, release to finish.
// handlers: onInterim(text), onFinal(text, meta), onError(code)
// options.lang may be a function so the language can change between presses.
export function pushToTalk(button, handlers, options = {}) {
  let held = false
  let recogniser = null
  let finished = ''
  let latest = ''
  let recorder = null
  let mode = 'none'

  const lang = () => (typeof options.lang === 'function' ? options.lang() : options.lang) || 'en'
  const setHeld = (value) => {
    held = value
    button.classList.toggle('listening', value)
    button.setAttribute('aria-pressed', String(value))
  }

  function listenInBrowser() {
    recogniser = new Recognition()
    recogniser.lang = LOCALE[lang()]
    recogniser.interimResults = true
    // Android Chrome repeats earlier words in continuous mode, so take one phrase at a time there.
    recogniser.continuous = !IS_ANDROID
    latest = ''
    recogniser.onresult = (event) => {
      latest = Array.from(event.results).map((r) => r[0].transcript).join(' ').trim()
      handlers.onInterim?.(`${finished} ${latest}`.trim())
    }
    recogniser.onerror = (event) => {
      if (event.error === 'not-allowed' || event.error === 'service-not-allowed') handlers.onError?.('mic-blocked')
      else if (event.error === 'network') handlers.onError?.('network')
    }
    recogniser.onend = () => {
      finished = `${finished} ${latest}`.trim()
      latest = ''
      recogniser = null
      // Recognition can stop by itself during a pause. Keep going while the button is held.
      if (held) listenInBrowser()
      else handlers.onFinal?.(finished, { via: 'browser' })
    }
    try {
      recogniser.start()
    } catch {
      recogniser = null
    }
  }

  async function listenThroughServer() {
    let stream
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true })
    } catch {
      setHeld(false)
      handlers.onError?.('mic-blocked')
      return
    }
    const chunks = []
    recorder = new MediaRecorder(stream)
    recorder.ondataavailable = (event) => chunks.push(event.data)
    recorder.onstop = async () => {
      stream.getTracks().forEach((track) => track.stop())
      const type = recorder.mimeType || 'audio/webm'
      recorder = null
      handlers.onInterim?.('…')
      try {
        const query = new URLSearchParams({ lang: lang(), kind: options.kind || 'intake' })
        const response = await fetch(`/api/stt?${query}`, { method: 'POST', headers: { 'Content-Type': type }, body: new Blob(chunks, { type }) })
        const data = await response.json()
        if (!response.ok) throw new Error(data.error)
        handlers.onFinal?.(data.text.trim(), { via: 'sarvam', ms: data.ms })
      } catch (error) {
        // The clip is gone, so this try is lost; the next press listens in the browser instead.
        if (!options.mode && Recognition) serverListeningDown = true
        handlers.onError?.('server', error.message)
        handlers.onFinal?.('', { via: 'sarvam' })
      }
    }
    recorder.start()
    // The button may have been released while the microphone prompt was open.
    if (!held) recorder.stop()
  }

  async function start() {
    if (held || button.disabled) return
    stopSpeaking()
    const config = await getConfig()
    // options.mode forces one service, so the Speech test page can run both on the same words.
    if (options.mode === 'server' && !config.sarvam) return
    if (options.mode === 'browser' && !Recognition) return
    mode = options.mode || listenMode(config)
    if (mode === 'none') return handlers.onError?.('unsupported')
    setHeld(true)
    finished = ''
    handlers.onInterim?.('')
    if (mode === 'browser') listenInBrowser()
    else listenThroughServer()
  }

  function stop() {
    if (!held) return
    setHeld(false)
    if (mode === 'server') {
      // If the microphone prompt is still open, listenThroughServer stops itself once it resolves.
      if (recorder?.state === 'recording') recorder.stop()
    } else if (recogniser) {
      recogniser.stop()
    } else {
      handlers.onFinal?.(finished, { via: 'browser' })
    }
  }

  button.setAttribute('aria-pressed', 'false')
  button.addEventListener('pointerdown', (event) => {
    event.preventDefault()
    button.setPointerCapture?.(event.pointerId)
    start()
  })
  button.addEventListener('pointerup', stop)
  button.addEventListener('pointercancel', stop)
  button.addEventListener('contextmenu', (event) => event.preventDefault())
  button.addEventListener('keydown', (event) => {
    if ((event.key === ' ' || event.key === 'Enter') && !event.repeat) {
      event.preventDefault()
      start()
    }
  })
  button.addEventListener('keyup', (event) => {
    if (event.key === ' ' || event.key === 'Enter') stop()
  })
  button.addEventListener('blur', stop)
}

// ---- Speaking -------------------------------------------------------------

let playing = null

export function stopSpeaking() {
  window.speechSynthesis?.cancel()
  if (playing) {
    playing.pause()
    playing = null
  }
}

function play(url) {
  return new Promise((resolve) => {
    const audio = new Audio(url)
    playing = audio
    audio.onended = audio.onpause = () => resolve(true)
    audio.onerror = () => resolve(false)
    audio.play().catch(() => resolve(false))
  })
}

function browserVoices() {
  return new Promise((resolve) => {
    const synth = window.speechSynthesis
    if (!synth) return resolve([])
    const voices = synth.getVoices()
    if (voices.length) return resolve(voices)
    const timer = setTimeout(() => resolve(synth.getVoices()), 1000)
    synth.addEventListener('voiceschanged', () => { clearTimeout(timer); resolve(synth.getVoices()) }, { once: true })
  })
}

export async function browserVoiceFor(lang) {
  const voices = await browserVoices()
  const norm = (v) => v.lang.replace('_', '-').toLowerCase()
  return voices.find((v) => norm(v) === LOCALE[lang].toLowerCase()) || voices.find((v) => norm(v).startsWith(lang)) || null
}

async function speakInBrowser(text, lang) {
  const voice = await browserVoiceFor(lang)
  if (!voice) return false
  return new Promise((resolve) => {
    const utterance = new SpeechSynthesisUtterance(text)
    utterance.voice = voice
    utterance.lang = voice.lang
    utterance.rate = 0.95
    // Being cut off by the next line or by the talk button still counts as spoken.
    utterance.onend = utterance.onerror = () => resolve(true)
    window.speechSynthesis.speak(utterance)
  })
}

// Speak one line. Resolves to how it was spoken: 'clip', 'sarvam', 'browser',
// or 'none' when this device has no voice for the language (the text is always on screen too).
// options.via forces one path, for the Speech test page.
export async function speak(text, lang, options = {}) {
  stopSpeaking()
  const config = await getConfig()
  const want = options.via

  if (!want && options.clip && config.clips[options.clip]) {
    if (await play(config.clips[options.clip])) return 'clip'
  }
  if (config.sarvam && want !== 'browser' && (want === 'sarvam' || (getPref('tts') !== 'browser' && !serverVoiceDown))) {
    try {
      const response = await fetch('/api/tts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text, lang }) })
      if (!response.ok) serverVoiceDown = true
      if (response.ok) {
        const url = URL.createObjectURL(await response.blob())
        const ok = await play(url)
        URL.revokeObjectURL(url)
        if (ok) return 'sarvam'
      }
    } catch {
      // Fall through to the browser voice.
    }
    if (want === 'sarvam') return 'none'
  }
  return (await speakInBrowser(text, lang)) ? 'browser' : 'none'
}
