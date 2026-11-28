// Small helpers shared by the staff screens.
import { doseParts, dosePattern } from '/rx-text.js'

export async function api(method, url, body) {
  const response = await fetch(url, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  })
  const data = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(data.error || `Request failed (${response.status})`)
  return data
}

// h('button', { class: 'primary', onclick: fn }, 'Save'): text is always set as text, never as HTML.
export function h(tag, attrs = {}, ...children) {
  const node = document.createElement(tag)
  for (const [key, value] of Object.entries(attrs || {})) {
    if (value === false || value == null) continue
    if (key.startsWith('on')) node.addEventListener(key.slice(2), value)
    else if (key === 'class') node.className = value
    else if (key === 'value') node.value = value
    else node.setAttribute(key, value === true ? '' : value)
  }
  for (const child of children.flat()) {
    if (child == null || child === false) continue
    node.append(child.nodeType ? child : document.createTextNode(String(child)))
  }
  return node
}

export const $ = (selector, root = document) => root.querySelector(selector)

export const LANG_NAME = { ta: 'Tamil', en: 'English' }

// The logo: a heart with a voice waveform inside. Nalam (நலம்) is Tamil for wellbeing.
// Fixed markup, never mixed with anything a person typed or said.
export const MARK = '<svg class="mark" viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="10" fill="#0a5c4a"/><path fill="#fff" d="M16 26S5.5 19.5 5.5 12.5C5.5 9.2 8 7 10.8 7c2.1 0 4.1 1.1 5.2 3 1.1-1.9 3.1-3 5.2-3 2.8 0 5.3 2.2 5.3 5.5C26.5 19.5 16 26 16 26z"/><g fill="none" stroke="#0a5c4a" stroke-width="1.9" stroke-linecap="round"><path d="M9.6 13.6v2.4M12.8 12.2v5.3M19.2 12.2v5.3M22.4 13.6v2.400"/><path d="M16 12v7.6" stroke="#f2ab27"/></g></svg>'

const ICONS = {
  arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  print: '<path d="M7 8V3h10v5"/><rect x="3" y="8" width="18" height="9" rx="2"/><path d="M7 14h10v7H7z"/>',
  send: '<path d="M21 3 10 14"/><path d="M21 3l-7 18-4-7-7-4z"/>',
  copy: '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/>',
  spark: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/>',
}

export function icon(name) {
  const node = h('span', { class: 'icon', 'aria-hidden': 'true' })
  node.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICONS[name]}</svg>`
  return node
}

// A short confirmation that something was done, shown at the bottom of the screen for a few seconds.
export function toast(message) {
  document.querySelector('.toast')?.remove()
  const node = h('div', { class: 'toast no-print', role: 'status' }, icon('check'), message)
  document.body.append(node)
  setTimeout(() => node.remove(), 3500)
}

export const APP_NAME = 'Nalam'

export function brand(name = APP_NAME, href = '/') {
  const node = h(href ? 'a' : 'span', { class: 'brand', href: href || null })
  node.innerHTML = MARK
  node.append(h('span', {}, name))
  return node
}

export function topbar(current) {
  const links = [['/', 'Home'], ['/intake', 'Patient intake'], ['/nurse', 'Nurse'], ['/doctor', 'Doctor'], ['/lab', 'Speech test']]
  return h('header', { class: 'topbar no-print' },
    brand(),
    h('nav', { 'aria-label': 'Screens' }, links.map(([href, label]) => h('a', { href, 'aria-current': href === current ? 'page' : null }, label))),
  )
}

export function ageOf(visit) {
  return visit.intake.age ? `${visit.intake.age} yrs` : visit.intake.ageText
}

// The token list on the left of the nurse and doctor screens.
export function renderQueue(container, visits, selectedId, onSelect) {
  // The list is refreshed every few seconds. Only redraw when something changed,
  // so a tap is never lost because the button under the finger was replaced.
  const signature = JSON.stringify([selectedId, visits.map((v) => [v.id, v.intake.name, v.intake.problem, v.urgent, v.status])])
  if (container.dataset.signature === signature) return
  container.dataset.signature = signature
  container.replaceChildren(
    ...(visits.length
      ? visits.map((v) =>
          h('button', { type: 'button', class: v.status === 'done' ? 'is-done' : v.urgent ? 'is-urgent' : null, 'aria-pressed': String(v.id === selectedId), onclick: () => onSelect(v.id) },
            h('span', { class: 'tok' }, v.token),
            h('span', { class: 'who' }, h('span', {}, v.intake.name || 'Unnamed'), h('span', { class: 'muted small' }, v.intake.problem)),
            v.urgent && v.status !== 'done' ? h('span', { class: 'chip urgent' }, 'Urgent') : null,
            v.status === 'done' ? h('span', { class: 'chip done' }, 'Done') : null,
          ))
      : [h('p', { class: 'muted', style: 'padding: 8px 10px;' }, 'No patients yet today.')]),
  )
}

export function renderAlerts(container, alerts, onChange) {
  const signature = alerts.map((a) => a.id).join()
  if (container.dataset.signature === signature) return
  container.dataset.signature = signature
  container.replaceChildren(
    ...alerts.map((alert) =>
      h('div', { class: 'banner urgent', role: 'alert' },
        h('span', {}, alert.message),
        h('button', { type: 'button', onclick: async () => { await api('POST', `/api/alerts/${alert.id}/ack`); onChange() } }, 'Someone is attending'),
      )),
  )
}

// One medicine's dose at a glance: morning, afternoon and night boxes (the 1-0-1 pattern),
// then before or after food, then for how long.
// With onToggle the boxes are buttons, so the doctor can set the pattern by tapping.
export function doseStrip(med, lang = 'en', onToggle = null) {
  const parts = doseParts(med, lang)
  const slots = parts.slots || (onToggle ? doseParts({ freq: '0-0-0' }, lang).slots : null)
  const empty = !dosePattern(med.freq)
  const box = (slot, i) =>
    h(onToggle ? 'button' : 'span',
      { class: `slot${slot.count ? ' on' : ''}`, type: onToggle ? 'button' : null, 'aria-pressed': onToggle ? String(Boolean(slot.count)) : null, onclick: onToggle ? () => onToggle(i) : null },
      h('b', {}, empty ? '·' : slot.count), h('span', {}, slot.name))
  return h('div', { class: 'dose' },
    slots ? h('div', { class: 'slots', lang }, slots.map(box)) : null,
    parts.how ? h('span', { class: 'chip', lang }, parts.how) : null,
    parts.food ? h('span', { class: 'chip food', lang }, parts.food) : null,
    parts.duration ? h('span', { class: 'chip off', lang }, parts.duration) : null,
  )
}

// The advice as saved: in the patient's language if the doctor switched it, with the English under it.
export function adviceBlock(rx) {
  return h('div', {},
    h('p', { lang: rx.adviceLang || 'en' }, h('span', { class: 'muted', lang: 'en' }, 'Advice: '), rx.advice),
    rx.adviceEn ? h('p', { class: 'muted' }, rx.adviceEn) : null,
  )
}

export function vitalsLine(vitals) {
  if (!vitals) return ''
  return [
    vitals.bp && `BP ${vitals.bp}`,
    vitals.temp && `Temp ${vitals.temp}`,
    vitals.pulse && `Pulse ${vitals.pulse}`,
    vitals.spo2 && `SpO2 ${vitals.spo2}%`,
    vitals.weight && `Weight ${vitals.weight} kg`,
  ].filter(Boolean).join(' · ')
}

function vitalsTiles(vitals) {
  const tiles = [
    ['BP', vitals?.bp],
    ['Temperature', vitals?.temp],
    ['Pulse', vitals?.pulse],
    ['SpO2', vitals?.spo2 && `${vitals.spo2}%`],
    ['Weight', vitals?.weight && `${vitals.weight} kg`],
  ].filter(([, value]) => value)
  if (!tiles.length) return h('p', { class: 'muted' }, 'No readings taken.')
  return h('div', { class: 'stats' }, tiles.map(([label, value]) => h('div', { class: 'stat' }, h('span', {}, label), h('b', {}, value))))
}

// What the patient said at the front desk, laid out for a quick read.
export function patientCard(visit, config) {
  const i = visit.intake
  const said = [
    ['Problem', i.problem],
    ['How long', i.duration],
    ...i.followUps.map((f) => [f.question, f.answer]),
    ['Other conditions, daily medicines', i.history],
    ['Medicine allergy', i.allergy],
    ['Also said', i.other],
  ].filter(([, value]) => value)

  return h('section', { class: 'card stack' },
    h('div', { class: 'patient-head' },
      h('span', { class: `tok big${visit.urgent ? ' urgent' : ''}`, 'aria-hidden': 'true' }, visit.token),
      h('div', {},
        h('h1', {}, h('span', { class: 'muted small', style: 'display: block; font-weight: 550;' }, `Token ${visit.token}`), i.name || 'Unnamed'),
        h('div', { class: 'row' },
          h('span', { class: 'chip off' }, ageOf(visit) || 'Age not given'),
          h('span', { class: 'chip off' }, `Spoke ${LANG_NAME[visit.lang]}`),
          visit.sample ? h('span', { class: 'chip off' }, 'Sample patient') : null,
        ),
      ),
    ),
    visit.urgent ? h('div', { class: 'banner urgent' }, h('span', {}, `Flagged at intake: ${visit.urgentReasons.join(', ')}. See this patient first.`)) : null,
    visit.aiSummary
      ? h('div', { class: 'note' }, h('h3', {}, icon('spark'), "English summary (AI, from the patient's words)"), h('p', {}, visit.aiSummary.text))
      : h('p', { class: 'muted small' }, config.ai && Date.now() - new Date(visit.createdAt) < 60_000 ? 'English summary: being written…' : 'English summary: not available for this visit. The patient\'s own words are below.'),
    h('div', { class: 'panel' },
      h('h3', {}, "In the patient's words"),
      h('dl', { class: 'said' }, said.flatMap(([label, value]) => [h('dt', {}, label), h('dd', { lang: visit.lang }, value)])),
    ),
    h('div', { class: 'stack', style: 'gap: 8px;' },
      h('h3', {}, 'Readings'),
      vitalsTiles(visit.vitals),
    ),
  )
}
