// Turns the doctor's dictated sentence into a draft prescription.
// Example: "viral fever, paracetamol 650, three times a day after food, five days".
// This only structures what was said. It never adds or suggests a medicine, and the
// doctor confirms every field on screen before anything is saved.

const FORMS = {
  tablet: 'Tablet', tablets: 'Tablet', tab: 'Tablet',
  capsule: 'Capsule', capsules: 'Capsule', cap: 'Capsule',
  syrup: 'Syrup', syp: 'Syrup', suspension: 'Syrup',
  injection: 'Injection', inj: 'Injection',
  ointment: 'Ointment', cream: 'Cream', gel: 'Gel', lotion: 'Lotion',
  drops: 'Drops', drop: 'Drops', inhaler: 'Inhaler', sachet: 'Sachet',
}

const DOSE_UNITS = new Set(['mg', 'ml', 'mcg', 'g', 'gm', 'iu', 'units'])
const TIME_WORDS = new Set(['time', 'times', 'day', 'days', 'week', 'weeks', 'month', 'months', 'hour', 'hours', 'hourly', 'daily'])

// Words that belong to instructions or connect sentences, so they are never part of a medicine name.
const NOT_A_NAME = new Set([
  'a', 'an', 'the', 'and', 'then', 'next', 'also', 'plus', 'with', 'give', 'start', 'add', 'prescribe', 'continue',
  'once', 'twice', 'thrice', 'daily', 'day', 'days', 'week', 'weeks', 'month', 'months', 'hour', 'hours', 'time', 'times',
  'after', 'before', 'food', 'meal', 'meals', 'eating', 'breakfast', 'lunch', 'dinner', 'empty', 'stomach',
  'morning', 'afternoon', 'noon', 'evening', 'night', 'bedtime', 'at', 'in', 'on', 'for', 'every', 'per', 'each', 'x',
  'sos', 'od', 'bd', 'bid', 'tds', 'tid', 'qid', 'hs', 'when', 'if', 'as', 'only', 'needed', 'required', 'necessary',
  'to', 'of', 'is', 'water', 'type', 'grade', 'stage', 'since', 'from', 'weekly',
  // Findings a doctor may say before the medicines, e.g. "BP 150 by 90".
  'bp', 'pressure', 'temperature', 'temp', 'pulse', 'weight', 'sugar', 'spo2', 'by', 'over', 'about', 'around',
  ...DOSE_UNITS,
])

// Common outpatient medicines, so a name is recognised even when no strength is spoken.
// This list is for recognising what the doctor said. It is never used to suggest anything.
export const KNOWN_MEDICINES = new Set([
  'paracetamol', 'dolo', 'crocin', 'calpol', 'ibuprofen', 'diclofenac', 'aceclofenac', 'tramadol',
  'amoxicillin', 'amoxyclav', 'augmentin', 'azithromycin', 'cefixime', 'ciprofloxacin', 'ofloxacin',
  'doxycycline', 'metronidazole', 'albendazole', 'cetirizine', 'levocetirizine', 'montelukast',
  'chlorpheniramine', 'pantoprazole', 'omeprazole', 'rabeprazole', 'ranitidine', 'domperidone',
  'ondansetron', 'loperamide', 'dicyclomine', 'metformin', 'glimepiride', 'amlodipine', 'telmisartan',
  'losartan', 'atenolol', 'atorvastatin', 'aspirin', 'clopidogrel', 'salbutamol', 'prednisolone',
  'levothyroxine', 'thyroxine', 'ors', 'multivitamin',
])

const UNITS = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 }
const TENS = { twenty: 20, thirty: 30, forty: 40, fourty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 }

const isNumber = (t) => /^\d+(\.\d+)?$/.test(t)
const isNameWord = (t) => /^[a-z][a-z0-9-]*$/.test(t) && !NOT_A_NAME.has(t) && !(t in FORMS)

// Spoken numbers to digits: "five" -> 5, "twenty five" -> 25, "five hundred" -> 500,
// "six hundred and fifty" -> 650, and the colloquial "six fifty" -> 650.
// "one zero one" stays as three separate digits.
export function wordsToNumbers(tokens) {
  const out = []
  // "one zero one" coming next is a dose pattern, never the last digit of the number before it.
  const bit = (t) => t === 'zero' || t === 'one' || t === '0' || t === '1'
  const patternAt = (k) => bit(tokens[k]) && bit(tokens[k + 1])
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i]
    const next = tokens[i + 1]
    if (t in UNITS) {
      const unit = UNITS[t]
      if (unit >= 1 && unit <= 9 && next === 'hundred') {
        let value = unit * 100
        i += 1
        // "and" belongs to the number only when a number follows it: "one hundred and thirty".
        const joined = tokens[i + 1] === 'and' && (tokens[i + 2] in TENS || tokens[i + 2] in UNITS)
        if (joined) i += 1
        if (tokens[i + 1] in TENS) { value += TENS[tokens[i + 1]]; i += 1 }
        // A bare digit straight after "hundred" is usually the start of a dose pattern
        // ("five hundred one zero one"), so it is only added after "and" or after the tens.
        const last = UNITS[tokens[i + 1]]
        if (last >= 1 && (value % 100 !== 0 ? last <= 9 : joined) && !patternAt(i + 1)) { value += last; i += 1 }
        out.push(String(value))
      } else if (unit >= 1 && unit <= 9 && next in TENS) {
        out.push(String(unit * 100 + TENS[next]))
        i += 1
      } else {
        out.push(String(unit))
      }
    } else if (t in TENS) {
      let value = TENS[t]
      if (next in UNITS && UNITS[next] >= 1 && UNITS[next] <= 9 && !patternAt(i + 1)) { value += UNITS[next]; i += 1 }
      out.push(String(value))
    } else {
      out.push(t)
    }
  }
  return out
}

// "1 0 1" spoken as three digits becomes the usual morning-afternoon-night pattern "1-0-1".
function joinDosePattern(tokens) {
  const out = []
  for (let i = 0; i < tokens.length; i++) {
    const run = []
    while (run.length < 4 && /^[01]$/.test(tokens[i + run.length] ?? '')) run.push(tokens[i + run.length])
    if (run.length >= 3) {
      out.push(run.join('-'))
      i += run.length - 1
    } else {
      out.push(tokens[i])
    }
  }
  return out
}

export function normalise(text) {
  const cleaned = String(text || '')
    .toLowerCase()
    .replace(/\b([01])\s*-\s*([01])\s*-\s*([01])(?:\s*-\s*([01]))?\b/g, (_, a, b, c, d) => ` ${[a, b, c, d].filter((x) => x !== undefined).join('-')} `)
    .replace(/[,;:()!?]/g, ' ')
    .replace(/\.(?!\d)/g, ' ')
    .replace(/\bmilli\s?grams?\b|\bmgs\b/g, 'mg')
    .replace(/\bmilli\s?lit(?:er|re)s?\b|\bmls\b/g, 'ml')
    .replace(/\bmicro\s?grams?\b/g, 'mcg')
    .replace(/(\d)(mg|ml|mcg|gm|g|iu)\b/g, '$1 $2')
    .replace(/\bfor an? (day|week|month)\b/g, 'for 1 $1')
  return joinDosePattern(wordsToNumbers(cleaned.split(/\s+/).filter(Boolean)))
}

// A number is a strength when it is not counting times, days or hours.
function isStrengthAt(tokens, k) {
  if (!isNumber(tokens[k] ?? '')) return false
  if (TIME_WORDS.has(tokens[k + 1])) return false
  if (['for', 'every', 'x'].includes(tokens[k - 1])) return false
  return true
}

function findMedicineStarts(tokens) {
  const starts = []
  let i = 0
  while (i < tokens.length) {
    const t = tokens[i]
    let nameStart = -1
    let segStart = -1
    let form = ''

    if (t in FORMS && isNameWord(tokens[i + 1] ?? '')) {
      // "tablet pantoprazole ..."
      segStart = i
      nameStart = i + 1
      form = FORMS[t]
    } else if (KNOWN_MEDICINES.has(t)) {
      segStart = nameStart = i
    } else if (isNameWord(t) && (isStrengthAt(tokens, i + 1) || (tokens[i + 1] in FORMS && isStrengthAt(tokens, i + 2)))) {
      // An unknown name directly before a strength, e.g. "zerodol 100" or "ambroxol syrup 5 ml".
      segStart = nameStart = i
      // After the first medicine, earlier words belong to this name ("zerodol sp 100").
      if (starts.length > 0) {
        const floor = starts[starts.length - 1].nameEnd
        while (nameStart - 1 >= floor && isNameWord(tokens[nameStart - 1])) nameStart -= 1
        segStart = nameStart
      }
    }

    if (nameStart === -1) {
      i += 1
      continue
    }
    let nameEnd = Math.max(nameStart, i) + 1
    while (nameEnd < tokens.length && isNameWord(tokens[nameEnd])) nameEnd += 1
    starts.push({ segStart, nameStart, nameEnd, form })
    i = nameEnd
  }
  return starts
}

function frequencyOf(rest) {
  const pattern = rest.match(/\b[01]-[01]-[01](?:-[01])?\b/)
  if (pattern) return pattern[0]
  if (/\b(once a week|once weekly|weekly|every week)\b/.test(rest)) return 'WEEKLY'
  if (/\b(sos|when (needed|required|necessary)|if (needed|required|necessary)|as needed|only if)\b/.test(rest)) return 'SOS'
  if (/\b(4 times|qid|every 6 hours?)\b/.test(rest)) return '1-1-1-1'
  if (/\b(3 times|thrice|tds|tid|every 8 hours?)\b/.test(rest)) return '1-1-1'
  if (/\b(2 times|twice|bd|bid|every 12 hours?)\b/.test(rest)) return '1-0-1'
  const morning = /\bmorning\b/.test(rest)
  const afternoon = /\b(afternoon|noon)\b/.test(rest)
  const night = /\b(night|bedtime|hs)\b/.test(rest)
  if (morning || afternoon || night) return `${+morning}-${+afternoon}-${+night}`
  // Once a day with no time of day said: the doctor picks the time on screen if it matters.
  if (/\b(once|1 time|od|daily|every day)\b/.test(rest)) return 'OD'
  return ''
}

function foodOf(rest) {
  if (/\bafter (food|meals?|eating|breakfast|lunch|dinner)\b/.test(rest)) return 'after'
  if (/\b(before (food|meals?|eating|breakfast|lunch|dinner)|empty stomach)\b/.test(rest)) return 'before'
  return ''
}

const titleCase = (words) => words.map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ')
const sentenceCase = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : '')

function readMedicine(tokens, start, segEnd) {
  const name = titleCase(tokens.slice(start.nameStart, start.nameEnd))
  let k = start.nameEnd
  let form = start.form
  if (!form && tokens[k] in FORMS && k < segEnd) {
    form = FORMS[tokens[k]]
    k += 1
  }
  let strength = ''
  if (k < segEnd && isStrengthAt(tokens, k)) {
    strength = tokens[k]
    k += 1
    if (DOSE_UNITS.has(tokens[k]) && k < segEnd) {
      strength += ` ${tokens[k]}`
      k += 1
    }
  }
  const rest = tokens.slice(k, segEnd).join(' ')
  const duration = rest.match(/\b(\d+) (day|week|month)s?\b/)
  return {
    name,
    form,
    strength,
    freq: frequencyOf(rest),
    food: foodOf(rest),
    durationN: duration ? Number(duration[1]) : null,
    durationUnit: duration ? duration[2] : 'day',
  }
}

// Words that can make up an addition to a medicine already on screen, and nothing else.
const ADDITION_WORDS = new Set([
  'a', 'an', 'the', 'and', 'then', 'also', 'for', 'take', 'it', 'this', 'that', 'give', 'make', 'continue', 'tablet', 'medicine',
  'once', 'twice', 'thrice', 'daily', 'day', 'days', 'week', 'weeks', 'month', 'months', 'hour', 'hours', 'time', 'times', 'weekly',
  'after', 'before', 'food', 'meal', 'meals', 'eating', 'breakfast', 'lunch', 'dinner', 'empty', 'stomach',
  'morning', 'afternoon', 'noon', 'evening', 'night', 'bedtime', 'at', 'in', 'on', 'every', 'per', 'each', 'x',
  'sos', 'od', 'bd', 'bid', 'tds', 'tid', 'qid', 'hs', 'when', 'if', 'as', 'only', 'needed', 'required', 'necessary',
])

// "for five days", "after food", "one zero one": the doctor adding what was missed, without
// naming the medicine again. Returns the parts that were said, or null when the words say
// anything else (then they are read as a full dictation).
export function parseAddition(text) {
  const tokens = normalise(text)
  if (!tokens.length || tokens.length > 14) return null
  if (!tokens.every((t) => isNumber(t) || /^[01](-[01]){2,3}$/.test(t) || ADDITION_WORDS.has(t))) return null
  const rest = tokens.join(' ')
  const duration = rest.match(/\b(\d+) (day|week|month)s?\b/)
  const out = { freq: frequencyOf(rest), food: foodOf(rest), durationN: duration ? Number(duration[1]) : null, durationUnit: duration ? duration[2] : 'day' }
  return out.freq || out.food || out.durationN ? out : null
}

export function parseDictation(text) {
  let tokens = normalise(text)

  // Anything after "advice", "review after", "follow up" or "come back" is advice, not medicine.
  let advice = ''
  const joined = tokens.join(' ')
  const adviceAt = joined.search(/\b(advice|review (after|in)|follow up|come back)\b/)
  if (adviceAt !== -1) {
    advice = sentenceCase(joined.slice(adviceAt).replace(/^advice\s*(is\s+)?/, '').trim())
    tokens = joined.slice(0, adviceAt).split(/\s+/).filter(Boolean)
  }

  const starts = findMedicineStarts(tokens)
  const medicines = starts.map((start, n) => readMedicine(tokens, start, starts[n + 1]?.segStart ?? tokens.length))

  const diagnosisEnd = starts.length ? starts[0].segStart : tokens.length
  const diagnosis = tokens
    .slice(0, diagnosisEnd)
    .join(' ')
    .replace(/^(diagnosis( is)?|impression( is)?|it is|its|it's|this is|patient has|looks like)\s+/, '')
    .replace(/(?:^|\s+)(?:and|then|give|start|prescribe|add|also|with|plus)(?:\s+(?:and|then|give|start|prescribe|add|also|with|plus))*$/, '')
    .trim()

  return { diagnosis: sentenceCase(diagnosis), medicines, advice, source: 'rules' }
}
