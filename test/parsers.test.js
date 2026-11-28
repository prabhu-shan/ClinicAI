import test from 'node:test'
import assert from 'node:assert/strict'

import { parseDictation, parseAddition, normalise } from '../server/dictation.js'
import { parseVitals } from '../server/vitals.js'
import * as intake from '../server/intake.js'
import { instruction, shareText, doseParts } from '../public/rx-text.js'

test('dictation: the example from the plan', () => {
  const rx = parseDictation('viral fever, paracetamol 650, three times a day after food, five days')
  assert.equal(rx.diagnosis, 'Viral fever')
  assert.deepEqual(rx.medicines, [
    { name: 'Paracetamol', form: '', strength: '650', freq: '1-1-1', food: 'after', durationN: 5, durationUnit: 'day' },
  ])
})

test('dictation: no punctuation, two medicines, advice', () => {
  const rx = parseDictation(
    'acute gastritis tablet pantoprazole 40 mg once a day before food for five days and domperidone ten twice a day three days advice avoid spicy food review after one week',
  )
  assert.equal(rx.diagnosis, 'Acute gastritis')
  assert.equal(rx.medicines.length, 2)
  assert.deepEqual(rx.medicines[0], { name: 'Pantoprazole', form: 'Tablet', strength: '40 mg', freq: 'OD', food: 'before', durationN: 5, durationUnit: 'day' })
  assert.deepEqual(rx.medicines[1], { name: 'Domperidone', form: '', strength: '10', freq: '1-0-1', food: '', durationN: 3, durationUnit: 'day' })
  assert.equal(rx.advice, 'Avoid spicy food review after 1 week')
})

test('dictation: spoken dose pattern, night dose, unknown brand name', () => {
  const rx = parseDictation('upper respiratory infection azithromycin 500 one zero zero three days cetirizine 10 at night for a week zerodol sp 100 twice a day after food 3 days')
  assert.equal(rx.diagnosis, 'Upper respiratory infection')
  assert.deepEqual(rx.medicines.map((m) => [m.name, m.strength, m.freq, m.durationN, m.durationUnit]), [
    ['Azithromycin', '500', '1-0-0', 3, 'day'],
    ['Cetirizine', '10', '0-0-1', 1, 'week'],
    ['Zerodol Sp', '100', '1-0-1', 3, 'day'],
  ])
})

test('dictation: spoken strengths, syrup, when needed, weekly', () => {
  const rx = parseDictation('fever with cough paracetamol six fifty sos ambroxol syrup 5 ml three times a day five days vitamin d3 60000 once a week for 8 weeks')
  assert.deepEqual(rx.medicines.map((m) => [m.name, m.form, m.strength, m.freq]), [
    ['Paracetamol', '', '650', 'SOS'],
    ['Ambroxol', 'Syrup', '5 ml', '1-1-1'],
    ['Vitamin D3', '', '60000', 'WEEKLY'],
  ])
  assert.equal(rx.medicines[2].durationN, 8)
  assert.equal(rx.medicines[2].durationUnit, 'week')
})

test('dictation: findings and durations are not mistaken for medicines', () => {
  const rx = parseDictation('fever since 3 days bp 150 by 90 type 2 diabetes')
  assert.equal(rx.medicines.length, 0)
  assert.equal(rx.diagnosis, 'Fever since 3 days bp 150 by 90 type 2 diabetes')
})

test('dictation: nothing said gives an empty draft', () => {
  assert.deepEqual(parseDictation(''), { diagnosis: '', medicines: [], advice: '', source: 'rules' })
})

test('vitals: the example from the plan', () => {
  assert.deepEqual(parseVitals('BP 130 over 85, temperature 100.2, weight 68'), { bp: '130/85', temp: '100.2', weight: '68', pulse: '', spo2: '' })
  assert.deepEqual(parseVitals('blood pressure 120/80 pulse 82 spo2 98 temperature 99 point 4'), { bp: '120/80', temp: '99.4', weight: '', pulse: '82', spo2: '98' })
})

test('vitals: numbers written out as words, the way speech recognition returns them', () => {
  assert.deepEqual(parseVitals('B P one hundred and thirty over eighty five, Temperature one hundred point two, Weight sixty eight'), { bp: '130/85', temp: '100.2', weight: '68', pulse: '', spo2: '' })
  assert.deepEqual(parseVitals('BP one twenty over eighty, pulse seventy two, temperature ninety eight point six'), { bp: '120/80', temp: '98.6', weight: '', pulse: '72', spo2: '' })
  // A full stop after the last word, and a hyphenated number, must not cut the number short.
  assert.deepEqual(parseVitals('BP one hundred and thirty over eighty five, temperature one hundred point two, weight sixty eight.'), { bp: '130/85', temp: '100.2', weight: '68', pulse: '', spo2: '' })
  assert.deepEqual(parseVitals('B.P. 130/85. Temperature 100.2. Weight sixty-eight. Pulse 82.'), { bp: '130/85', temp: '100.2', weight: '68', pulse: '82', spo2: '' })
})

test('dictation: "six hundred and fifty" is one number, and a dose pattern after "hundred" is left alone', () => {
  assert.deepEqual(normalise('paracetamol six hundred and fifty one zero one after food'), ['paracetamol', '650', '1-0-1', 'after', 'food'])
  assert.deepEqual(normalise('paracetamol five hundred one zero one'), ['paracetamol', '500', '1-0-1'])
  assert.deepEqual(normalise('one hundred and two'), ['102'])
})

test('urgent symptoms are flagged in English, Tamil and mixed speech', () => {
  for (const text of ['I have chest pain since morning', 'நெஞ்சு வலி இருக்கு', 'nenju vali', 'chest la vali', 'difficulty in breathing', 'மூச்சு விட முடியவில்லை', 'moochu thinaral', 'breathing கஷ்டமா இருக்கு']) {
    assert.ok(intake.urgentReasons(text).length > 0, text)
  }
  for (const text of ['fever and headache', 'காய்ச்சல், தலை வலி', 'stomach pain', 'கால் வலி']) {
    assert.deepEqual(intake.urgentReasons(text), [], text)
  }
})

test('intake: full conversation in Tamil with one follow-up and a correction', () => {
  const s = intake.startSession('ta')
  const ask = () => intake.currentPrompt(s)

  assert.equal(ask().field, 'name')
  intake.answer(s, 'என் பெயர் முருகன்')
  assert.equal(ask().field, 'age')
  intake.answer(s, '45 வயசு')
  assert.equal(ask().field, 'problem')
  assert.deepEqual(intake.answer(s, ''), { empty: true })
  assert.equal(ask().field, 'problem', 'an empty answer does not move on')
  intake.answer(s, 'ரெண்டு நாளா காய்ச்சல்')
  assert.equal(ask().field, 'duration')
  intake.answer(s, 'ரெண்டு நாள்')
  assert.equal(ask().field, 'fu_fever', 'fever adds one follow-up')
  intake.answer(s, 'இருமல் இருக்கு')
  intake.answer(s, 'சர்க்கரை இருக்கு')
  assert.equal(ask().field, 'allergy')
  intake.answer(s, 'இல்லை')

  assert.equal(ask().kind, 'confirm')
  assert.ok(ask().say.includes('முருகன்'))
  assert.deepEqual(intake.answer(s, 'இல்லை, தவறு'), { wantsChange: true })
  assert.ok(intake.redo(s, 'age'))
  assert.equal(ask().field, 'age')
  intake.answer(s, '46')
  assert.equal(ask().kind, 'confirm', 'after a correction it returns to the read-back')
  assert.deepEqual(intake.answer(s, 'ஆமா சரி'), { confirmed: true })

  const visit = intake.buildVisit(s)
  assert.equal(visit.intake.name, 'முருகன்')
  assert.equal(visit.intake.age, 46)
  assert.equal(visit.urgent, false)
  assert.equal(visit.intake.followUps.length, 1)
})

test('intake: chest pain marks the visit urgent', () => {
  const s = intake.startSession('en')
  for (const text of ['My name is Ravi', 'sixty two', 'chest pain and sweating', 'since morning', 'in the middle', 'BP tablets', 'no']) intake.answer(s, text)
  const visit = intake.buildVisit(s)
  assert.equal(visit.intake.name, 'Ravi')
  assert.equal(visit.intake.age, 62)
  assert.equal(visit.urgent, true)
  assert.deepEqual(visit.urgentReasons, ['Chest pain'])
  assert.ok(intake.tokenLine('en', 4, true).includes('stay here'))
})

test('prescription wording in English and Tamil', () => {
  const med = { name: 'Paracetamol', form: 'Tablet', strength: '650', freq: '1-1-1', food: 'after', durationN: 5, durationUnit: 'day' }
  assert.equal(instruction(med, 'en'), 'Three times a day (morning, afternoon, night), after food, for 5 days')
  assert.equal(instruction(med, 'ta'), 'தினமும் மூன்று முறை (காலை, மதியம், இரவு), உணவுக்குப் பிறகு, 5 நாட்கள்')
  assert.equal(instruction({ freq: '0-0-1', food: '', durationN: 1, durationUnit: 'week' }, 'en'), 'Once a day (night), for 1 week')
  assert.equal(instruction({ freq: 'SOS' }, 'ta'), 'தேவைப்படும்போது மட்டும்')

  const text = shareText({ token: 7, day: '2026-11-27', lang: 'ta', intake: { name: 'முருகன்', age: 46 }, prescription: { diagnosis: 'Viral fever', medicines: [med], advice: 'Rest' } }, 'Demo Clinic')
  assert.ok(text.includes('1. Tablet Paracetamol 650 (1-1-1)'))
  assert.ok(text.includes('உணவுக்குப் பிறகு'))
  assert.ok(text.endsWith('Advice: Rest'))

  // Advice the doctor switched to Tamil goes out in Tamil, with the English after it.
  const switched = shareText({ token: 7, day: '2026-11-27', lang: 'ta', intake: { name: 'முருகன்', age: 46 }, prescription: { diagnosis: '', medicines: [med], advice: 'நன்றாக ஓய்வு எடுங்கள்', adviceLang: 'ta', adviceEn: 'Take good rest' } }, 'Demo Clinic')
  assert.ok(switched.endsWith('Advice: நன்றாக ஓய்வு எடுங்கள்\n(Take good rest)'))
})

test('each medicine line: when to take, food and duration at a glance', () => {
  const med = { freq: '1-0-1', food: 'after', durationN: 5, durationUnit: 'day' }
  assert.deepEqual(doseParts(med, 'en'), {
    code: '1-0-1',
    slots: [{ name: 'morning', count: 1 }, { name: 'afternoon', count: 0 }, { name: 'night', count: 1 }],
    how: '',
    food: 'after food',
    duration: 'for 5 days',
  })
  assert.deepEqual(doseParts(med, 'ta').slots.map((s) => s.name), ['காலை', 'மதியம்', 'இரவு'])
  assert.equal(doseParts(med, 'ta').food, 'உணவுக்குப் பிறகு')
  // Doses that are not a morning-afternoon-night pattern are given in words instead.
  assert.deepEqual(doseParts({ freq: 'SOS' }, 'en'), { code: '', slots: null, how: 'Only when needed', food: '', duration: '' })
  assert.equal(doseParts({ freq: 'OD', food: 'before' }, 'en').how, 'Once a day')
})

test('age: spoken Tamil numbers become a number', () => {
  const cases = {
    'முப்பத்தி நாலு.': 34, 'நாப்பத்தஞ்சு இருக்கும்': 45, 'இருபத்தைந்து': 25, 'முப்பத்தாறு வயசு': 36, 'இருபத்தி ரெண்டு': 22,
    'ஐம்பத்து மூன்று': 53, 'அம்பத்தி ஒண்ணு': 51, 'அறுபத்தேழு': 67, 'எழுபத்தெட்டு': 78, 'எண்பத்தொன்பது': 89, 'தொண்ணூற்று இரண்டு': 92,
    'முப்பது': 30, 'நாற்பது வயது': 40, 'அறுபது': 60, 'பதினெட்டு': 18, 'பன்னிரண்டு': 12, 'பத்தொன்பது': 19, 'பதினாறு': 16, 'பதினான்கு': 14,
    'பத்து': 10, 'ஏழு வயசு': 7, 'நூறு': 100, 'எனக்கு 62 வயசு': 62,
  }
  for (const [said, age] of Object.entries(cases)) assert.equal(intake.parseAge(said), age, said)
  assert.equal(intake.parseAge('தெரியல'), null)
  assert.equal(intake.parseAge('thirty four'), 34)
})

test('intake: the age is kept and read back as a number, without the full stop speech adds', () => {
  const s = intake.startSession('ta')
  intake.answer(s, 'பிரபு')
  intake.answer(s, 'முப்பத்தி நாலு.')
  intake.answer(s, 'வயிறு வலி.')
  assert.equal(s.answers.age, '34')
  assert.equal(s.answers.problem, 'வயிறு வலி')
  assert.equal(intake.buildVisit(s).intake.age, 34)
  // An age the rules cannot read is passed to the AI, even though it is short.
  const t = intake.startSession('ta')
  intake.answer(t, 'பிரபு')
  assert.equal(intake.wantsUnderstanding(t, 'தெரியல'), true)
  assert.equal(intake.wantsUnderstanding(t, 'முப்பத்தி நாலு'), false)
})

test('dictation: a few words that add to a medicine already on screen', () => {
  assert.deepEqual(parseAddition('for five days'), { freq: '', food: '', durationN: 5, durationUnit: 'day' })
  assert.deepEqual(parseAddition('Take it after food, twice a day for 2 weeks.'), { freq: '1-0-1', food: 'after', durationN: 2, durationUnit: 'week' })
  assert.equal(parseAddition('one zero one').freq, '1-0-1')
  // Anything that names a medicine, a finding or a diagnosis is a full dictation, not an addition.
  assert.equal(parseAddition('paracetamol for five days'), null)
  assert.equal(parseAddition('fever for 3 days'), null)
  assert.equal(parseAddition('bp 150 by 90'), null)
  assert.equal(parseAddition('drink water daily'), null)
  assert.equal(parseAddition(''), null)
})

test('name: "my name is" is left out, in English and Tamil, and real names are not cut', () => {
  const cases = {
    'என் பேர் தாரிணி': 'தாரிணி', 'என் பேரு லட்சுமி.': 'லட்சுமி', 'என் பெயர் முருகன்': 'முருகன்', 'என்னோட பேர் கவிதா': 'கவிதா',
    'எனது பெயர் பிரபு': 'பிரபு', 'பேர் ரவி': 'ரவி', 'நான் தாரிணி': 'தாரிணி', 'வணக்கம், என் பேர் தாரிணி': 'தாரிணி',
    'தாரிணி என் பேரு': 'தாரிணி', 'My name is Meena.': 'Meena', "I'm Ravi": 'Ravi', 'Myself Prabhu': 'Prabhu', 'Hello, this is Anita': 'Anita',
    'Ravi is my name': 'Ravi', 'en peru Lakshmi': 'Lakshmi', 'naan Kavitha': 'Kavitha',
    // Names that only look like a lead-in stay whole.
    'Nandini': 'Nandini', 'நான்சி': 'நான்சி', 'Perumal': 'Perumal', 'பேரரசு': 'பேரரசு', 'தாரிணி': 'தாரிணி',
  }
  for (const [said, name] of Object.entries(cases)) assert.equal(intake.cleanName(said), name, said)
})
