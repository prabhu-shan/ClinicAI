// The shared demo service: another copy of this app, run by the project owner, that
// holds the Sarvam and Claude keys. A copy started with no keys sends its speech and
// AI requests there, so the app can be tried in full without anyone handing out a key.
// Nothing secret is stored here or in the repository: only that copy's public address.
// If it cannot be reached, or its daily budget is used up, callers fall back to
// browser speech and the built-in rules.

// The address of the hosted copy. SHARED_AI_URL overrides it, and SHARED_AI_URL=off
// stops this copy from sending anything out.
const DEFAULT_URL = 'https://nalam.kansovhq.com'

export function sharedUrl() {
  // The copy that shares its keys is the end of the line: it never forwards to another copy.
  if (process.env.SHARE_KEYS === 'on') return ''
  const value = (process.env.SHARED_AI_URL || DEFAULT_URL).trim()
  return value && value !== 'off' ? value.replace(/\/+$/, '') : ''
}

let cached = { at: 0, value: { speech: false, ai: false } }

// What the shared service can do for us right now. Asked at most once a minute.
export async function sharedStatus() {
  const url = sharedUrl()
  if (!url) return { speech: false, ai: false }
  if (Date.now() - cached.at < 60_000) return cached.value
  let value = { speech: false, ai: false }
  try {
    const response = await fetch(`${url}/api/shared/status`, { signal: AbortSignal.timeout(4000) })
    if (response.ok) {
      const data = await response.json()
      value = { speech: Boolean(data.speech), ai: Boolean(data.ai) }
    }
  } catch {
    // Unreachable: treated the same as switched off.
  }
  cached = { at: Date.now(), value }
  return value
}

// A refusal or failure should be noticed straight away, not a minute later.
export function forgetSharedStatus() {
  cached.at = 0
}

// POST to one of the shared endpoints. body is a plain object (sent as JSON) or a Buffer.
// Returns the fetch Response when it succeeded; throws an Error with .status otherwise.
export async function sharedCall(path, body, { contentType = 'application/json', timeout = 25_000 } = {}) {
  const response = await fetch(`${sharedUrl()}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': contentType },
    body: Buffer.isBuffer(body) ? body : JSON.stringify(body),
    signal: AbortSignal.timeout(timeout),
  })
  if (response.ok) return response
  forgetSharedStatus()
  let message = `shared service returned ${response.status}`
  try {
    message = (await response.json()).error || message
  } catch {
    // Not JSON: keep the status line.
  }
  throw Object.assign(new Error(message), { status: response.status })
}
