// Records the demo video by driving the real app in a browser.
//
//   node record.js            (from the demo folder; needs ../.env with both keys, and ffmpeg)
//   node build.js             (turns the captured frames and sound cues into out/nalam-demo.mp4)
//
// What is real: a fresh copy of the app is started, and every screen, answer, summary,
// medicine line and prescription in the video is what that copy produced during the run.
// What is staged: the pointer is moved by this script, and each spoken clip (demo/voice or
// demo/voice-draft) is sent to the app's speech service in place of the microphone, at the
// moment the talk button is released. The frame, captions and camera moves come from stage.html.
import { spawn, execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { LINES, VOICES, ANSWER_FOR } from './lines.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.join(here, '..')
const out = path.join(here, 'out')
const PORT = 3214
const ORIGIN = `http://localhost:${PORT}`
const SHOWN = 'localhost:3000' // the address a person running it would see
const UNTIL = Number(process.argv.find((a) => a.startsWith('--until='))?.split('=')[1]) || 99

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// ---- Clips ----------------------------------------------------------------

function clip(code) {
  for (const dir of ['voice', 'voice-draft']) {
    const file = path.join(here, dir, `${code}.mp3`)
    if (fs.existsSync(file)) return file
  }
  throw new Error(`No clip for ${code}. Run: node --env-file=../.env voices.js`)
}
const lengths = new Map()
function seconds(file) {
  if (!lengths.has(file)) lengths.set(file, Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]).toString()))
  return lengths.get(file)
}
// The speech service gets the clip as a plain WAV file.
function wav(code) {
  const file = path.join(out, 'wav', `${code}.wav`)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  execFileSync('ffmpeg', ['-y', '-v', 'error', '-i', clip(code), '-ac', '1', '-ar', '16000', file])
  return fs.readFileSync(file)
}

// ---- A fresh copy of the app ---------------------------------------------

fs.rmSync(out, { recursive: true, force: true })
fs.mkdirSync(path.join(out, 'frames'), { recursive: true })
fs.mkdirSync(path.join(out, 'app-audio'), { recursive: true })

const server = spawn('node', ['--env-file=.env', 'server/index.js'], {
  cwd: root,
  env: { ...process.env, PORT: String(PORT), DATA_DIR: path.join(out, 'data'), CLINIC_NAME: 'Nalam Clinic, Coimbatore', SHARE_KEYS: 'off', SHARED_AI_URL: 'off' },
  stdio: ['ignore', 'pipe', 'pipe'],
})
const serverLog = fs.createWriteStream(path.join(out, 'server.log'))
server.stdout.pipe(serverLog)
server.stderr.pipe(serverLog)
const stopServer = () => { try { server.kill() } catch { /* already gone */ } }
process.on('exit', stopServer)

const api = async (method, url, body) => {
  const response = await fetch(`${ORIGIN}${url}`, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })
  if (!response.ok) throw new Error(`${method} ${url}: ${response.status}`)
  return response.json()
}
for (let i = 0; ; i += 1) {
  try { await api('GET', '/api/health'); break } catch { if (i > 40) throw new Error('The app did not start. See demo/out/server.log'); await sleep(250) }
}
const config = await api('GET', '/api/config')
if (!config.ai || !config.sarvam) throw new Error('The demo needs both keys in ../.env (speech and AI are not both on).')

// Other patients, entered through the same intake the kiosk uses, by typing.
async function typedIntake(lang, answers) {
  let { sessionId, prompt } = await api('POST', '/api/intake/start', { lang })
  for (let i = 0; i < 12 && prompt.kind === 'question'; i += 1) {
    const field = prompt.clip.replace(/^[a-z]+-/, '')
    prompt = (await api('POST', '/api/intake/answer', { sessionId, text: answers[field] ?? (lang === 'ta' ? 'இல்லை' : 'No') })).prompt
  }
  return api('POST', '/api/intake/confirm', { sessionId })
}
await typedIntake('ta', { name: 'முருகன்', age: '61', problem: 'முழங்கால் வலி', duration: 'ஒரு வாரம்', fu_pain: 'வலது முழங்கால்', history: 'இரத்த அழுத்தம் இருக்கு' })
await typedIntake('en', { name: 'Fathima', age: '34', problem: 'Cough and cold', duration: '4 days', fu_cough: 'Slight fever' })
await typedIntake('ta', { name: 'கார்த்திக்', age: '27', problem: 'தலை வலி', duration: 'நேற்றிலிருந்து', fu_pain: 'நெற்றியில்' })

// ---- The recording browser -----------------------------------------------

const browser = await chromium.launch({
  args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required', '--hide-scrollbars', '--force-device-scale-factor=1'],
})
const context = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1, locale: 'en-IN', timezoneId: 'Asia/Kolkata', permissions: ['microphone', 'clipboard-read', 'clipboard-write'] })

// Sound the app plays (its question clips and spoken lines) is not heard in a headless
// browser, so note when each one starts and stops, and keep its bytes for the soundtrack.
const cues = []
const playing = new Map()
// While a stretch is shown shortened, the app's and the patient's voices are left out of the soundtrack.
let muted = false
let lastSpoken = Promise.resolve(null)
let spokenCount = 0
await context.exposeBinding('__audio', async (source, event) => {
  const at = Date.now()
  if (event.ev === 'start') {
    let file = null
    if (event.src.includes('/audio/')) file = path.join(root, 'public', new URL(event.src).pathname)
    else if (event.src.startsWith('blob:')) file = await lastSpoken
    if (!file) return
    const cue = { kind: 'app', file, at, mute: muted }
    cues.push(cue)
    playing.set(event.id, cue)
  } else if (playing.has(event.id)) {
    playing.get(event.id).until = at
    playing.delete(event.id)
  }
})
await context.addInitScript(() => {
  // The headless browser's own recorder can take many seconds to hand over a clip.
  // Nothing it records is used (the spoken clip is sent instead), so stand in for it.
  if (window !== window.top) {
    navigator.mediaDevices.getUserMedia = async () => ({ getTracks: () => [{ stop() {} }] })
    window.MediaRecorder = class {
      constructor() { this.state = 'inactive'; this.mimeType = 'audio/webm' }
      start() { this.state = 'recording' }
      stop() {
        this.state = 'inactive'
        this.ondataavailable?.({ data: new Blob(['clip'], { type: this.mimeType }) })
        setTimeout(() => this.onstop?.(), 120)
      }
    }
  }
  let count = 0
  const play = HTMLMediaElement.prototype.play
  HTMLMediaElement.prototype.play = function () {
    if (!this.__id) {
      this.__id = `a${(count += 1)}-${Math.random().toString(36).slice(2, 7)}`
      this.addEventListener('playing', () => window.__audio?.({ ev: 'start', id: this.__id, src: this.currentSrc || this.src }))
      for (const ev of ['ended', 'pause']) this.addEventListener(ev, () => window.__audio?.({ ev: 'end', id: this.__id }))
    }
    return play.apply(this, arguments)
  }
})

const page = await context.newPage()
page.on('response', (response) => {
  if (!response.url().includes('/api/tts') || !response.ok()) return
  const file = path.join(out, 'app-audio', `spoken-${(spokenCount += 1)}.mp3`)
  // Ask the app for the same line again (it keeps recent lines, so nothing is generated twice).
  lastSpoken = fetch(`${ORIGIN}/api/tts`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: response.request().postData() })
    .then(async (again) => { fs.writeFileSync(file, Buffer.from(await again.arrayBuffer())); return file })
    .catch(() => null)
})
page.on('pageerror', (error) => console.warn('  page error:', error.message))

// The clip being spoken goes to the speech service in place of the microphone recording.
let micClip = null
await context.route('**/api/stt*', async (route) => {
  const headers = { ...route.request().headers(), 'content-type': 'audio/wav' }
  delete headers['content-length']
  await route.continue({ postData: wav(micClip), headers })
})
await context.route(`${ORIGIN}/__stage`, (route) => route.fulfill({ contentType: 'text/html; charset=utf-8', body: fs.readFileSync(path.join(here, 'stage.html')) }))

await page.goto(`${ORIGIN}/__stage`)
const stage = (fn, ...args) => page.evaluate(([fn, args]) => window.stage[fn](...args), [fn, args])
const app = page.frameLocator('#app')
const frame = () => page.frame({ name: 'app' })

// ---- Capturing frames -----------------------------------------------------

const cdp = await context.newCDPSession(page)
const frames = []
let lastFrame = 0
cdp.on('Page.screencastFrame', ({ data, metadata, sessionId }) => {
  cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {})
  const at = metadata.timestamp * 1000
  if (at - lastFrame < 30) return
  lastFrame = at
  const name = `${String(frames.length).padStart(6, '0')}.jpg`
  fs.writeFileSync(path.join(out, 'frames', name), Buffer.from(data, 'base64'))
  frames.push({ name, at })
})

// ---- Things a scene can do ------------------------------------------------

const marks = []
const mark = (name) => { marks.push({ name, at: Date.now() }); console.log(`  ${name}`) }

async function go(pathname) {
  await frame().goto(`${ORIGIN}${pathname}`, { waitUntil: 'load' })
}
async function device(kind, pathname) {
  await stage('device', kind, kind === 'desktop' ? `${SHOWN}${pathname.split('?')[0]}` : '')
  await go(pathname)
  await sleep(250)
  await stage('show')
  await sleep(380)
}

const json = (part, method) => page.waitForResponse((r) => r.url().includes(part) && (!method || r.request().method() === method), { timeout: 60_000 }).then((r) => r.json())

async function quiet(max = 15_000) {
  const start = Date.now()
  await sleep(250)
  while (playing.size && Date.now() - start < max) await sleep(80)
}

// Scroll the app smoothly so that an element sits a given way down its window.
async function scrollTo(selector, block = 0.3, ms = 900) {
  await frame().evaluate(async ([selector, block, ms]) => {
    const el = document.querySelector(selector)
    if (!el) return
    const page = document.scrollingElement
    const target = Math.max(0, Math.min(page.scrollHeight - innerHeight, page.scrollTop + el.getBoundingClientRect().top - innerHeight * block))
    const from = page.scrollTop
    if (Math.abs(target - from) < 4) return
    const t0 = performance.now()
    await new Promise((done) => {
      const tick = (now) => {
        const p = Math.min(1, (now - t0) / ms)
        const eased = p < 0.5 ? 2 * p * p : 1 - (-2 * p + 2) ** 2 / 2
        page.scrollTop = from + (target - from) * eased
        if (p < 1) requestAnimationFrame(tick)
        else done()
      }
      requestAnimationFrame(tick)
    })
  }, [selector, block, ms])
}
// Scroll to an element, then bring the camera in on it.
async function look(selector, z = 1.2, block = 0.3, dy = 0) {
  await scrollTo(selector, block)
  await stage('camera', selector, z, 900, dy)
  await sleep(950)
}
const wide = async () => { await stage('camera', null, 1, 800); await sleep(820) }

async function point(selector, ms = 520) {
  const target = app.locator(selector).first()
  await target.waitFor({ state: 'visible', timeout: 30_000 })
  const centre = async () => { const box = await target.boundingBox(); return { x: box.x + box.width / 2, y: box.y + box.height / 2 } }
  let at = await centre()
  await stage('cursor', at.x, at.y, ms)
  await sleep(ms + 60)
  // The page may have shifted while the pointer travelled (a note appearing, a list refreshing).
  const now = await centre()
  if (Math.hypot(now.x - at.x, now.y - at.y) > 4) {
    at = now
    await stage('cursor', at.x, at.y, 160)
    await sleep(200)
  }
  await page.mouse.move(at.x, at.y)
}
// Bring a control into the app's window if a long question has pushed it below the edge.
async function reveal(selector) {
  const below = await frame().evaluate((sel) => { const el = document.querySelector(sel); return Boolean(el) && el.getBoundingClientRect().bottom > innerHeight - 16 }, selector).catch(() => false)
  if (below) await scrollTo(selector, 0.5, 300)
}
async function click(selector, hold = null) {
  await reveal(selector)
  await point(selector)
  await stage('press', true, Boolean(hold))
  await page.mouse.down()
  if (hold) await hold()
  else await sleep(110)
  await page.mouse.up()
  await stage('press', false)
}

// Only whoever put the latest caption up may take it down.
let captionNo = 0
async function caption(...args) {
  captionNo += 1
  await stage('caption', ...args)
  return captionNo
}
const hushIf = (mine) => (mine === captionNo ? stage('hush').catch(() => {}) : null)

const say = (kind, code) => cues.push({ kind, file: clip(code), at: Date.now(), code, mute: muted && kind !== 'narration' })

// The narrator: sound cue plus captions, one sentence at a time.
function narrate(code) {
  const ms = seconds(clip(code)) * 1000
  say('narration', code)
  const sentences = LINES[code].text.match(/[^.!?]+[.!?]+/g).map((s) => s.trim())
  const total = sentences.join('').length
  return (async () => {
    let mine = 0
    for (const sentence of sentences) {
      mine = await caption('', sentence)
      await sleep(ms * sentence.length / total)
    }
    await hushIf(mine)
  })()
}

// Hold a talk button while a person's clip is spoken. The clip is what the app transcribes.
async function talk(selector, code) {
  const line = LINES[code]
  const voice = VOICES[line.voice]
  micClip = code
  let mine = 0
  await click(selector, async () => {
    await sleep(380)
    say('voice', code)
    mine = await caption(voice.label, line.text, line.sub || '', voice.lang)
    await sleep(seconds(clip(code)) * 1000 + 320)
  })
  setTimeout(() => hushIf(mine), 1300)
}

// The same, shown shortened: a brief press, the words as a caption, no waiting for the voice.
async function quickTalk(selector, code) {
  const line = LINES[code]
  const voice = VOICES[line.voice]
  micClip = code
  let mine = 0
  await click(selector, async () => {
    mine = await caption(voice.label, line.text, line.sub || '', voice.lang)
    await sleep(600)
  })
  setTimeout(() => hushIf(mine), 1200)
}

// ---- The run --------------------------------------------------------------

let visit = null
const scenes = [
  // Who she is, and what her visit is like today.
  async function story() {
    await stage('story', 'open')
    await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 92, everyNthFrame: 1 })
    await sleep(900)
    const n1 = narrate('N1')
    await sleep(seconds(clip('N1')) * 1000 * 0.36)
    for (const i of [1, 2, 3]) { await stage('story', i); await sleep(1000) }
    await n1
    await sleep(250)
    const n2 = narrate('N2')
    await sleep(500)
    await stage('story', 'once')
    await n2
    await sleep(500)
    await stage('clear')
  },

  async function frontDesk() {
    await stage('journey', 1)
    await device('tablet', '/intake?kiosk=1')
    await sleep(300)
    const started = json('/api/intake/start')
    await click('.lang-card[data-lang="ta"]')
    let prompt = (await started).prompt

    // The first question is on screen. Before she answers: how the button works.
    await quiet()
    const n3 = narrate('N3')
    await stage('camera', '#talk', 1.22, 1000)
    await sleep(1000)
    await point('#talk', 800)
    await n3
    await wide()

    // One question, one answer. The first three in full, the rest shown shortened.
    let asked = 0
    let narration = Promise.resolve()
    while (prompt.kind === 'question') {
      const field = prompt.clip.replace(/^[a-z]+-/, '')
      const answered = json('/api/intake/answer')
      if (asked < 3) {
        await quiet()
        await sleep(250)
        await talk('#talk', ANSWER_FOR[field])
      } else {
        if (asked === 3) {
          muted = true
          await stage('badge', '▸▸ shortened')
          narration = narrate('N4')
        }
        await sleep(350)
        await quickTalk('#talk', ANSWER_FOR[field])
      }
      mark(`answered "${field}"`)
      asked += 1
      prompt = (await answered).prompt
    }
    await narration
    muted = false
    await stage('badge', '')

    // The read-back. Let it be heard for a few seconds, then she says yes.
    await app.locator('#screen-confirm').waitFor({ state: 'visible' })
    mark('read-back')
    await sleep(2800)
    const answered = json('/api/intake/answer')
    const confirmed = json('/api/intake/confirm')
    await talk('#talk-confirm', 'P_yes')
    if (!(await answered).confirmed) await click('#yes')
    visit = await confirmed
    mark(`token ${visit.token}`)
    await app.locator('#screen-token').waitFor({ state: 'visible' })
    await sleep(500)
    const n5 = narrate('N5')
    await stage('camera', '#ticket', 1.18, 1100)
    await n5
    await sleep(300)
    await wide()

    // Help is one tap away. Meanwhile another patient mentions chest pain (typed through the same intake).
    const urgent = typedIntake('en', { name: 'Ravi Kumar', age: '58', problem: 'Chest pain and sweating', duration: 'Since this morning', fu_pain: 'Left side of the chest', history: 'Blood pressure' })
    const n6 = narrate('N6')
    await click('#help')
    mark('receptionist called')
    await sleep(900)
    await urgent
    await stage('journey', 2)
    await device('desktop', '/nurse')
    await app.locator('#alerts > *').first().waitFor({ state: 'visible', timeout: 15_000 })
    await stage('camera', '#alerts', 1.15, 900)
    await n6
    await sleep(300)
    // The nurse takes note of both alerts.
    for (let i = 0; i < 4 && (await app.locator('#alerts button').count()); i += 1) {
      await click('#alerts button')
      await sleep(300)
    }
    await wide()
  },

  async function nurse() {
    const n = narrate('N7')
    await stage('note', 'Nothing is asked twice')
    await click(`#queue button:has(.tok:text-is("${visit.token}"))`)
    await app.locator('#readings .ptt').waitFor({ state: 'visible' })
    await sleep(200)
    await look('#patient', 1.15, 0.16)
    await n
    await look('#readings', 1.22, 0.42)
    const parsed = json('/api/vitals/parse')
    await talk('#readings .ptt', 'S1')
    await parsed
    await sleep(800)
    await click('#readings button.primary')
    mark('readings saved')
    await sleep(1500)
    await stage('note', '')
  },

  async function doctor() {
    // The English summary is written in the background after the token is issued.
    for (let i = 0; i < 60 && !(await api('GET', `/api/visits/${visit.id}`)).aiSummary; i += 1) await sleep(500)
    await stage('journey', 3)
    await device('desktop', '/doctor')
    const n = narrate('N8')
    await stage('note', 'No starting from zero')
    await click(`#queue button:has(.tok:text-is("${visit.token}"))`)
    await app.locator('#patient .patient-head').waitFor({ state: 'visible' })
    await sleep(300)
    await stage('camera', '#patient', 1.2, 1000)
    await n
    await sleep(500)

    await stage('note', 'A prescription by voice')
    await look('#rx', 1.15, 0.14)
    const parsed = json('/api/dictation/parse')
    await talk('#rx .ptt', 'D1')
    mark('dictation sent')
    await parsed
    mark('medicine lines shown')
    await sleep(500)

    const n9 = narrate('N9')
    await look('#meds', 1.15, 0.16)
    await sleep(900)
    const lines = await app.locator('#meds .med').count()
    for (let i = 1; i <= lines; i += 1) {
      await look(`#meds .med:nth-child(${i})`, 1.2, 0.2)
      await click(`#meds .med:nth-child(${i}) .confirm`)
      await sleep(500)
    }
    await n9
    await look('.row:has(#confirm-count)', 1.2, 0.6)
    const saved = json('/prescription', 'PUT')
    await click('.row:has(#confirm-count) button.primary')
    await saved
    mark('prescription saved')
    await sleep(500)
    await wide()
    await scrollTo('#rx', 0.14, 700)
    await sleep(600)
  },

  async function prescription() {
    const text = await frame().evaluate(async (id) => {
      const { shareText } = await import('/rx-text.js')
      const [v, c] = await Promise.all([fetch(`/api/visits/${id}`).then((r) => r.json()), fetch('/api/config').then((r) => r.json())])
      return shareText(v, c.clinicName)
    }, visit.id)
    await click('#rx a[href^="/rx?id="]')
    const there = () => frame().url().includes('/rx?id=')
    for (let i = 0; i < 20 && !there(); i += 1) await sleep(100)
    if (!there()) await app.locator('#rx a[href^="/rx?id="]').click()
    await frame().waitForURL('**/rx?id=*')
    await app.locator('#sheet .rx-list').waitFor({ state: 'visible' })
    await stage('journey', 4)
    await stage('address', `${SHOWN}/rx`)
    await stage('note', 'Clear for the patient and the pharmacist')
    await sleep(500)
    const n = narrate('N10')
    await look('.rx-list', 1.25, 0.22)
    await sleep(3600)
    await wide()
    await scrollTo('body', 0, 600)
    await click('#copy')
    await stage('phone', text)
    await n
    await sleep(1300)
  },

  async function close() {
    await stage('cursor', 2050, 1150, 500)
    const n = narrate('N11')
    await sleep(1500)
    await stage('note', '')
    await stage('end', 'docker compose up --build  ·  no keys needed')
    await n
    await sleep(2600)
  },
]

let failed = null
try {
  for (const [i, scene] of scenes.entries()) {
    if (i + 1 > UNTIL) break
    console.log(`Scene ${i + 1}: ${scene.name}`)
    marks.push({ name: `scene ${scene.name}`, at: Date.now(), scene: true })
    await scene()
  }
} catch (error) {
  failed = error
  console.error('Stopped:', error.message)
  await page.screenshot({ path: path.join(out, 'failed.png') }).catch(() => {})
}

await sleep(200)
await cdp.send('Page.stopScreencast').catch(() => {})
const endedAt = Date.now()
await browser.close()
stopServer()

fs.writeFileSync(path.join(out, 'run.json'), JSON.stringify({ frames, cues, marks, endedAt, failed: failed?.message || null }, null, 1))
if (frames.length) {
  const t0 = frames[0].at
  const stamp = (at) => { const s = Math.max(0, (at - t0) / 1000); return `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}` }
  console.log(`\n${frames.length} frames, ${stamp(endedAt)} long`)
  for (const m of marks) console.log(`${m.scene ? '' : '    '}${stamp(m.at)}  ${m.name}`)
}
process.exit(failed ? 1 : 0)
