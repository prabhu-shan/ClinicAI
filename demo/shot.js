// Prints the captured frame nearest to each time given (seconds), and makes a contact sheet.
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
const out = path.join(path.dirname(fileURLToPath(import.meta.url)), 'out')
const run = JSON.parse(fs.readFileSync(path.join(out, 'run.json'), 'utf8'))
const t0 = run.frames[0].at
const times = process.argv.slice(2).map(Number)
const picks = times.map((t) => run.frames.reduce((best, f) => (Math.abs(f.at - t0 - t * 1000) < Math.abs(best.at - t0 - t * 1000) ? f : best)))
const inputs = picks.flatMap((f) => ['-i', path.join(out, 'frames', f.name)])
const cols = Math.min(3, picks.length), rows = Math.ceil(picks.length / cols)
const filter = `${picks.map((_, i) => `[${i}:v]scale=960:-1[v${i}]`).join(';')};${picks.map((_, i) => `[v${i}]`).join('')}xstack=inputs=${picks.length}:layout=${picks.map((_, i) => `${(i % cols) * 960}_${Math.floor(i / cols) * 540}`).join('|')}[o]`
const sheet = path.join(out, `sheet-${times.join('_')}.jpg`)
if (picks.length === 1) fs.copyFileSync(path.join(out, 'frames', picks[0].name), sheet)
else execFileSync('ffmpeg', ['-y', '-v', 'error', ...inputs, '-filter_complex', filter, '-map', '[o]', '-q:v', '3', sheet])
console.log(sheet)
