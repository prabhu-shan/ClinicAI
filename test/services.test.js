// The AI-assisted intake, the spend limits and the "no key" path. No network is used:
// the AI's sorting of a reply is passed in as plain data.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

// Usage is written to DATA_DIR; keep the tests out of the project's data folder.
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'clinic-test-'))
delete process.env.ANTHROPIC_API_KEY
delete process.env.SARVAM_API_KEY
delete process.env.SHARE_KEYS
// The tests must never reach the hosted copy.
process.env.SHARED_AI_URL = 'off'

const intake = await import('../server/intake.js')
const limits = await import('../server/limits.js')
const services = await import('../server/services.js')
const { instruction } = await import('../public/rx-text.js')

const sorted = (asked, extra = {}) => ({ asked, fields: {}, other: '', followUp: '', urgent: '', ...extra })

test('intake with AI: one reply fills several fields and those questions are skipped', () => {
  const s = intake.startSession('en')
  const result = intake.answer(s, 'I am Ravi, 52 years old, fever for three days, took a Dolo yesterday', sorted('I am Ravi', {
    fields: { age: '52', problem: 'fever', duration: 'three days' },
    other: 'took a Dolo yesterday',
    followUp: 'fu_fever',
  }))
  assert.deepEqual(result.also, ['age', 'problem', 'duration'])
  assert.equal(s.answers.name, 'Ravi')
  // Age, problem and duration are not asked. The follow-up the AI picked comes next.
  assert.equal(intake.currentPrompt(s).field, 'fu_fever')
  intake.answer(s, 'a little cough')
  assert.equal(intake.currentPrompt(s).field, 'history')
  intake.answer(s, 'no')
  intake.answer(s, 'no')
  const prompt = intake.currentPrompt(s)
  assert.equal(prompt.kind, 'confirm')
  assert.deepEqual(prompt.items.at(-1), { field: 'other', label: 'Also said', value: 'took a Dolo yesterday', fixed: true })
  assert.equal(intake.buildVisit(s).intake.other, 'took a Dolo yesterday')
})

test('intake with AI: "none" means no follow-up, even when the word match would ask one', () => {
  const s = intake.startSession('en')
  intake.answer(s, 'Ravi')
  intake.answer(s, '52')
  intake.answer(s, 'fever with cough and body pain since Monday', sorted('fever with cough and body pain', { fields: { duration: 'since Monday' }, followUp: 'none' }))
  assert.equal(s.order.some((f) => f.startsWith('fu_')), false)
  assert.equal(intake.currentPrompt(s).field, 'history')
})

test('intake with AI: an answer about something else is kept, and the question is asked once more', () => {
  const s = intake.startSession('en')
  intake.answer(s, 'Ravi')
  const first = intake.answer(s, 'my stomach is hurting a lot today', sorted('', { fields: { problem: 'my stomach is hurting a lot' } }))
  assert.equal(first.asking, 'again')
  assert.equal(s.answers.problem, 'my stomach is hurting a lot')
  assert.equal(intake.currentPrompt(s).field, 'age')
  // The second time, whatever is said is taken as the answer, so the patient is never stuck.
  intake.answer(s, 'I really do not know my age', sorted('', { other: 'I really do not know my age' }))
  assert.equal(s.answers.age, 'I really do not know my age')
  assert.notEqual(intake.currentPrompt(s).field, 'age')
})

test('intake with AI: the AI can add an urgent flag but the word check still stands alone', () => {
  const s = intake.startSession('en')
  intake.answer(s, 'Ravi')
  intake.answer(s, '52')
  intake.answer(s, 'I passed out at home this morning', sorted('I passed out at home this morning', { urgent: 'Fainting' }))
  assert.deepEqual(intake.buildVisit(s).urgentReasons, ['Fainting'])

  const t = intake.startSession('en')
  intake.answer(t, 'Ravi')
  intake.answer(t, '52')
  // The AI says nothing is urgent. The word check flags it anyway.
  intake.answer(t, 'bad chest pain since morning', sorted('bad chest pain since morning'))
  assert.deepEqual(intake.buildVisit(t).urgentReasons, ['Chest pain'])
})

test('intake: only longer replies to a question are sent to the AI', () => {
  const s = intake.startSession('en')
  assert.equal(intake.wantsUnderstanding(s, 'Ravi'), false)
  assert.equal(intake.wantsUnderstanding(s, 'I am Ravi and I have a fever'), true)
  assert.equal(intake.understandingRequest('en', 'not-a-question', 'hello there everyone'), null)
  assert.equal(intake.understandingRequest('ta', 'age', 'x').question, 'How old are you?')
})

test('limits: the daily budget, the per-visitor limit and the off switch each refuse a call', () => {
  limits.resetUsage()
  process.env.DAILY_BUDGET_RUPEES = '1'
  process.env.VISITOR_DAILY_CALLS = '2'
  assert.equal(limits.refusal('a'), null)
  limits.countCall('a')
  limits.countCall('a')
  assert.match(limits.refusal('a'), /this device/)
  assert.equal(limits.refusal('b'), null)
  limits.addSpend(100)
  assert.match(limits.refusal('b'), /budget/)
  limits.resetUsage()
  process.env.PAID_SERVICES = 'off'
  assert.match(limits.refusal('b'), /switched off/)
  delete process.env.PAID_SERVICES
  delete process.env.DAILY_BUDGET_RUPEES
  delete process.env.VISITOR_DAILY_CALLS
})

test('limits: cost estimates are in the right range', () => {
  // A 10 second clip at a typical bitrate, a 200 character line, one small model call.
  assert.equal(limits.cost.stt(40_000), 9)
  assert.equal(limits.cost.tts(200), 60)
  assert.ok(limits.cost.llm({ model: 'claude-haiku-5-5', input: 1000, output: 300 }) < 5)
})

test('services: with no key and no shared service, every paid job says so and nothing is sent', async () => {
  assert.deepEqual(await services.availability(), { speech: null, ai: null })
  await assert.rejects(services.transcribe('a', Buffer.from('x'), 'audio/webm', 'ta'), { code: 'off' })
  await assert.rejects(services.synthesise('a', 'hello', 'en'), { code: 'off' })
  await assert.rejects(services.dictation('a', 'paracetamol'), { code: 'off' })
})

test('services: a key with the budget used up counts as not available', async () => {
  limits.resetUsage()
  process.env.ANTHROPIC_API_KEY = 'test-key-never-used'
  process.env.DAILY_BUDGET_RUPEES = '0'
  assert.equal((await services.availability()).ai, null)
  await assert.rejects(services.dictation('a', 'paracetamol'), { code: 'limit' })
  delete process.env.ANTHROPIC_API_KEY
  delete process.env.DAILY_BUDGET_RUPEES
})

test('prescription wording: once a day with no time of day', () => {
  const med = { freq: 'OD', food: 'after', durationN: 3, durationUnit: 'day' }
  assert.equal(instruction(med, 'en'), 'Once a day, after food, for 3 days')
  assert.equal(instruction(med, 'ta'), 'தினமும் ஒரு முறை, உணவுக்குப் பிறகு, 3 நாட்கள்')
})
