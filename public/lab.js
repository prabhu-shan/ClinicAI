// Speech test: hear the same words through both speech services, side by side.
import { h, $, topbar } from '/common.js'
import { pushToTalk, speak, getConfig, getPref, setPref, browserCanListen, browserVoiceFor, MIC_ICON } from '/voice.js'

$('#top').replaceWith(topbar('/lab'))
const config = await getConfig()
const lang = () => $('#lang').value

$('#talk').innerHTML = MIC_ICON
$('#talk').append(h('span', {}, 'Hold to talk'))
$('#sarvam-state').textContent = { key: '', shared: '(shared demo service)' }[config.speechVia] ?? '(not available)'

let row = null
let count = 0

// One table row per press. Each service fills in its own cell when it finishes.
function newRow() {
  count += 1
  row = {
    browser: h('td', { lang: lang() }, browserCanListen() ? 'Listening…' : 'This browser cannot listen.'),
    sarvam: h('td', { lang: lang() }, config.sarvam ? 'Listening…' : 'Not available. Add SARVAM_API_KEY to compare.'),
  }
  if (count === 1) $('#log').replaceChildren()
  $('#log').prepend(h('tr', {}, h('td', {}, count), row.browser, row.sarvam))
}

function listener(mode, cell) {
  const errors = { 'mic-blocked': 'The microphone is blocked.', network: 'Could not reach the speech service.' }
  return {
    onInterim: (text) => { if (text) row[cell].textContent = text },
    onFinal: (text, meta) => {
      row[cell].textContent = text || 'Nothing heard.'
      if (meta?.ms) row[cell].append(h('span', { class: 'muted small' }, ` (${(meta.ms / 1000).toFixed(1)} s)`))
    },
    onError: (code, detail) => { row[cell].textContent = detail || errors[code] || 'Not available.' },
  }
}

// Both listeners share the one button, so they hear exactly the same speech.
$('#talk').addEventListener('pointerdown', newRow, { capture: true })
$('#talk').addEventListener('keydown', (event) => { if ((event.key === ' ' || event.key === 'Enter') && !event.repeat) newRow() }, { capture: true })
pushToTalk($('#talk'), listener('browser', 'browser'), { lang, mode: 'browser' })
pushToTalk($('#talk'), listener('server', 'sarvam'), { lang, mode: 'server', kind: 'intake' })

// ---- Choices saved for the other screens ----------------------------------

function radios(name, current) {
  for (const input of document.querySelectorAll(`input[name="${name}"]`)) {
    if (input.value === 'server' && !config.sarvam) input.disabled = true
    input.checked = input.value === current
    input.addEventListener('change', () => setPref(name, input.value))
  }
}
radios('stt', config.sarvam && getPref('stt') !== 'browser' ? 'server' : 'browser')
radios('tts', !config.sarvam || getPref('tts') === 'browser' ? 'browser' : 'server')

const clips = Object.keys(config.clips).length
$('#clip-note').textContent = clips
  ? `${clips} pre-recorded question clips are installed and are played first.`
  : 'No pre-recorded question clips are installed. See the README to record or generate them.'

// ---- Speaking -------------------------------------------------------------

async function play(via) {
  const status = $('#voice-status')
  const text = $('#line').value.trim()
  if (!text) return
  if (via === 'sarvam' && !config.sarvam) {
    status.textContent = 'Sarvam voice: not available.'
    return
  }
  if (via === 'browser' && !(await browserVoiceFor(lang()))) {
    status.textContent = `This device has no built-in ${lang() === 'ta' ? 'Tamil' : 'English'} voice.`
    return
  }
  status.textContent = 'Speaking…'
  const how = await speak(text, lang(), { via })
  status.textContent = how === 'none' ? 'Could not speak this line.' : `Spoken with the ${how} voice.`
}
$('#play-browser').addEventListener('click', () => play('browser'))
$('#play-sarvam').addEventListener('click', () => play('sarvam'))
