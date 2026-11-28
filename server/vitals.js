// Turns the nurse's spoken readings into fields.
// Example: "BP 130 over 85, temperature 100.2, weight 68, pulse 82".

import { wordsToNumbers } from './dictation.js'

export function parseVitals(text) {
  // Speech recognition often writes the numbers out ("B P one hundred and thirty over
  // eighty five, temperature one hundred point two"), so turn the words into digits first.
  const words = String(text || '')
    .toLowerCase()
    .replace(/\bb\s*\.?\s*p\b\.?/g, 'bp')
    // Commas, sentence-ending full stops ("sixty eight.") and the hyphen in "sixty-eight".
    .replace(/[,;!?]|\.(?!\d)|(?<=[a-z])-(?=[a-z])/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
  const t = wordsToNumbers(words).join(' ').replace(/\s+point\s+/g, '.')

  const pick = (pattern) => {
    const m = t.match(pattern)
    return m ? m.slice(1).filter(Boolean) : null
  }

  const bp = pick(/(?:\bbp\b|blood pressure|pressure)\D{0,15}(\d{2,3})\s*(?:over|by|on|\/|-|\s)\s*(\d{2,3})/)
  const temp = pick(/(?:temp\w*|fever)\D{0,15}(\d{2,3}(?:\.\d+)?)/)
  const weight = pick(/(?:weight|\bwt\b)\D{0,15}(\d{1,3}(?:\.\d+)?)/)
  const pulse = pick(/(?:pulse|heart rate)\D{0,15}(\d{2,3})/)
  const spo2 = pick(/(?:sp\s*o\s*2|oxygen|saturation)\D{0,15}(\d{2,3})/)

  return {
    bp: bp ? `${bp[0]}/${bp[1]}` : '',
    temp: temp ? temp[0] : '',
    weight: weight ? weight[0] : '',
    pulse: pulse ? pulse[0] : '',
    spo2: spo2 ? spo2[0] : '',
  }
}
