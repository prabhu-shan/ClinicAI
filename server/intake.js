// The patient intake conversation: a fixed script, asked aloud one question at a time.
// It only collects what the patient says. It never comments on what the problem might be.
//
// When the AI service is available, each longer reply is first sorted into fields
// (see understandIntake in ai.js), so a patient who says their name, age and problem
// in one breath is not asked for them again. Without it, each reply simply answers
// the question that was asked. The questions, the read-back and the urgent-word check
// are the same either way.
import crypto from 'node:crypto'

// Every line the app speaks, in both languages. Kept short on purpose.
export const LINES = {
  en: {
    name: 'What is your name?',
    age: 'How old are you?',
    problem: 'What problem brings you here today?',
    duration: 'How long have you had this?',
    fu_fever: 'Do you also have cough, cold or body pain?',
    fu_cough: 'Do you have fever or throat pain along with it?',
    fu_pain: 'Where exactly is the pain?',
    fu_stomach: 'How many times since yesterday? Are you able to eat and drink?',
    history: 'Do you have diabetes, blood pressure or any other condition? Do you take any medicine every day?',
    allergy: 'Are you allergic to any medicine?',
    confirm_ask: 'Is this correct?',
    retry: 'Sorry, I did not catch that. Hold the button and speak.',
    help: 'We have called the receptionist. Please wait a moment.',
  },
  ta: {
    name: 'உங்கள் பெயர் என்ன?',
    age: 'உங்கள் வயது என்ன?',
    problem: 'இன்று என்ன பிரச்சனைக்காக வந்திருக்கிறீர்கள்?',
    duration: 'இது எத்தனை நாட்களாக இருக்கிறது?',
    fu_fever: 'இருமல், சளி அல்லது உடல் வலி இருக்கிறதா?',
    fu_cough: 'இதனுடன் காய்ச்சல் அல்லது தொண்டை வலி இருக்கிறதா?',
    fu_pain: 'வலி எந்த இடத்தில் இருக்கிறது?',
    fu_stomach: 'நேற்றிலிருந்து எத்தனை முறை? சாப்பிட, தண்ணீர் குடிக்க முடிகிறதா?',
    history: 'சர்க்கரை, இரத்த அழுத்தம் போன்ற வேறு நோய்கள் உள்ளதா? தினமும் ஏதாவது மருந்து சாப்பிடுகிறீர்களா?',
    allergy: 'எந்த மருந்துக்காவது அலர்ஜி இருக்கிறதா?',
    confirm_ask: 'இது சரியா?',
    retry: 'மன்னிக்கவும், கேட்கவில்லை. பொத்தானை அழுத்திப் பிடித்துக்கொண்டு பேசுங்கள்.',
    help: 'ஊழியரை அழைத்துள்ளோம். சற்று காத்திருங்கள்.',
  },
}

// Labels for the read-back screen (patient's language) and the doctor's screen (English).
export const LABELS = {
  en: {
    name: 'Name', age: 'Age', problem: 'Problem', duration: 'How long',
    fu_fever: 'Cough, cold or body pain', fu_cough: 'Fever or throat pain', fu_pain: 'Where the pain is',
    fu_stomach: 'How often, eating and drinking', history: 'Other conditions and daily medicines',
    allergy: 'Medicine allergy', other: 'Also said',
  },
  ta: {
    name: 'பெயர்', age: 'வயது', problem: 'பிரச்சனை', duration: 'எவ்வளவு நாட்களாக',
    fu_fever: 'இருமல், சளி, உடல் வலி', fu_cough: 'காய்ச்சல், தொண்டை வலி', fu_pain: 'வலி இருக்கும் இடம்',
    fu_stomach: 'எத்தனை முறை, சாப்பாடு', history: 'வேறு நோய்கள், தினசரி மருந்துகள்',
    allergy: 'மருந்து அலர்ஜி', other: 'மேலும் சொன்னது',
  },
}

const BASE_ORDER = ['name', 'age', 'problem', 'duration', 'history', 'allergy']

// One complaint-specific follow-up at most, chosen from what the patient said.
// Patterns cover English, Tamil script and Tamil typed or heard in Latin letters.
const FOLLOW_UPS = [
  ['fu_fever', /fever|temperature|காய்ச்சல்|ஜுரம்|சுரம்|kaa?ich+al|kaa?ychal|juram|jwaram/i],
  ['fu_stomach', /vomit|loose\s*motion|diarrh|stomach|வயிறு|வயிற்று|வாந்தி|பேதி|vayi[rt]|vaanthi|vanthi|bedhi/i],
  ['fu_cough', /cough|cold|இருமல்|சளி|irumal|sali\b/i],
  ['fu_pain', /pain|ache|வலி|vali\b/i],
]

// Symptoms that should bring staff to the patient straight away.
// Deliberately over-inclusive: "no chest pain" is flagged too, and a person decides.
const URGENT = [
  ['Chest pain', /chest.{0,12}(pain|tight|pressure|heav|vali|வலி)|(நெஞ்சு|நெஞ்சில|மார்பு|மார்பில).{0,14}(வலி|pain)|nenj\w*.{0,6}(vali|pain)|maar[bp]\w*.{0,6}vali/i],
  ['Difficulty breathing', /breathless|short(ness)?\s+of\s+breath|(difficult\w*|trouble|hard|can'?t|cannot|unable|not able).{0,20}breath|breath\w*.{0,20}(difficult|problem|trouble|issue|கஷ்ட|முடிய|சிரம|kasht|mudiya)|மூச்சு.{0,22}(திணற|முடிய|வாங்கு|சிரம|கஷ்ட|அடை)|moo?ch+u\w*.{0,20}(thinar|mudiya|vaang|kasht|adai|siram)/i],
]

const YES = /\b(yes|yeah|yep|correct|right|ok|okay|sari|seri|aa?maa?m?)\b|ஆம்|ஆமா|சரி/i
const NO = /\b(no|nope|wrong|change|incorrect|illa|illai|thappu)\b|இல்லை|இல்ல|தவறு|தப்பு|மாற்ற/i

const sessions = new Map()

export function startSession(lang) {
  const session = {
    id: crypto.randomUUID(),
    lang: lang === 'ta' ? 'ta' : 'en',
    order: [...BASE_ORDER],
    pos: 0,
    answers: {},
    // Reasons to bring staff, raised by the AI on top of the word check below. Never removed.
    flags: [],
    // Questions already asked a second time, so no question is asked more than twice.
    reasked: [],
    redo: null,
    stage: 'ask',
    startedAt: Date.now(),
  }
  sessions.set(session.id, session)
  // Abandoned sessions should not pile up on a kiosk that runs all day.
  for (const [id, s] of sessions) if (Date.now() - s.startedAt > 60 * 60 * 1000) sessions.delete(id)
  return session
}

export const getSession = (id) => sessions.get(id) || null
export const endSession = (id) => sessions.delete(id)

export function followUpFor(text) {
  const hit = FOLLOW_UPS.find(([, pattern]) => pattern.test(text))
  return hit ? hit[0] : null
}

export function urgentReasons(text) {
  return URGENT.filter(([, pattern]) => pattern.test(text)).map(([reason]) => reason)
}

// "My name is ...", "என் பேர் ...", "நான் ...", "... is my name": keep only the name.
// Each lead-in must be followed by a space, so a name that merely starts the same way
// ("Nandini", "நான்சி") is left alone.
const NAME_LEAD = /^\s*(?:(?:hi|hello|vanakkam|வணக்கம்)[\s,.!]+)?(?:my name is|my name's|myself|i am|i'm|this is|name is|(?:(?:என்|எனது|என்னுடைய|என்னோட|எங்க)\s+)?(?:பெயரு|பெயர்|பேரு|பேர்)|நான்|(?:(?:en|enoda|ennoda|ennudaiya)\s+)?(?:peyar|peru|per)|naan)(?:[\s:,-]+|$)/iu
const NAME_TAIL = /[\s,]+(?:is my name|(?:(?:என்|எனது|என்னுடைய|என்னோட)\s+)?(?:பெயரு|பெயர்|பேரு|பேர்))\s*$/iu

export function cleanName(text) {
  return String(text)
    .trim()
    .replace(/[.,!?।]+$/g, '')
    .replace(NAME_LEAD, '')
    .replace(NAME_TAIL, '')
    .replace(/[.,!?।]+$/g, '')
    .trim()
}

const UNITS = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 }
const TENS = { twenty: 20, thirty: 30, forty: 40, fourty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 }

// Spoken Tamil numbers up to 100, in the written and the everyday forms
// ("முப்பத்தி நாலு", "நாப்பத்தஞ்சு", "இருபத்தைந்து"). Speech recognition often writes an age this way.
const TA_UNITS = [
  [9, /[ஒொ](ன்பது|ம்பது|ன்போது)/],
  [1, /[ஒொ](ன்று|ண்ணு|ன்னு)/],
  [2, /ரண்டு|ரெண்டு/],
  [3, /மூன்று|மூணு|மூனு/],
  [4, /நான்கு|நாலு/],
  [5, /ஐந்து|ைந்து|அஞ்சு|ஞ்சு/],
  [6, /ஆறு|ாறு/],
  [7, /ஏழு|ேழு/],
  [8, /எட்டு|ெட்டு/],
]
const TA_TEENS = [
  [11, /பதினொ/], [12, /பன்ன/], [13, /பதிமூ/], [14, /பதினான்|பதினால/], [15, /பதினை|பதினஞ்/],
  [16, /பதினாறு/], [17, /பதினேழு/], [18, /பதினெட்டு/], [19, /பத்தொன்ப|பத்தொம்ப/],
]
// Each ten matches alone ("முப்பது") or as the start of a longer number ("முப்பத்...").
const TA_TENS = [
  [20, /இரு[பவ](து|த்)/], [30, /முப்ப(து|த்)/], [40, /நா(ற்|ப்)ப(து|த்)/], [50, /[ஐஅ]ம்ப(து|த்)/], [60, /அறு[பவ](து|த்)/],
  [70, /எழு[பவ](து|த்)/], [80, /எ(ண்|ம்)ப(து|த்)/], [90, /தொ(ண்ணூ|ன்னூ)(று|ற்ற|த்த)/],
]

export function parseTamilNumber(text) {
  const t = String(text || '').normalize('NFC')
  // Tens first: "எண்பத்தொன்பது" (89) contains the word for 19.
  for (const [tens, pattern] of TA_TENS) {
    const hit = t.match(pattern)
    if (!hit) continue
    // The unit, if any, follows straight after: "முப்பத்தி நாலு", "முப்பத்தாறு".
    const rest = t.slice(hit.index + hit[0].length, hit.index + hit[0].length + 12)
    const unit = TA_UNITS.find(([, p]) => p.test(rest))
    return tens + (unit ? unit[0] : 0)
  }
  for (const [n, pattern] of TA_TEENS) if (pattern.test(t)) return n
  if (/நூறு/.test(t)) return 100
  if (/பத்து/.test(t)) return 10
  const unit = TA_UNITS.find(([, p]) => p.test(t))
  return unit ? unit[0] : null
}

// Age in years, from digits, English number words or Tamil number words.
// Returns null when unsure, and the patient's own words are shown instead.
export function parseAge(text) {
  const digits = text.match(/\d{1,3}/)
  if (digits) {
    const n = Number(digits[0])
    return n > 0 && n <= 120 ? n : null
  }
  if (/[\u0B80-\u0BFF]/.test(text)) return parseTamilNumber(text)
  let total = null
  for (const word of text.toLowerCase().split(/[^a-z]+/)) {
    if (word in TENS) total = (total ?? 0) + TENS[word]
    else if (word in UNITS) total = (total ?? 0) + UNITS[word]
  }
  return total !== null && total > 0 && total <= 120 ? total : null
}

function readBack(session) {
  const { lang, answers } = session
  const label = LABELS[lang]
  const spoken = ['name', 'age', 'problem', 'duration']
    .filter((f) => answers[f])
    .map((f) => `${label[f]}: ${answers[f]}.`)
    .join(' ')
  const intro = lang === 'ta' ? 'நீங்கள் சொன்னது.' : 'Here is what I heard.'
  return `${intro} ${spoken} ${LINES[lang].confirm_ask}`
}

// What the kiosk should show and say right now.
export function currentPrompt(session) {
  const { lang } = session
  if (session.stage === 'ask') {
    const field = session.redo ?? session.order[session.pos]
    return {
      kind: 'question',
      field,
      say: LINES[lang][field],
      clip: `${lang}-${field}`,
      step: session.redo ? session.order.indexOf(field) + 1 : session.pos + 1,
      total: session.order.length,
    }
  }
  return {
    kind: 'confirm',
    say: readBack(session),
    items: [
      ...session.order
        .filter((f) => session.answers[f])
        .map((f) => ({ field: f, label: LABELS[lang][f], value: session.answers[f] })),
      // Extra things the patient said. Shown so they can see it was noted; there is no question to redo.
      ...(session.answers.other ? [{ field: 'other', label: LABELS[lang].other, value: session.answers.other, fixed: true }] : []),
    ],
  }
}

// Whether a reply is worth sending to the AI: a longer reply to a question, not a yes or no.
// A reply of a few words can only be the answer to what was asked.
export function wantsUnderstanding(session, rawText) {
  if (session.stage !== 'ask') return false
  const text = String(rawText || '').trim()
  // An age the rules cannot read as a number is worth asking the AI about, however short.
  const field = session.redo ?? session.order[session.pos]
  if (field === 'age' && text && parseAge(text) === null) return true
  return text.split(/\s+/).length > 3
}

// What the AI needs to sort one reply. The question text is looked up here, never taken from a caller.
export function understandingRequest(lang, field, reply, missing = []) {
  const known = [...BASE_ORDER, ...FOLLOW_UPS.map(([id]) => id)]
  if (!known.includes(field)) return null
  return {
    lang: lang === 'ta' ? 'ta' : 'en',
    field,
    question: LINES.en[field],
    reply: String(reply || '').slice(0, 800),
    missing: missing.filter((f) => BASE_ORDER.includes(f)),
    followUps: Object.fromEntries(FOLLOW_UPS.map(([id]) => [id, LINES.en[id]])),
  }
}

// How one answer is kept: a name without "my name is", an age as a number when it can be
// read as one, and no full stop that speech recognition added at the end.
function tidy(field, value) {
  const text = String(value).trim().replace(/[.।]+$/, '').trim() || String(value).trim()
  if (field === 'name') return cleanName(text) || text
  if (field === 'age') return String(parseAge(text) ?? text)
  return text
}

// Record one spoken answer and move the conversation on.
// understood is the AI's sorting of this reply, or null to take the reply as the answer.
// Returns { confirmed: true } once the patient says the read-back is right.
export function answer(session, rawText, understood = null) {
  const text = String(rawText || '').trim()
  if (!text) return { empty: true }

  if (session.stage === 'confirm') {
    if (NO.test(text)) return { wantsChange: true }
    if (YES.test(text)) return { confirmed: true }
    return { unclear: true }
  }

  const { answers } = session
  const field = session.redo ?? session.order[session.pos]
  const hadProblem = Boolean(answers.problem)
  const extras = Object.entries(understood?.fields || {}).filter(([f, v]) => BASE_ORDER.includes(f) && f !== field && v && !answers[f])

  // The patient talked about something else instead of answering. Keep what they said
  // and ask this question once more; a second time, their words are taken as the answer.
  const dodged = understood && !understood.asked && (extras.length || understood.other) && !session.redo && !session.reasked.includes(field)
  if (dodged) session.reasked.push(field)
  else answers[field] = tidy(field, understood?.asked || text)

  for (const [f, value] of extras) answers[f] = tidy(f, value)
  if (understood?.other) answers.other = [answers.other, understood.other].filter(Boolean).join('. ')
  if (understood?.urgent && !session.flags.includes(understood.urgent)) session.flags.push(understood.urgent)
  const also = extras.map(([f]) => f)

  if (session.redo) {
    session.redo = null
    session.stage = 'confirm'
    return { also }
  }

  // One follow-up at most, from the fixed list: the AI's pick when it made one, else the word match.
  if (!hadProblem && answers.problem && !session.order.some((f) => f.startsWith('fu_'))) {
    const pick = understood?.followUp === 'none' ? null : understood?.followUp || followUpFor(answers.problem)
    if (pick && LINES.en[pick]) session.order.splice(session.order.indexOf('duration') + 1, 0, pick)
  }

  // Move to the next question that has no answer yet.
  while (session.pos < session.order.length && answers[session.order[session.pos]]) session.pos += 1
  if (session.pos >= session.order.length) session.stage = 'confirm'
  return { also, asking: dodged ? 'again' : undefined }
}

// The patient tapped one answer on the read-back screen to say it again.
export function redo(session, field) {
  if (!session.order.includes(field)) return false
  session.redo = field
  session.stage = 'ask'
  return true
}

// Turn a confirmed conversation into the record the nurse and doctor read.
export function buildVisit(session) {
  const a = session.answers
  const everything = Object.values(a).join(' . ')
  // The word check is the floor. The AI can add a reason; it can never take one away.
  const reasons = [...new Set([...urgentReasons(everything), ...session.flags])]
  return {
    lang: session.lang,
    urgent: reasons.length > 0,
    urgentReasons: reasons,
    intake: {
      name: a.name || '',
      age: parseAge(a.age || ''),
      ageText: a.age || '',
      problem: a.problem || '',
      duration: a.duration || '',
      history: a.history || '',
      allergy: a.allergy || '',
      other: a.other || '',
      followUps: session.order
        .filter((f) => f.startsWith('fu_') && a[f])
        .map((f) => ({ id: f, question: LINES.en[f], answer: a[f] })),
    },
  }
}

// What the kiosk says when it hands over the token. No advice, only where to wait.
export function tokenLine(lang, token, urgent) {
  if (lang === 'ta') {
    return urgent
      ? `நன்றி. உங்கள் டோக்கன் எண் ${token}. தயவுசெய்து இங்கேயே இருங்கள். ஊழியர் ஒருவர் இப்போதே உங்களிடம் வருவார்.`
      : `நன்றி. உங்கள் டோக்கன் எண் ${token}. தயவுசெய்து அமருங்கள்.`
  }
  return urgent
    ? `Thank you. Your token number is ${token}. Please stay here. A staff member will come to you right away.`
    : `Thank you. Your token number is ${token}. Please take a seat.`
}
