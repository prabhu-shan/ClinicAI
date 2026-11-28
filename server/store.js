// Visit records, kept in memory and written through to one JSON file.
// One visit = one token = one record that the patient, nurse and doctor all add to.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'

const DATA_DIR = process.env.DATA_DIR || path.resolve('data')
const FILE = path.join(DATA_DIR, 'visits.json')
const TIME_ZONE = process.env.CLINIC_TZ || 'Asia/Kolkata'

let state = { day: '', counter: 0, visits: [], alerts: [] }

try {
  state = { ...state, ...JSON.parse(fs.readFileSync(FILE, 'utf8')) }
} catch {
  // First run, or an unreadable file: start with an empty clinic day.
}

function save() {
  fs.mkdirSync(DATA_DIR, { recursive: true })
  const tmp = `${FILE}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2))
  fs.renameSync(tmp, FILE)
}

export function today() {
  return new Date().toLocaleDateString('en-CA', { timeZone: TIME_ZONE })
}

// Token numbers restart at 1 each clinic day.
function nextToken() {
  const day = today()
  if (state.day !== day) {
    state.day = day
    state.counter = 0
  }
  state.counter += 1
  return state.counter
}

export function createVisit(data) {
  const visit = {
    id: crypto.randomUUID(),
    token: nextToken(),
    day: today(),
    createdAt: new Date().toISOString(),
    status: 'waiting',
    vitals: null,
    prescription: null,
    aiSummary: null,
    ...data,
  }
  state.visits.push(visit)
  save()
  return visit
}

export function getVisit(id) {
  return state.visits.find((v) => v.id === id) || null
}

export function updateVisit(id, patch) {
  const visit = getVisit(id)
  if (!visit) return null
  Object.assign(visit, patch)
  save()
  return visit
}

// Today's visits: waiting before done, urgent first, then in token order.
export function listQueue() {
  const day = today()
  return state.visits
    .filter((v) => v.day === day)
    .sort(
      (a, b) =>
        (a.status === 'done') - (b.status === 'done') ||
        Number(b.urgent) - Number(a.urgent) ||
        a.token - b.token,
    )
}

export function addAlert(message) {
  const alert = { id: crypto.randomUUID(), message, createdAt: new Date().toISOString(), acked: false }
  state.alerts.push(alert)
  save()
  return alert
}

export function ackAlert(id) {
  const alert = state.alerts.find((a) => a.id === id)
  if (alert) {
    alert.acked = true
    save()
  }
  return alert || null
}

export function openAlerts() {
  return state.alerts.filter((a) => !a.acked)
}
