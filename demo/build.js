// Turns what record.js captured (out/run.json, out/frames) into out/nalam-demo.mp4.
//
//   node build.js
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const out = path.join(path.dirname(fileURLToPath(import.meta.url)), 'out')
const run = JSON.parse(fs.readFileSync(path.join(out, 'run.json'), 'utf8'))
const t0 = run.frames[0].at
const total = (run.endedAt - t0) / 1000

// Each captured frame is shown until the next one arrived.
const list = run.frames.map((f, i) => `file 'frames/${f.name}'\nduration ${(((run.frames[i + 1]?.at ?? run.endedAt) - f.at) / 1000).toFixed(4)}`)
list.push(`file 'frames/${run.frames.at(-1).name}'`)
fs.writeFileSync(path.join(out, 'frames.txt'), list.join('\n'))

const length = (file) => Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]).toString())
const cues = run.cues.map((c) => {
  const start = Math.max(0, (c.at - t0) / 1000)
  const full = length(c.file)
  const lasts = c.until ? Math.min(full, (c.until - c.at) / 1000) : full
  return { ...c, start, lasts }
}).filter((c) => !c.mute && c.lasts > 0.15 && c.start < total)

// The app's own voice is turned down while a person or the narrator is speaking over it.
const people = cues.filter((c) => c.kind !== 'app')
for (const c of cues) {
  const under = c.kind === 'app' && people.some((p) => p.start < c.start + c.lasts && c.start < p.start + p.lasts)
  c.volume = c.kind === 'app' ? (under ? 0.22 : 0.8) : 1
}

const inputs = cues.flatMap((c) => ['-i', c.file])
const chains = cues.map((c, i) => {
  const fade = Math.max(0, c.lasts - 0.12)
  return `[${i + 1}:a]atrim=0:${c.lasts.toFixed(3)},afade=t=out:st=${fade.toFixed(3)}:d=0.12,aresample=48000,aformat=channel_layouts=stereo,volume=${c.volume},adelay=${Math.round(c.start * 1000)}:all=1[a${i}]`
})
const mix = `${cues.map((_, i) => `[a${i}]`).join('')}amix=inputs=${cues.length}:normalize=0:dropout_transition=0,apad,atrim=0:${total.toFixed(3)},loudnorm=I=-16:TP=-1.5:LRA=11[mix]`

const target = path.join(out, 'nalam-demo.mp4')
execFileSync('ffmpeg', [
  '-y', '-v', 'error',
  '-f', 'concat', '-safe', '0', '-i', path.join(out, 'frames.txt'),
  ...inputs,
  '-filter_complex', [...chains, mix].join(';'),
  '-map', '0:v', '-map', '[mix]',
  '-fps_mode', 'cfr', '-r', '30', '-c:v', 'libx264', '-preset', 'slow', '-crf', '17', '-pix_fmt', 'yuv420p',
  '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-t', total.toFixed(3), '-movflags', '+faststart', target,
], { stdio: 'inherit', cwd: out })

const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`
console.log(`\nWrote ${target}\n${mmss(total)} long, ${run.frames.length} frames, ${cues.length} sound clips, ${(fs.statSync(target).size / 1e6).toFixed(1)} MB`)
if (total > 180) console.log('WARNING: longer than the 3 minute limit.')
if (run.failed) console.log(`WARNING: the run stopped early: ${run.failed}`)
