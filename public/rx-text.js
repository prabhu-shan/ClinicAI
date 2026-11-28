// Dosage instructions in plain words, in English and Tamil.
// Built from the fields the doctor confirmed, by fixed templates, so a dose is never
// translated or reworded by an AI model. Shared by the browser and the server.

// The codes are the way doctors in India write a dose: morning-afternoon-night.
export const FREQ_OPTIONS = [
  ['', 'Choose…'],
  ['1-0-0', '1-0-0 · morning'],
  ['0-1-0', '0-1-0 · afternoon'],
  ['0-0-1', '0-0-1 · night'],
  ['1-0-1', '1-0-1 · morning, night'],
  ['1-1-0', '1-1-0 · morning, afternoon'],
  ['0-1-1', '0-1-1 · afternoon, night'],
  ['1-1-1', '1-1-1 · three times a day'],
  ['1-1-1-1', '1-1-1-1 · four times a day'],
  ['OD', 'Once a day · time not said'],
  ['SOS', 'SOS · only when needed'],
  ['WEEKLY', 'Once a week'],
]

// [morning, afternoon, night] for a 1-0-1 style code, or null for the other kinds of dose.
export function dosePattern(freq) {
  return /^[01]-[01]-[01]$/.test(freq || '') ? freq.split('-').map(Number) : null
}

// The parts of one medicine line, for showing at a glance:
// when to take it (as slots, or in words when it is not a morning-afternoon-night dose),
// before or after food, and for how long. Empty strings for what was not given.
export function doseParts(med, lang = 'en') {
  const w = WORDS[lang] || WORDS.en
  const pattern = dosePattern(med.freq)
  return {
    code: pattern || med.freq === '1-1-1-1' ? med.freq : '',
    slots: pattern ? pattern.map((count, i) => ({ name: w.slots[i], count })) : null,
    how: pattern ? '' : frequencyText(med.freq, w),
    food: med.food === 'after' ? w.after : med.food === 'before' ? w.before : '',
    duration: med.durationN ? w.duration(Number(med.durationN), med.durationUnit || 'day') : '',
  }
}

const WORDS = {
  en: {
    slots: ['morning', 'afternoon', 'night'],
    count: ['', 'Once a day', 'Twice a day', 'Three times a day'],
    four: 'Four times a day (every 6 hours)',
    sos: 'Only when needed',
    weekly: 'Once a week',
    after: 'after food',
    before: 'before food',
    duration: (n, unit) => `for ${n} ${unit}${n === 1 ? '' : 's'}`,
  },
  ta: {
    slots: ['காலை', 'மதியம்', 'இரவு'],
    count: ['', 'தினமும் ஒரு முறை', 'தினமும் இரண்டு முறை', 'தினமும் மூன்று முறை'],
    four: 'தினமும் நான்கு முறை (6 மணி நேரத்திற்கு ஒரு முறை)',
    sos: 'தேவைப்படும்போது மட்டும்',
    weekly: 'வாரத்திற்கு ஒரு முறை',
    after: 'உணவுக்குப் பிறகு',
    before: 'உணவுக்கு முன்',
    duration: (n, unit) => {
      const names = { day: ['நாள்', 'நாட்கள்'], week: ['வாரம்', 'வாரங்கள்'], month: ['மாதம்', 'மாதங்கள்'] }[unit] || ['நாள்', 'நாட்கள்']
      return `${n} ${n === 1 ? names[0] : names[1]}`
    },
  },
}

function frequencyText(freq, w) {
  if (!freq) return ''
  if (freq === 'OD') return w.count[1]
  if (freq === 'SOS') return w.sos
  if (freq === 'WEEKLY') return w.weekly
  if (freq === '1-1-1-1') return w.four
  const flags = freq.split('-').map(Number)
  const taken = w.slots.filter((_, i) => flags[i])
  if (!taken.length) return ''
  return `${w.count[taken.length]} (${taken.join(', ')})`
}

// One line a patient can follow, e.g. "Three times a day (morning, afternoon, night), after food, for 5 days".
export function instruction(med, lang = 'en') {
  const w = WORDS[lang] || WORDS.en
  const parts = [frequencyText(med.freq, w)]
  if (med.food === 'after') parts.push(w.after)
  if (med.food === 'before') parts.push(w.before)
  if (med.durationN) parts.push(w.duration(Number(med.durationN), med.durationUnit || 'day'))
  return parts.filter(Boolean).join(', ')
}

export function medicineTitle(med) {
  return [med.form, med.name, med.strength].filter(Boolean).join(' ')
}

// Plain-text prescription for WhatsApp or any other share target.
export function shareText(visit, clinicName) {
  const rx = visit.prescription
  const lang = visit.lang
  const who = [visit.intake.name, visit.intake.age || visit.intake.ageText].filter(Boolean).join(', ')
  const lines = [`*${clinicName}*`, `Token ${visit.token} · ${visit.day}`, `Patient: ${who}`]
  if (rx.diagnosis) lines.push(`Diagnosis: ${rx.diagnosis}`)
  lines.push('')
  rx.medicines.forEach((med, i) => {
    const { code } = doseParts(med)
    lines.push(`${i + 1}. ${medicineTitle(med)}${code ? ` (${code})` : ''}`)
    if (lang !== 'en' && instruction(med, lang)) lines.push(`   ${instruction(med, lang)}`)
    if (instruction(med, 'en')) lines.push(`   ${instruction(med, 'en')}`)
  })
  if (rx.advice) lines.push('', `Advice: ${rx.advice}`)
  if (rx.advice && rx.adviceEn) lines.push(`(${rx.adviceEn})`)
  return lines.join('\n')
}
