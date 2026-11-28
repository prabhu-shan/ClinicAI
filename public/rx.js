// The readable prescription: printed, or shared as text on WhatsApp.
// Dosage lines are in the patient's language first, then English for the pharmacist.
import { api, h, $, brand, toast, topbar, vitalsLine, ageOf, doseStrip, adviceBlock } from '/common.js'
import { getConfig } from '/voice.js'
import { instruction, medicineTitle, shareText } from '/rx-text.js'

$('#top').replaceWith(topbar(''))

const id = new URLSearchParams(location.search).get('id')
const config = await getConfig()
let visit = null

try {
  visit = await api('GET', `/api/visits/${id}`)
} catch {
  $('#sheet').replaceChildren(h('p', {}, 'This prescription could not be found.'))
}

if (visit && !visit.prescription) {
  $('#sheet').replaceChildren(h('p', {}, 'The doctor has not confirmed a prescription for this token yet.'))
  visit = null
}

if (visit) {
  const rx = visit.prescription
  const lang = visit.lang
  const date = new Date(rx.confirmedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
  $('#back').href = `/doctor?id=${visit.id}`
  document.title = `Nalam · Prescription · Token ${visit.token}`

  $('#sheet').replaceChildren(
    h('header', {},
      h('h1', {}, brand(config.clinicName, null)),
      h('div', { style: 'text-align: right;' }, h('p', {}, h('strong', {}, date)), h('p', { class: 'muted' }, `Token ${visit.token}`)),
    ),
    h('div', { class: 'stack' },
      h('div', { class: 'panel', style: 'gap: 4px;' },
        h('p', { style: 'font-size: 1.15rem;' }, h('strong', {}, visit.intake.name || 'Patient'), ageOf(visit) ? `, ${ageOf(visit)}` : ''),
        vitalsLine(visit.vitals) ? h('p', { class: 'muted' }, vitalsLine(visit.vitals)) : null,
        rx.diagnosis ? h('p', {}, h('span', { class: 'muted' }, 'Diagnosis: '), rx.diagnosis) : null,
      ),
      h('p', { class: 'rx-mark', 'aria-hidden': 'true' }, '℞'),
      h('ol', { class: 'rx-list' },
        rx.medicines.map((med) =>
          h('li', {},
            h('strong', {}, medicineTitle(med)),
            doseStrip(med, lang),
            lang !== 'en' && instruction(med, lang) ? h('span', { class: 'ta', lang }, instruction(med, lang)) : null,
            h('span', { class: lang === 'en' ? '' : 'muted' }, instruction(med, 'en')),
          ))),
      rx.advice ? adviceBlock(rx) : null,
      h('p', { class: 'muted small foot' },
        'Dictated by the doctor and confirmed on screen before printing.'),
    ),
  )

  const text = shareText(visit, config.clinicName)

  $('#print').addEventListener('click', () => window.print())

  // The share sheet lets the doctor pick WhatsApp and the contact; nothing is sent by the app itself.
  $('#share').addEventListener('click', async () => {
    if (navigator.share) {
      try {
        await navigator.share({ text })
        return
      } catch (error) {
        if (error.name === 'AbortError') return
      }
    }
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener')
  })

  $('#copy').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(text)
      toast('Prescription copied as text')
    } catch {
      $('#status').textContent = 'Could not copy on this browser.'
    }
  })
} else {
  for (const button of ['#print', '#share', '#copy']) $(button).disabled = true
}
