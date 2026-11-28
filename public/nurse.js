// Nurse screen: open a token, speak the readings, check them, save.
import { api, h, $, icon, toast, topbar, renderQueue, renderAlerts, patientCard } from '/common.js'
import { pushToTalk, getConfig, MIC_ICON } from '/voice.js'

const FIELDS = [['bp', 'BP'], ['temp', 'Temperature'], ['pulse', 'Pulse'], ['spo2', 'SpO2 %'], ['weight', 'Weight kg']]
const state = { config: null, visits: [], selectedId: null, visit: null }

$('#top').replaceWith(topbar('/nurse'))

async function refresh() {
  const { visits, alerts } = await api('GET', '/api/queue')
  state.visits = visits
  renderQueue($('#queue'), visits, state.selectedId, select)
  renderAlerts($('#alerts'), alerts, refresh)
}

async function select(id) {
  state.selectedId = id
  state.visit = await api('GET', `/api/visits/${id}`)
  renderQueue($('#queue'), state.visits, id, select)
  $('#patient').replaceChildren(patientCard(state.visit, state.config))
  renderReadings()
  history.replaceState(null, '', `?id=${id}`)
}

function renderReadings() {
  const values = { bp: '', temp: '', pulse: '', spo2: '', weight: '', ...(state.visit.vitals || {}) }
  // Whether what is on screen has been saved, said in words and by colour.
  const saved = h('p', { role: 'status' })
  const status = (kind, text) => {
    saved.className = { ok: 'note ok', warn: 'note warn' }[kind] || 'muted small'
    saved.replaceChildren(kind === 'ok' ? icon('check') : '', text)
  }
  const inputs = Object.fromEntries(FIELDS.map(([key]) => [key, h('input', { value: values[key], inputmode: 'decimal', oninput: () => status('', 'Changed. Save to update the readings.') })]))
  const heard = h('p', { class: 'heard', 'aria-live': 'polite', 'data-placeholder': 'Say: "BP 130 over 85, temperature 100.2, weight 68"' })
  status('', state.visit.vitals ? 'These readings are saved.' : 'Not saved yet.')

  const talk = h('button', { type: 'button', class: 'ptt small' })
  talk.innerHTML = MIC_ICON
  talk.append(h('span', {}, 'Hold to speak'))

  async function fill(text) {
    heard.textContent = text
    if (!text.trim()) return
    const parsed = await api('POST', '/api/vitals/parse', { text })
    // Only fill what was heard this time, so a second attempt can fix one reading.
    for (const [key] of FIELDS) if (parsed[key]) inputs[key].value = parsed[key]
    status('', 'Check the readings, then save.')
  }

  async function save(event) {
    const body = Object.fromEntries(FIELDS.map(([key]) => [key, inputs[key].value.trim()]))
    if (!Object.values(body).some(Boolean)) return status('warn', 'There is nothing to save yet. Speak or type at least one reading.')
    const button = event.currentTarget
    button.disabled = true
    try {
      state.visit = await api('PUT', `/api/visits/${state.visit.id}/vitals`, body)
      $('#patient').replaceChildren(patientCard(state.visit, state.config))
      const time = new Date().toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })
      status('ok', `Saved at ${time}. The doctor can see these readings now.`)
      toast(`Readings saved for token ${state.visit.token}`)
    } catch (error) {
      status('warn', `Could not save: ${error.message}. Please try again.`)
    } finally {
      button.disabled = false
    }
  }

  $('#readings').replaceChildren(
    h('section', { class: 'card stack' },
      h('h2', {}, 'Readings'),
      h('div', { class: 'row', style: 'flex-wrap: nowrap; align-items: center;' }, talk, heard),
      h('div', { class: 'vitals' }, FIELDS.map(([key, label]) => h('label', {}, label, inputs[key]))),
      h('div', { class: 'row' },
        h('button', { type: 'button', class: 'primary', onclick: save }, 'Save readings'),
        h('a', { class: 'button', href: `/doctor?id=${state.visit.id}` }, 'Open this token on the doctor screen', icon('arrow')),
      ),
      saved,
    ),
  )

  pushToTalk(talk, {
    onInterim: (text) => { heard.textContent = text || 'Listening…' },
    onFinal: fill,
    onError: (code) => { heard.textContent = code === 'mic-blocked' ? 'The microphone is blocked. Type the readings instead.' : 'Voice is not available here. Type the readings instead.' },
  }, { lang: 'en', kind: 'vitals' })
}

state.config = await getConfig()
await refresh()
const wanted = new URLSearchParams(location.search).get('id')
if (wanted && state.visits.some((v) => v.id === wanted)) select(wanted)
setInterval(() => refresh().catch(() => {}), 4000)
