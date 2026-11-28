// Patient intake kiosk: asks each question aloud, listens while the button is held,
// reads the answers back, and issues a token once the patient confirms.
import { api, h, $ } from '/common.js'
import { pushToTalk, speak, stopSpeaking, getConfig, listenMode, getPref, setPref, MIC_ICON } from '/voice.js'

// On-screen labels. The spoken questions come from the server.
const UI = {
  en: {
    talk: 'Hold to talk', hint: 'Hold the button, speak, then let go.', listening: 'Listening…',
    type: 'Type instead', send: 'Send', help: 'Call the receptionist', restart: 'Start again',
    confirmTitle: 'Is this correct?', yes: 'Yes, correct', change: 'Change something',
    pick: 'Tap the one that is wrong, then say it again.',
    tokenLabel: 'Your token number', next: 'Next patient',
    micBlocked: 'The microphone is blocked. Allow it in the browser, or type your answer.',
    unsupported: 'This browser cannot listen. Please type your answer, or call the receptionist.',
    network: 'Could not reach the speech service. Please try again or type your answer.',
    noVoice: 'This device has no voice for this language, so the questions are shown but not spoken.',
    helpCalled: 'We have called the receptionist. Please wait a moment.',
    retry: 'Sorry, I did not catch that. Hold the button and speak.',
  },
  ta: {
    talk: 'அழுத்திப் பிடித்துப் பேசுங்கள்', hint: 'பொத்தானை அழுத்திப் பிடித்து, பேசி, பிறகு விடுங்கள்.', listening: 'கேட்கிறேன்…',
    type: 'தட்டச்சு செய்ய', send: 'அனுப்பு', help: 'உதவிக்கு ஊழியரை அழைக்க', restart: 'முதலிலிருந்து தொடங்க',
    confirmTitle: 'இது சரியா?', yes: 'ஆம், சரி', change: 'மாற்ற வேண்டும்',
    pick: 'தவறாக உள்ளதைத் தொட்டு, மீண்டும் சொல்லுங்கள்.',
    tokenLabel: 'உங்கள் டோக்கன் எண்', next: 'அடுத்த நோயாளி',
    micBlocked: 'மைக் தடுக்கப்பட்டுள்ளது. அனுமதி கொடுங்கள், அல்லது தட்டச்சு செய்யுங்கள்.',
    unsupported: 'இந்த உலாவியால் கேட்க முடியாது. தட்டச்சு செய்யுங்கள், அல்லது ஊழியரை அழையுங்கள்.',
    network: 'குரல் சேவையை அடைய முடியவில்லை. மீண்டும் முயற்சிக்கவும்.',
    noVoice: 'இந்தச் சாதனத்தில் தமிழ்க் குரல் இல்லை. கேள்விகள் திரையில் மட்டும் காட்டப்படும்.',
    helpCalled: 'ஊழியரை அழைத்துள்ளோம். சற்று காத்திருங்கள்.',
    retry: 'மன்னிக்கவும், கேட்கவில்லை. பொத்தானை அழுத்திப் பிடித்துக்கொண்டு பேசுங்கள்.',
  },
}

// Kiosk mode is for the real front desk: no links away from this screen.
// Open /intake?kiosk=1 once on the kiosk to switch it on, /intake?kiosk=0 to switch it off.
// Without it, a person trying the app out gets a way on to the nurse and doctor screens.
const kioskParam = new URLSearchParams(location.search).get('kiosk')
if (kioskParam !== null) setPref('kiosk', kioskParam === '1' ? '1' : '')
const KIOSK = getPref('kiosk') === '1'

const state = { lang: 'en', sessionId: null, prompt: null, misses: 0, resetTimer: null }
const t = () => UI[state.lang]
const screens = ['lang', 'ask', 'confirm', 'token']

function show(name) {
  for (const s of screens) $(`#screen-${s}`).hidden = s !== name
  $('#steps').hidden = name !== 'ask'
  $('#restart').hidden = name === 'lang'
  $('#all-screens').hidden = KIOSK
  if (name !== 'token') $('#review').hidden = true
}

function notice(text) {
  $('#notice').textContent = text || ''
  $('#notice').hidden = !text
}

// Speak a line. If the device has no voice for it, say so once; the text is on screen regardless.
async function say(text, clip) {
  const how = await speak(text, state.lang, { clip })
  if (how === 'none') notice(t().noVoice)
}

function applyLanguage() {
  document.documentElement.lang = state.lang
  for (const id of ['#talk', '#talk-confirm']) {
    $(id).innerHTML = MIC_ICON
    $(id).append(h('span', {}, t().talk))
  }
  $('#hint').textContent = t().hint
  $('#type-label').textContent = t().type
  $('#type-send').textContent = t().send
  $('#help-label').textContent = t().help
  $('#restart').textContent = t().restart
  $('#confirm-title').textContent = t().confirmTitle
  $('#yes').textContent = t().yes
  $('#change').textContent = t().change
  $('#token-label').textContent = t().tokenLabel
  $('#next-patient').textContent = t().next
}

function render(prompt) {
  state.prompt = prompt
  $('#heard').textContent = ''
  $('#heard-confirm').textContent = ''
  $('#type-input').value = ''

  if (prompt.kind === 'question') {
    show('ask')
    $('#question').textContent = prompt.say
    $('#steps').replaceChildren(...Array.from({ length: prompt.total }, (_, i) => h('i', { class: i < prompt.step ? 'on' : '' })))
    say(prompt.say, prompt.clip)
    return
  }

  show('confirm')
  $('#confirm-title').textContent = t().confirmTitle
  $('#readback').className = 'readback'
  $('#readback').replaceChildren(
    ...prompt.items.map((item) =>
      item.fixed
        ? h('div', { class: 'fixed' }, h('span', {}, h('b', {}, item.label), item.value))
        : h('button', { type: 'button', onclick: () => redo(item.field) }, h('span', {}, h('b', {}, item.label), item.value))),
  )
  say(prompt.say)
}

async function start(lang) {
  state.lang = lang
  state.misses = 0
  clearTimeout(state.resetTimer)
  notice('')
  applyLanguage()
  const { sessionId, prompt } = await api('POST', '/api/intake/start', { lang })
  state.sessionId = sessionId
  const mode = listenMode(await getConfig())
  if (mode === 'none') {
    notice(t().unsupported)
    $('.type-instead').open = true
  }
  render(prompt)
}

async function submit(text) {
  if (!state.sessionId) return
  if (!text.trim()) return missed()
  // Sorting a long answer can take a second or two. Show that the app is working, and
  // do not take another answer until this one is in.
  busy(true)
  try {
    const result = await api('POST', '/api/intake/answer', { sessionId: state.sessionId, text })
    state.misses = 0
    $('#help').classList.remove('nudge')
    if (result.confirmed) return confirm()
    if (result.wantsChange) return pickWhatToChange()
    render(result.prompt)
  } catch (error) {
    notice(error.message)
  } finally {
    busy(false)
  }
}

function busy(on) {
  document.body.classList.toggle('busy', on)
  for (const id of ['#talk', '#talk-confirm', '#type-send']) $(id).disabled = on
}

// Nothing was heard. Ask again, and after two misses point to the receptionist button.
function missed() {
  state.misses += 1
  $('#heard').textContent = ''
  $('#heard-confirm').textContent = ''
  say(t().retry, `${state.lang}-retry`)
  if (state.misses >= 2) $('#help').classList.add('nudge')
}

function pickWhatToChange() {
  stopSpeaking()
  $('#confirm-title').textContent = t().pick
  $('#readback').className = 'readback pick'
  $('#confirm-title').scrollIntoView({ block: 'start' })
}

async function redo(field) {
  const { prompt } = await api('POST', '/api/intake/redo', { sessionId: state.sessionId, field })
  render(prompt)
}

async function confirm() {
  const result = await api('POST', '/api/intake/confirm', { sessionId: state.sessionId })
  state.sessionId = null
  show('token')
  $('#token-number').textContent = result.token
  $('#token-number').classList.toggle('urgent', result.urgent)
  $('#ticket').classList.toggle('urgent', result.urgent)
  $('#token-line').textContent = result.say.replace(/^[^.]+\.\s*[^.]+\.\s*/, '')
  say(result.say)
  if (!KIOSK) {
    $('#review-line').textContent = `This patient is now token ${result.token} on the staff screens.`
    $('#review-nurse').href = `/nurse?id=${result.id}`
    $('#review-doctor').href = `/doctor?id=${result.id}`
    $('#review').hidden = false
  }
  // Free the kiosk for the next patient. An urgent token stays up until staff arrive,
  // and so does the token of someone trying the app out, so the links above are not lost.
  if (!result.urgent && KIOSK) state.resetTimer = setTimeout(reset, 30000)
}

function reset() {
  clearTimeout(state.resetTimer)
  stopSpeaking()
  state.sessionId = null
  notice('')
  $('#help').classList.remove('nudge')
  show('lang')
}

async function callForHelp() {
  const { say: line } = await api('POST', '/api/help', { sessionId: state.sessionId, lang: state.lang })
  notice(t().helpCalled)
  say(line, `${state.lang}-help`)
}

// ---- Wiring ---------------------------------------------------------------

applyLanguage()
show('lang')
getConfig().then((config) => { $('#clinic-name').textContent = config.clinicName })
for (const button of document.querySelectorAll('[data-lang]')) button.addEventListener('click', () => start(button.dataset.lang))

// The same hold-to-talk behaviour on the question screen and on the read-back (to say yes or no).
for (const [button, heard] of [['#talk', '#heard'], ['#talk-confirm', '#heard-confirm']]) {
  pushToTalk($(button), {
    onInterim: (text) => { $(heard).textContent = text || t().listening },
    onFinal: (text) => { $(heard).textContent = text; submit(text) },
    onError: (code) => notice(t()[{ 'mic-blocked': 'micBlocked', unsupported: 'unsupported' }[code] || 'network']),
  }, { lang: () => state.lang, kind: 'intake' })
}

$('#type-form').addEventListener('submit', (event) => {
  event.preventDefault()
  const text = $('#type-input').value
  $('#heard').textContent = text
  submit(text)
})

$('#yes').addEventListener('click', confirm)
$('#change').addEventListener('click', pickWhatToChange)
$('#help').addEventListener('click', callForHelp)
$('#restart').addEventListener('click', reset)
$('#next-patient').addEventListener('click', reset)
