// Doctor screen: read what the patient said, dictate the diagnosis and medicines,
// check what the app heard, then confirm. Nothing is saved before the doctor confirms.
import { api, h, $, icon, toast, topbar, renderQueue, renderAlerts, patientCard, doseStrip, adviceBlock, LANG_NAME } from '/common.js'
import { pushToTalk, getConfig, MIC_ICON } from '/voice.js'
import { FREQ_OPTIONS, instruction, medicineTitle, dosePattern } from '/rx-text.js'

const FORMS = ['', 'Tablet', 'Capsule', 'Syrup', 'Injection', 'Ointment', 'Cream', 'Gel', 'Lotion', 'Drops', 'Inhaler', 'Sachet']
const blankMedicine = () => ({ name: '', form: '', strength: '', freq: '', food: '', durationN: null, durationUnit: 'day' })
// Fields the AI was not sure it heard right, in the doctor's words.
const CHECK_WORDS = { name: 'the medicine name', strength: 'the strength', freq: 'how often', food: 'before or after food', duration: 'for how long' }
const CHECK_FOR = { name: 'name', strength: 'strength', freq: 'freq', food: 'food', durationN: 'duration', durationUnit: 'duration' }

const state = { config: null, visits: [], selectedId: null, visit: null, draft: null, patientKey: '' }

$('#top').replaceWith(topbar('/doctor'))

// ---- Queue ----------------------------------------------------------------

async function refresh() {
  const { visits, alerts } = await api('GET', '/api/queue')
  state.visits = visits
  renderQueue($('#queue'), visits, state.selectedId, select)
  renderAlerts($('#alerts'), alerts, refresh)

  // Keep the open patient's card current (readings or the summary may arrive later)
  // without touching the prescription the doctor is editing.
  const fresh = visits.find((v) => v.id === state.selectedId)
  if (fresh) {
    state.visit = fresh
    renderPatient()
  }
}

function renderPatient() {
  const key = JSON.stringify([state.visit.id, state.visit.vitals, state.visit.aiSummary])
  if (key === state.patientKey) return
  state.patientKey = key
  $('#patient').replaceChildren(patientCard(state.visit, state.config))
}

async function select(id) {
  state.selectedId = id
  state.visit = await api('GET', `/api/visits/${id}`)
  state.patientKey = ''
  state.draft = null
  renderQueue($('#queue'), state.visits, id, select)
  renderPatient()
  if (state.visit.prescription) renderSaved()
  else renderEditor()
  history.replaceState(null, '', `?id=${id}`)
}

// ---- Dictation and the draft ----------------------------------------------

function option(value, label, selected) {
  return h('option', { value, selected: value === selected }, label)
}

// What was typed in the "For" box: "5", "5 days", "2 weeks" or "five" all work.
const NUMBER_WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, fourteen: 14, fifteen: 15, twenty: 20, thirty: 30 }
function readDuration(text) {
  const t = text.toLowerCase()
  const n = Number(t.match(/\d+/)?.[0]) || NUMBER_WORDS[t.match(/[a-z]+/)?.[0]] || null
  const unit = /week/.test(t) ? 'week' : /month/.test(t) ? 'month' : /day/.test(t) ? 'day' : null
  return { n, unit }
}

// One medicine line. The doctor checks it, corrects it if needed, and confirms it.
// Any change after that takes the confirmation off again.
function medicineRow(med, index) {
  const row = h('div', { class: 'med' })
  const preview = h('div', { class: 'preview' })
  const confirm = h('button', { type: 'button', onclick: () => { med.ok = !med.ok; if (med.ok) med.check = []; paint() } })
  let freqSelect = null

  function paint() {
    const local = state.visit.lang !== 'en' ? instruction(med, state.visit.lang) : ''
    const english = instruction(med, 'en')
    // Point out anything the patient would need that was not heard, so it is not missed.
    const missing = []
    if (!med.freq) missing.push('how often')
    if (!med.durationN && med.freq !== 'SOS') missing.push('for how long')
    const unsure = (med.check || []).map((field) => CHECK_WORDS[field]).filter(Boolean)
    preview.replaceChildren(
      doseStrip(med, 'en', tapSlot),
      local ? h('span', { lang: state.visit.lang }, local) : '',
      english ? h('span', { class: 'muted' }, english) : '',
      missing.length ? h('span', { class: 'note warn' }, `Not heard: ${missing.join(' and ')}. Type it above, or hold the button and say it, for example "for five days".`) : '',
      med.freq === 'OD' ? h('span', { class: 'note' }, 'The time of day was not said. Tap morning, afternoon or night if it matters.') : '',
      !med.food ? h('span', { class: 'muted small' }, 'Before or after food: not said.') : '',
      unsure.length ? h('span', { class: 'note warn' }, `Please check ${unsure.join(' and ')}. The speech was unclear there, so this is the app's best reading.`) : '',
    )
    for (const label of row.querySelectorAll('label.flag')) {
      if (!(med.check || []).includes(label.dataset.field)) label.classList.remove('flag')
    }
    row.classList.toggle('confirmed', Boolean(med.ok))
    confirm.className = med.ok ? 'confirm done' : 'confirm primary'
    confirm.disabled = !med.name.trim()
    confirm.setAttribute('aria-pressed', String(Boolean(med.ok)))
    confirm.replaceChildren(icon('check'), med.ok ? 'Confirmed' : 'Confirm this line')
    updateSaveState()
  }

  // The doctor changed something: the field is theirs now, and the line needs confirming again.
  function touched(key) {
    med.ok = false
    med.check = (med.check || []).filter((field) => field !== CHECK_FOR[key])
    paint()
  }

  // Tapping morning, afternoon or night sets the 1-0-1 pattern directly.
  function tapSlot(i) {
    const now = dosePattern(med.freq) || [0, 0, 0]
    now[i] = now[i] ? 0 : 1
    med.freq = now.some(Boolean) ? now.join('-') : ''
    freqSelect.value = med.freq
    touched('freq')
    preview.querySelectorAll('.slot')[i]?.focus()
  }

  const bind = (key, parse = (v) => v) => ({
    oninput: (event) => { med[key] = parse(event.target.value); touched(key) },
  })
  const field = (name, extra = '') => ({ class: `${extra}${(med.check || []).includes(name) ? ' flag' : ''}`.trim() || null, 'data-field': name })
  freqSelect = h('select', bind('freq'), FREQ_OPTIONS.map(([v, label]) => option(v, label, med.freq)))
  const unitSelect = h('select', bind('durationUnit'), ['day', 'week', 'month'].map((u) => option(u, `${u}s`, med.durationUnit)))

  row.append(
    h('span', { class: 'tok', 'aria-hidden': 'true' }, index + 1),
    h('div', { class: 'fields' },
      h('label', {}, 'Form', h('select', bind('form'), FORMS.map((f) => option(f, f || '—', med.form)))),
      h('label', field('name', 'wide'), 'Medicine', h('input', { value: med.name, ...bind('name') })),
      h('label', field('strength'), 'Strength', h('input', { value: med.strength, ...bind('strength') })),
      h('label', field('freq', 'wide'), 'When to take', freqSelect),
      h('label', field('food'), 'Food', h('select', bind('food'), [option('', '—', med.food), option('after', 'After food', med.food), option('before', 'Before food', med.food)])),
      // A plain text box, so nothing typed is ever refused. "5 days" or "2 weeks" also sets the unit.
      h('label', field('duration'), 'For', h('input', {
        inputmode: 'numeric', autocomplete: 'off', placeholder: 'e.g. 5', value: med.durationN ?? '',
        oninput: (event) => {
          const { n, unit } = readDuration(event.target.value)
          med.durationN = n
          if (unit) unitSelect.value = med.durationUnit = unit
          touched('durationN')
        },
        onchange: (event) => { event.target.value = med.durationN ?? '' },
      })),
      h('label', {}, 'Unit', unitSelect),
    ),
    preview,
    h('div', { class: 'line-actions' },
      h('button', { type: 'button', class: 'quiet', 'aria-label': `Remove ${med.name || 'this medicine'}`, onclick: () => { state.draft.medicines.splice(index, 1); renderMedicines() } }, 'Remove'),
      confirm,
    ),
  )
  paint()
  return row
}

function renderMedicines() {
  $('#meds').replaceChildren(
    ...(state.draft.medicines.length
      ? state.draft.medicines.map(medicineRow)
      : [h('p', { class: 'muted' }, 'No medicines yet. Dictate them, or add one by hand.')]),
  )
  updateSaveState()
}

// How many medicine lines the doctor has confirmed so far, shown beside the save button.
function updateSaveState() {
  const note = $('#confirm-count')
  if (!note || !state.draft) return
  const named = state.draft.medicines.filter((m) => m.name.trim())
  const done = named.filter((m) => m.ok).length
  note.textContent = !named.length
    ? 'Nothing is saved until you confirm.'
    : done === named.length
      ? `${named.length === 1 ? 'The medicine line is' : `All ${named.length} medicine lines are`} confirmed. Ready to save.`
      : `${done} of ${named.length} medicine lines confirmed. Confirm each line, then save.`
}

// Add what was just dictated to the draft. Earlier edits are kept, never overwritten,
// except that naming a medicine already on screen updates that line instead of adding a second one.
function mergeIntoDraft(parsed) {
  const d = state.draft
  if (parsed.diagnosis) d.diagnosis = d.diagnosis && d.diagnosis !== parsed.diagnosis ? `${d.diagnosis}, ${parsed.diagnosis}` : parsed.diagnosis
  if (parsed.advice) d.advice = d.advice ? `${d.advice}. ${parsed.advice}` : parsed.advice
  for (const med of parsed.medicines) {
    const same = d.medicines.find((m) => m.name.trim().toLowerCase() === med.name.trim().toLowerCase())
    if (!same) {
      d.medicines.push(med)
      continue
    }
    for (const key of ['form', 'strength', 'freq', 'food']) if (med[key]) same[key] = med[key]
    if (med.durationN) Object.assign(same, { durationN: med.durationN, durationUnit: med.durationUnit })
    same.check = [...new Set([...(same.check || []), ...(med.check || [])])]
    same.ok = false
  }
  $('#diagnosis').value = d.diagnosis
  // New advice was dictated in English, so any translation made earlier no longer matches it.
  if (parsed.advice) d.adviceLang = 'en'
  showAdvice()
  renderMedicines()

  const how = parsed.source === 'ai'
    ? `Structured with AI from your words${parsed.via === 'shared' ? ' (shared demo service)' : ''}.`
    : `Structured by the built-in rules (AI ${parsed.ai}).`
  const dropped = parsed.dropped?.length ? ` Left out because it was not in what you said: ${parsed.dropped.join(', ')}.` : ''
  $('#parse-note').textContent = `${how}${dropped} Check every field before you confirm.`
}

// "for five days" said on its own: put each part on the last medicine line that is missing it.
function addToLines(addition) {
  const lines = [...state.draft.medicines].reverse()
  const changed = new Set()
  const put = (isMissing, patch) => {
    const med = lines.find(isMissing)
    if (!med) return
    Object.assign(med, patch, { ok: false })
    changed.add(med.name || 'the medicine')
  }
  if (addition.freq) put((m) => !m.freq, { freq: addition.freq })
  if (addition.food) put((m) => !m.food, { food: addition.food })
  if (addition.durationN) put((m) => !m.durationN, { durationN: addition.durationN, durationUnit: addition.durationUnit })
  renderMedicines()
  $('#parse-note').textContent = changed.size
    ? `Added "${instruction(addition, 'en').toLowerCase()}" to ${[...changed].join(' and ')}. Check the line, then confirm it.`
    : state.draft.medicines.length
      ? 'Every medicine line already has that. To change a line, edit it in the form, or say the medicine name with the change.'
      : 'Say the medicine name first, for example "paracetamol 650, one zero one after food, five days".'
}

// ---- Advice: in the doctor's words, or switched to the patient's language ----
// d.advice is always what the doctor said or typed. d.adviceLocal is that advice in the
// patient's language, made only when the doctor switches over, and editable like any field.

const LOCAL_NAME = { ta: 'தமிழ்' }

function showAdvice() {
  const d = state.draft
  const box = $('#advice')
  if (!box) return
  const local = d.adviceLang !== 'en'
  box.value = local ? d.adviceLocal : d.advice
  box.lang = local ? d.adviceLang : 'en'
  for (const button of document.querySelectorAll('#advice-lang button')) button.setAttribute('aria-pressed', String(button.dataset.lang === d.adviceLang))
  $('#advice-note').textContent = local
    ? `Translated by AI from your English advice. Read it before you save, edit it here, or switch back to English. The patient gets this ${LANG_NAME[d.adviceLang]} text, with your English below it.`
    : ''
}

async function switchAdvice(lang) {
  const d = state.draft
  if (lang === d.adviceLang) return
  const note = $('#advice-note')
  if (lang === 'en') {
    d.adviceLang = 'en'
    return showAdvice()
  }
  if (!d.advice.trim()) {
    note.textContent = 'Write or dictate the advice first, then switch.'
    return
  }
  // Translate only when the English has changed since the last time.
  if (d.adviceLocalFrom !== d.advice) {
    note.textContent = 'Translating…'
    try {
      const { text } = await api('POST', '/api/advice/translate', { text: d.advice, lang })
      Object.assign(d, { adviceLocal: text, adviceLocalFrom: d.advice })
    } catch (error) {
      note.textContent = `Could not translate (${error.message}). The advice stays in English.`
      return
    }
  }
  d.adviceLang = lang
  showAdvice()
}

async function heardUtterance(text) {
  $('#interim').textContent = ''
  if (!text.trim()) {
    $('#interim').textContent = 'Nothing was heard. Hold the button while you speak.'
    return
  }
  const box = $('#heard')
  box.value = `${box.value} ${text}`.trim()
  state.draft.heard = box.value
  const parsed = await api('POST', '/api/dictation/parse', { text })
  if (parsed.addition) addToLines(parsed.addition)
  else mergeIntoDraft(parsed)
}

function renderEditor(existing) {
  // Lines of a saved prescription were confirmed when it was saved. Changing one asks again.
  state.draft = existing
    ? { ...structuredClone(existing), medicines: existing.medicines.map((m) => ({ ...m, ok: true })) }
    : { diagnosis: '', medicines: [], advice: '', heard: '' }
  const d = state.draft
  // A saved prescription whose advice was switched over: put the English and the translation back in their places.
  const savedLocal = d.adviceLang && d.adviceLang !== 'en'
  Object.assign(d, {
    adviceLang: savedLocal ? d.adviceLang : 'en',
    adviceLocal: savedLocal ? d.advice : '',
    adviceLocalFrom: savedLocal ? d.adviceEn : null,
    advice: savedLocal ? d.adviceEn : d.advice,
  })
  const patientLang = state.visit.lang
  const canSwitch = patientLang !== 'en' && patientLang in LOCAL_NAME

  const talk = h('button', { type: 'button', class: 'ptt small' })
  talk.innerHTML = MIC_ICON
  talk.append(h('span', {}, 'Hold to dictate'))

  $('#rx').replaceChildren(
    h('section', { class: 'card stack' },
      h('h2', {}, 'Dictate the diagnosis and medicines'),
      h('div', { class: 'row', style: 'align-items: flex-start; flex-wrap: nowrap;' },
        talk,
        h('div', { class: 'stack', style: 'flex: 1; gap: 8px;' },
          h('p', { class: 'muted small' }, 'For example: "viral fever, paracetamol 650, one zero one after food, five days".'),
          h('p', { class: 'heard', id: 'interim', 'aria-live': 'polite' }),
          h('label', {}, 'What the app heard (you can also type here)',
            h('textarea', { id: 'heard', value: d.heard, oninput: (e) => { d.heard = e.target.value } })),
          h('div', { class: 'row' },
            h('button', { type: 'button', onclick: fillFromText }, 'Fill the form from this text'),
            h('button', { type: 'button', class: 'quiet', onclick: () => renderEditor() }, 'Clear and start over'),
          ),
        ),
      ),
    ),
    h('section', { class: 'card stack' },
      h('h2', {}, 'Check before saving'),
      h('p', { class: 'muted small', id: 'parse-note' }, 'The app only writes down what you say. It never suggests a medicine.'),
      h('label', {}, 'Diagnosis', h('input', { id: 'diagnosis', value: d.diagnosis, oninput: (e) => { d.diagnosis = e.target.value } })),
      h('div', { class: 'stack', style: 'gap: 8px;' },
        h('h3', {}, 'Medicines'),
        h('div', { class: 'meds', id: 'meds' }),
        h('div', {}, h('button', { type: 'button', onclick: () => { d.medicines.push(blankMedicine()); renderMedicines() } }, icon('plus'), 'Add a medicine')),
      ),
      h('div', { class: 'stack', style: 'gap: 6px;' },
        h('div', { class: 'row', style: 'justify-content: space-between;' },
          h('label', { for: 'advice' }, 'Advice'),
          canSwitch ? h('div', { class: 'seg', id: 'advice-lang', role: 'group', 'aria-label': 'Language of the advice' },
            h('button', { type: 'button', 'data-lang': 'en', onclick: () => switchAdvice('en') }, 'English'),
            h('button', { type: 'button', 'data-lang': patientLang, lang: patientLang, disabled: !state.config.ai, title: state.config.ai ? null : 'Translation needs the AI service', onclick: () => switchAdvice(patientLang) }, LOCAL_NAME[patientLang]),
          ) : null,
        ),
        // Typing here changes whichever version is showing.
        h('textarea', { id: 'advice', oninput: (e) => { if (d.adviceLang === 'en') d.advice = e.target.value; else d.adviceLocal = e.target.value } }),
        h('p', { class: 'muted small', id: 'advice-note', role: 'status' }),
      ),
      h('p', { class: 'note warn', id: 'save-error', role: 'alert', hidden: true }),
      h('div', { class: 'row' },
        h('button', { type: 'button', class: 'primary', onclick: save }, icon('check'), 'Confirm and save'),
        h('span', { class: 'muted small', id: 'confirm-count', role: 'status' }, 'Nothing is saved until you confirm.'),
      ),
    ),
  )
  renderMedicines()
  showAdvice()

  pushToTalk(talk, {
    onInterim: (text) => { $('#interim').textContent = text || 'Listening…' },
    onFinal: heardUtterance,
    onError: (code, detail) => {
      $('#interim').textContent = {
        'mic-blocked': 'The microphone is blocked. Allow it in the browser, or type in the box.',
        unsupported: 'This browser cannot listen. Type the dictation in the box instead.',
      }[code] || `Could not reach the speech service${detail ? ` (${detail})` : ''}. Try again, or type in the box.`
    },
  }, { lang: 'en', kind: 'dictation' })
}

// Typed (or corrected) text replaces the draft, because the doctor asked for it explicitly.
async function fillFromText() {
  const text = $('#heard').value
  if (!text.trim()) return
  Object.assign(state.draft, { diagnosis: '', medicines: [], advice: '', adviceLang: 'en' })
  mergeIntoDraft(await api('POST', '/api/dictation/parse', { text }))
}

async function save() {
  const d = state.draft
  const error = $('#save-error')
  const named = d.medicines.filter((m) => m.name.trim())
  if (!d.diagnosis.trim() && !named.length) {
    error.textContent = 'There is nothing to save yet. Dictate or type a diagnosis or a medicine first.'
    error.hidden = false
    return
  }
  // Every medicine line has to be confirmed on its own before the prescription can be saved.
  const waiting = named.filter((m) => !m.ok)
  if (waiting.length) {
    error.textContent = `Confirm each medicine line first. ${waiting.length === 1 ? 'One line is' : `${waiting.length} lines are`} still to confirm.`
    error.hidden = false
    $('#meds').children[d.medicines.indexOf(waiting[0])]?.scrollIntoView({ block: 'center', behavior: 'smooth' })
    return
  }
  error.hidden = true
  const medicines = named.map(({ ok, check, ...m }) => ({ ...m, confirmed: true }))
  // The advice is saved in the language showing. If that is the patient's, the English goes with it.
  const local = d.adviceLang !== 'en' && d.adviceLocal.trim()
  const body = { diagnosis: d.diagnosis, heard: d.heard, medicines, advice: local ? d.adviceLocal : d.advice, adviceLang: local ? d.adviceLang : 'en', adviceEn: local ? d.advice : '' }
  state.visit = await api('PUT', `/api/visits/${state.visit.id}/prescription`, body)
  renderSaved()
  toast(`Prescription saved for token ${state.visit.token}`)
  refresh()
}

function renderSaved() {
  const rx = state.visit.prescription
  const lang = state.visit.lang
  $('#rx').replaceChildren(
    h('section', { class: 'card stack' },
      h('div', { class: 'row' }, h('h2', {}, 'Prescription saved'), h('span', { class: 'chip' }, icon('check'), 'Confirmed by doctor')),
      rx.diagnosis ? h('p', {}, h('span', { class: 'muted' }, 'Diagnosis: '), rx.diagnosis) : null,
      h('ol', { class: 'rx-list' },
        rx.medicines.map((med) =>
          h('li', {},
            h('strong', {}, medicineTitle(med)),
            doseStrip(med, lang),
            lang !== 'en' && instruction(med, lang) ? h('div', { class: 'ta', lang }, instruction(med, lang)) : null,
            h('div', { class: 'muted' }, instruction(med, 'en')),
          ))),
      rx.advice ? adviceBlock(rx) : null,
      h('div', { class: 'row' },
        h('a', { class: 'button primary', href: `/rx?id=${state.visit.id}` }, 'Open prescription to print or share', icon('arrow')),
        h('button', { type: 'button', onclick: () => renderEditor(rx) }, 'Edit'),
      ),
    ),
  )
}

// ---- Start ----------------------------------------------------------------

$('#sample').addEventListener('click', async () => {
  const visit = await api('POST', '/api/sample')
  await refresh()
  select(visit.id)
})

state.config = await getConfig()
await refresh()
const wanted = new URLSearchParams(location.search).get('id')
if (wanted && state.visits.some((v) => v.id === wanted)) select(wanted)
setInterval(() => refresh().catch(() => {}), 4000)
