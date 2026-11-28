// Claude does four narrow jobs, and only restates what a person said:
//   1. understand each spoken intake answer, so a patient who says several things
//      at once is not asked for them again
//   2. rewrite the finished intake as a short English summary for the doctor
//   3. structure the doctor's dictation into prescription fields
//   4. translate the doctor's advice into the patient's language, when the doctor asks for it
// It is told not to diagnose or suggest treatment. What it returns is checked against
// the words that were actually spoken, and a person confirms it on screen.
// Used when ANTHROPIC_API_KEY is set; see services.js for what happens without one.
import Anthropic from '@anthropic-ai/sdk'
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod'
import { z } from 'zod'
import { normalise } from './dictation.js'

// The careful model reads the dictation and writes the summary. The fast model
// understands kiosk answers, where the patient is standing and waiting.
const MODEL = process.env.CLAUDE_MODEL || 'claude-opus-5-5'
const FAST_MODEL = process.env.CLAUDE_FAST_MODEL || 'claude-haiku-5-5'

export const aiEnabled = () => Boolean(process.env.ANTHROPIC_API_KEY)

// services.js sets this to add each call's token use to the daily spend.
let reportUsage = () => {}
export function onUsage(fn) {
  reportUsage = fn
}

let client = null
function getClient() {
  // Created on first use so the server starts without a key.
  client ??= new Anthropic({ timeout: 20_000, maxRetries: 1 })
  return client
}

async function extract(system, user, schema, { fast = false } = {}) {
  const model = fast ? FAST_MODEL : MODEL
  const request = {
    model,
    max_tokens: fast ? 2000 : 8000,
    system,
    messages: [{ role: 'user', content: user }],
    output_config: { effort: 'low', format: zodOutputFormat(schema) },
  }
  // Haiku answers fastest with thinking off. Opus does not allow turning it off.
  if (/haiku/.test(model)) request.thinking = { type: 'disabled' }
  const response = await getClient().messages.parse(request, fast ? { timeout: 8_000, maxRetries: 0 } : undefined)
  reportUsage({ model, input: response.usage?.input_tokens || 0, output: response.usage?.output_tokens || 0 })
  if (response.stop_reason === 'refusal' || !response.parsed_output) {
    throw new Error(`no structured answer (stop_reason: ${response.stop_reason})`)
  }
  return response.parsed_output
}

export function describeError(error) {
  if (error instanceof Anthropic.AuthenticationError) return 'the Anthropic key was rejected'
  if (error instanceof Anthropic.RateLimitError) return 'the Anthropic rate limit was reached'
  if (error instanceof Anthropic.APIError) return `Anthropic API error ${error.status ?? ''}`.trim()
  return error?.message || 'unknown error'
}

// ---- 1. Understanding one intake answer ------------------------------------

export const INTAKE_FIELDS = ['name', 'age', 'problem', 'duration', 'history', 'allergy']
export const FOLLOW_UP_IDS = ['fu_fever', 'fu_cough', 'fu_pain', 'fu_stomach']
// The only reasons the model may use to flag a patient. Staff decide what to do.
export const URGENT_LABELS = ['Chest pain', 'Difficulty breathing', 'Fainting', 'Heavy bleeding', 'Sudden weakness on one side', 'Seizure']

const said = (what) => z.string().describe(`${what} Copy the patient's own words in the script they used. Empty if they did not say it in this reply.`)

const Understanding = z.object({
  asked: z.string().describe("The part of the reply that answers the question that was asked, in the patient's own words and script. Empty if the reply does not answer it."),
  name: said("The patient's name only, without 'my name is'."),
  age: z.string().describe('Age in years as digits, e.g. "45". Empty if not said in this reply.'),
  problem: said('The health problem that brought them here today, with any related symptoms they mention.'),
  duration: said('How long they have had the problem.'),
  history: said('Existing conditions such as diabetes or blood pressure, and medicines they take every day.'),
  allergy: said('Any medicine allergy, or that they have none.'),
  other: said('Anything else in the reply the doctor may want to know that fits none of the fields above, such as a medicine already tried.'),
  follow_up: z.string().describe(`The one follow-up question worth asking, by id, or "none". Choose only when the problem is now known, and choose "none" if the patient has already given that information.`),
  urgent: z.string().describe(`One of: ${URGENT_LABELS.join(', ')}. Only if the patient describes having it now. Otherwise empty.`),
})

const UNDERSTAND_SYSTEM = `You help a clinic front desk in Tamil Nadu. A patient is answering a fixed list of intake questions by voice, in Tamil, English or a mix. You are given one question and the patient's spoken reply, as text from speech recognition, so expect small errors.

Patients often say more than they were asked. Sort the reply into the fields so the patient is not asked again for something they already said.

Rules:
- Copy the patient's own words. Do not translate, summarise, correct or add anything. The one exception is age, which you write as digits.
- Put the answer to the question that was asked in "asked", not in the named field for it.
- Fill a named field only when the patient clearly stated it in this reply. A guess is worse than an empty field, because an empty field is simply asked next.
- If the patient says they do not know or have none, that is an answer: copy it.
- Never comment on what the problem might be and never suggest anything. You only sort words.`

// input: { lang, field, question, reply, missing: [field ids still unanswered], followUps: { id: question } }
// Returns only values that can be traced to the reply; anything else is dropped.
export async function understandIntake(input) {
  const followUps = Object.entries(input.followUps || {}).map(([id, q]) => `${id}: ${q}`).join('\n')
  const user = [
    `Question asked (field "${input.field}"): ${input.question}`,
    `Fields still unanswered: ${(input.missing || []).join(', ') || 'none'}`,
    `Follow-up questions to choose from:\n${followUps || 'none'}`,
    `Patient's reply:\n${input.reply}`,
  ].join('\n\n')
  const out = await extract(UNDERSTAND_SYSTEM, user, Understanding, { fast: true })

  const heard = words(input.reply)
  const keep = (value) => (traceable(value, heard) ? value.trim() : '')
  const fields = {}
  for (const field of INTAKE_FIELDS) {
    if (field === input.field) continue
    const value = field === 'age' ? ageDigits(out.age) : keep(out[field])
    if (value) fields[field] = value
  }
  return {
    asked: input.field === 'age' ? ageDigits(out.asked) || keep(out.asked) : keep(out.asked),
    fields,
    other: keep(out.other),
    followUp: FOLLOW_UP_IDS.includes(out.follow_up) ? out.follow_up : out.follow_up === 'none' ? 'none' : '',
    urgent: oneOf(out.urgent, URGENT_LABELS),
  }
}

const words = (text) => new Set(String(text).toLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean))

// Guardrail: a value counts only if most of its words were actually in the reply.
function traceable(value, heard) {
  const list = [...words(value)]
  if (!list.length) return false
  return list.filter((w) => heard.has(w)).length / list.length >= 0.7
}

function ageDigits(value) {
  const n = Number(String(value).match(/\d{1,3}/)?.[0])
  return n > 0 && n <= 120 ? String(n) : ''
}

// ---- 2. English summary for the doctor --------------------------------------

const IntakeSummary = z.object({
  summary: z.string().describe('Two or three plain English sentences restating what the patient reported.'),
  name_in_english: z.string().describe("The patient's name in Latin letters."),
  age_years: z.string().describe('Age in digits, or an empty string if it is unclear.'),
})

const INTAKE_SYSTEM = `You help a clinic front desk in Tamil Nadu. A patient answered a fixed set of intake questions by voice, in Tamil, English or a mix. The text comes from speech recognition, so expect small errors.

Write a short English summary for the doctor to read before the patient sits down. Restate only what the patient reported: the complaint, how long, related symptoms, existing conditions, regular medicines and allergies. If an answer is unclear or looks misheard, say that it is unclear instead of guessing.

Do not name a possible diagnosis or cause, and do not suggest tests, medicines or advice. The doctor does that.`

export async function summariseIntake(intake) {
  const answers = [
    ['Name', intake.name],
    ['Age', intake.ageText],
    ['Problem', intake.problem],
    ['How long', intake.duration],
    ...intake.followUps.map((f) => [f.question, f.answer]),
    ['Other conditions and daily medicines', intake.history],
    ['Medicine allergy', intake.allergy],
    ['Also said', intake.other],
  ]
    .filter(([, value]) => value)
    .map(([label, value]) => `${label}: ${value}`)
    .join('\n')
  const out = await extract(INTAKE_SYSTEM, `The patient's answers:\n\n${answers}`, IntakeSummary)
  return { text: out.summary, nameEnglish: out.name_in_english, ageYears: out.age_years }
}

// ---- 3. The doctor's dictation ----------------------------------------------

const FORMS = ['Tablet', 'Capsule', 'Syrup', 'Injection', 'Ointment', 'Cream', 'Gel', 'Lotion', 'Drops', 'Inhaler', 'Sachet']
const FREQS = ['OD', '1-0-0', '0-1-0', '0-0-1', '1-0-1', '1-1-0', '0-1-1', '1-1-1', '1-1-1-1', 'SOS', 'WEEKLY']
// What the doctor can be asked to look at again, by field.
const CHECKABLE = { name: 'name', strength: 'strength', frequency: 'freq', food: 'food', duration: 'duration' }
// A value outside the allowed list is treated as "not said", so the doctor is asked to fill it in.
const oneOf = (value, allowed) => (allowed.includes(value) ? value : '')

const Dictation = z.object({
  diagnosis: z.string(),
  medicines: z.array(
    z.object({
      name: z.string().describe('Medicine name exactly as dictated.'),
      form: z.string().describe(`One of: ${FORMS.join(', ')}. Empty if not said.`),
      strength: z.string().describe('Strength as dictated, e.g. "650" or "5 ml". Empty if not said.'),
      frequency: z.string().describe(`One of: ${FREQS.join(', ')}. The dashed codes are morning-afternoon-night. Use OD for once a day when the time of day was not said. Empty if not said.`),
      food: z.string().describe('"after" or "before" food. Empty if not said.'),
      duration_number: z.string().describe('Digits only. Empty if not said.'),
      duration_unit: z.string().describe('"day", "week" or "month".'),
      unsure: z.array(z.string()).describe('Fields of this medicine you repaired or inferred because the text was garbled or ambiguous: any of name, strength, frequency, food, duration. Empty when the doctor said them plainly.'),
    }),
  ),
  advice: z.string(),
})

const DICTATION_SYSTEM = `A doctor in an Indian clinic dictated a diagnosis and prescription. The text comes from speech recognition, so there is no punctuation and drug names may be slightly misspelled.

Put what the doctor said into the fields. Use only what was dictated: leave a field empty when the doctor did not say it, and never add a medicine, strength, frequency or duration of your own. Keep each medicine name as dictated, correcting only an obvious spelling slip of the same drug.

Doctors often give the dose as a morning-afternoon-night pattern, spoken as "one zero one" and sometimes transcribed as "1 0 1" or "101": that is 1-0-1.

Speech recognition sometimes runs numbers together, for example "650 three times a day" heard as "653 times a day". You may repair such a slip when only one reading makes sense, but then list that field under "unsure" so the doctor is asked to look at it. The doctor reviews every field on screen before saving.`

// Returns the structured draft, any medicine the model returned that was not in the
// transcript, and for each medicine the fields the doctor should look at again.
export async function structureDictation(text) {
  const out = await extract(DICTATION_SYSTEM, `Dictation:\n\n${text}`, Dictation)
  const heard = text.toLowerCase().replace(/[^a-z0-9]+/g, ' ')
  // Numbers as the rule parser reads them ("six fifty" -> 650), to check the model's numbers against.
  const numbers = new Set(normalise(text).join(' ').match(/\d+(?:\.\d+)?/g) || [])
  const medicines = []
  const dropped = []
  for (const med of out.medicines) {
    // Guardrail: a medicine must trace back to the doctor's own words.
    const firstWord = med.name.toLowerCase().split(/[^a-z0-9]+/).find(Boolean) || ''
    const stem = firstWord.slice(0, Math.max(4, firstWord.length - 2))
    if (!stem || !heard.includes(stem)) {
      dropped.push(med.name)
      continue
    }
    const durationN = Number(med.duration_number) || null
    // Flag what the model says it repaired, and any number that was not spoken as such.
    const check = new Set((med.unsure || []).map((field) => CHECKABLE[field]).filter(Boolean))
    const strengthNumber = med.strength.match(/\d+(?:\.\d+)?/)?.[0]
    if (strengthNumber && !numbers.has(strengthNumber)) check.add('strength')
    if (durationN && !numbers.has(String(durationN))) check.add('duration')
    medicines.push({
      name: med.name,
      form: oneOf(med.form, FORMS),
      strength: med.strength,
      freq: oneOf(med.frequency, FREQS),
      food: oneOf(med.food, ['after', 'before']),
      durationN,
      durationUnit: oneOf(med.duration_unit, ['day', 'week', 'month']) || 'day',
      check: [...check],
    })
  }
  return { diagnosis: out.diagnosis, medicines, advice: out.advice, source: 'ai', dropped }
}

// ---- 4. The doctor's advice in the patient's language -------------------------

const LANGUAGE_NAMES = { ta: 'Tamil' }
export const canTranslateTo = (lang) => lang in LANGUAGE_NAMES

const Translation = z.object({
  translation: z.string().describe("The advice in the patient's language, and nothing else."),
})

// Only done when the doctor switches the advice to the patient's language. The doctor sees
// the result on screen and can edit it or switch back before saving.
export async function translateAdvice(text, lang) {
  const language = LANGUAGE_NAMES[lang]
  if (!language) throw new Error(`cannot translate to "${lang}"`)
  const system = `A doctor in an Indian clinic wrote advice for a patient in English. Translate it into simple, everyday ${language} that a patient with little schooling can follow.

Translate only what is written. Do not add, remove, soften or explain anything, and do not add advice of your own. Keep medicine names, numbers, units and times exactly as they are; a medicine name may stay in Latin letters.`
  const out = await extract(system, `Advice:\n\n${text}`, Translation)
  return { text: out.translation.trim() }
}
