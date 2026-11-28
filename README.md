# Nalam

**Check-in and prescriptions by voice. A queue that keeps moving.**

Nalam (நலம்) is Tamil for wellbeing. It is a voice-first prototype for small clinics in India, built for Build for Bharat (Scaler × Wispr Flow), Round 2, theme: Healthcare access.

A small clinic loses time at every step of a visit. The same questions are asked at reception, by the nurse and by the doctor, one person at the desk holds up the queue, and the prescription is written by hand. With Nalam the patient answers the usual questions by voice at a front-desk tablet, in Tamil or English, and gets a token. The nurse and the doctor read those answers instead of asking again. If they say several things in one breath, the app sorts them and does not ask again. The doctor opens the token with the summary already there, dictates the diagnosis and medicines, checks what the app heard, and prints or shares a readable prescription with dosage instructions in the patient's language.

## For the judges

- **Live demo:** <https://nalam.kansovhq.com> (use made-up patients; it has no logins)
- **Demo video** (2 min 30 s): <https://youtu.be/61_ZLIyB9Ww>
- **Pitch deck:** [docs/pitch-deck.pdf](docs/pitch-deck.pdf)
- **Demo video script,** and what in the video is real and what is staged: [docs/demo-script.md](docs/demo-script.md)
- **Start the app:** the one command below. No keys are needed.

## Start it

```bash
git clone https://github.com/prabhu-shan/ClinicAI.git
cd ClinicAI
docker compose up --build
```

Then open <http://localhost:3000> in Chrome.

No keys or setup are needed. The home screen shows which speech and AI services this copy is using. If port 3000 is busy, use another one: `PORT=3210 docker compose up --build`.

Without Docker (Node 20 or newer):

```bash
npm install
npm start
```

## Try the flow

1. **Patient intake** (`/intake`). Choose தமிழ் or English. The app asks each question aloud. Hold the round button, speak, let go. It reads your answers back; say or tap "yes" to get a token.
2. **Nurse** (`/nurse`), optional. Open the token, hold the button and say "BP 130 over 85, temperature 100.2, weight 68". Check and save.
3. **Doctor** (`/doctor`). Open the token and read what the patient said. Hold the button and dictate, for example "viral fever, paracetamol 650, one zero one after food, five days". Each medicine becomes one line showing morning, afternoon and night (the 1-0-1 pattern), before or after food, and for how long. Tap a box to change it. If something was missed, hold the button again and say just that part ("for five days", "after food"), or name the medicine with the change. Press **Confirm this line** on each medicine, then **Confirm and save**.
4. **Prescription**. Open it to print, or send it as text on WhatsApp. Each medicine shows the 1-0-1 boxes and the instruction in Tamil and in English.

After the token appears, **Continue as the nurse** and **Skip to the doctor** open that token on the staff screens, and each staff screen links on to the next. These links are for trying the app out. On a real front-desk kiosk, open `/intake?kiosk=1` once: the patient screen then has no links away from it and clears itself 30 seconds after each token (`/intake?kiosk=0` undoes it).

No microphone? Every voice step has a "type instead" box, and the doctor screen has an **Add a sample patient** button, so the whole flow can be tried by typing.

Things to try at intake:

- Say "fever" or "காய்ச்சல்": the app asks one follow-up about cough and cold.
- With the AI service on, answer the first question with everything at once ("I am Meena, 38, headache and vomiting since last night, I took a Crocin"): the app fills name, age, problem and duration, keeps the Crocin under "Also said", and skips those questions.
- Say "chest pain" or "நெஞ்சு வலி": the token is flagged urgent and staff screens show an alert.
- Tap **Call the receptionist** at any time: staff screens show an alert.

## Speech and AI: three ways to run

The app picks the best one available when it starts, and says which on the home screen.

| | Speech (listening and speaking) | Understanding answers and dictation |
|---|---|---|
| **1. No keys, nothing reachable** | The browser's built-in speech (`ta-IN`, `en-IN`); the questions are pre-recorded clips | Built-in rules: each reply answers the question asked; `server/dictation.js` reads the dictation |
| **2. No keys, shared demo service reachable** | Sarvam AI, through the shared service | Claude, through the shared service |
| **3. Your own keys** (`SARVAM_API_KEY`, `ANTHROPIC_API_KEY`) | Sarvam AI `saaras:v4`, in code-mix mode for Tamil mixed with English | Claude: a fast model sorts each kiosk answer, a careful model reads the dictation and writes the English summary |

To set keys, copy `.env.example` to `.env`, fill it in, and start again. Keys are read from the environment only and are never committed.

### The shared demo service

So that the app can be tried in full without anyone handing out a key, a copy with no keys sends its speech and AI requests to one hosted copy of this same app, which holds the keys. That copy is at <https://nalam.kansovhq.com>, which is also the live demo. To use a different one, set `SHARED_AI_URL` to its address; set `SHARED_AI_URL=off` to send nothing out.

- Only speech and AI requests go there: short audio clips, lines to speak, and the text of answers and dictation. Visits, tokens and prescriptions stay on your machine. The hosted copy does not store what it is sent.
- The hosted copy offers narrow jobs with fixed prompts and short inputs (`/api/shared/*` in `server/index.js`), not a general proxy.
- Every paid call on a copy that holds keys is counted first (`server/limits.js`): a daily budget (`DAILY_BUDGET_RUPEES`, default 100), a per-visitor daily limit (`VISITOR_DAILY_CALLS`, default 300), and an off switch (`PAID_SERVICES=off`). The costs are estimates from the public price lists.

To host the shared copy yourself: deploy this repository with both keys, `SHARE_KEYS=on`, and `TRUST_PROXY=1` if it sits behind the host's proxy. The files used for the copy above, and the steps, are in [deploy/](deploy/README.md).

The **Speech test** page (`/lab`) runs the browser's speech and Sarvam on the same spoken sentence, side by side, and lets you pin either one.

### If a service is slow, costly or down

- The shared service is unreachable or its daily budget is used up: the app drops to way 1 above and says so on the home screen.
- Sarvam stops answering in the middle of a visit: speaking falls back to the browser voice at once; the clip being transcribed is lost, and the next press listens in the browser instead.
- Claude is down, slow (8 seconds for a kiosk answer, 20 for dictation) or declines: the built-in rules are used and the screen says so.
- Browser speech is not supported (Firefox): every step has a "type instead" box.
- Nothing in the core flow depends on a paid service.

## Guardrails

- **No medical advice at intake.** The script is fixed. It collects what the patient says and never comments on what the problem might be.
- **Urgent symptoms alert staff.** Chest pain or difficulty breathing, in English, Tamil or mixed speech, flags the token and raises an alert. The check is deliberately over-inclusive. It is a fixed word check that works without AI. The AI may add a flag from a short fixed list (fainting, heavy bleeding and so on); it can never remove one.
- **The AI only sorts words at intake.** It copies what the patient said into fields. Anything it returns that is not in the patient's own reply is dropped, the patient sees the result on the read-back screen, and follow-up questions come from a fixed list.
- **The doctor confirms every medicine line, then the whole prescription.** The app shows what it heard and every field is editable. A medicine with no frequency or duration is highlighted. Changing a confirmed line takes its confirmation off again, and the server refuses to save a prescription that has an unconfirmed line.
- **The app never suggests a medicine.** It only writes down what the doctor said. When Claude is used, any medicine name that is not in the doctor's own words is dropped and reported.
- **A repaired number is marked.** If speech recognition garbles a dose ("650 three times" heard as "653 times") and the AI repairs it, or a number in the form was not spoken as such, that field is highlighted and the doctor is asked to check it.
- **Advice stays in the doctor's words.** It is saved as dictated. For a Tamil-speaking patient the doctor can switch it to Tamil before saving: Claude translates it, the doctor sees and can edit the result or switch back, and the English is printed under it.
- **Dosage wording is not written by AI.** The Tamil and English instruction lines come from fixed templates (`public/rx-text.js`) filled with the confirmed fields.
- **A person is one tap away.** "Call the receptionist" is on every intake screen and is highlighted after two missed answers.
- **Push to talk.** The app listens only while the button is held.

## How it is built

```
server/
  index.js       HTTP routes and static files (Express)
  intake.js      the intake script in Tamil and English, follow-ups, urgent check
  dictation.js   doctor's dictation -> diagnosis, medicines, advice
  vitals.js      nurse's spoken readings -> fields
  store.js       visits and tokens, saved to data/visits.json
  services.js    chooses per job: own key, shared demo service, or fall back
  limits.js      daily budget and per-visitor limits for paid calls
  shared.js      talks to the shared demo service
  ai.js          Claude: sorts intake answers, English summary, dictation, advice translation
  speech.js      Sarvam speech to text and text to speech
public/
  intake, doctor, nurse, rx, lab   one HTML + JS pair per screen
  voice.js       push-to-talk and speaking, shared by every screen
  rx-text.js     dosage instructions in English and Tamil
  app.css        one stylesheet for every screen
  fonts/         Anek Tamil (SIL Open Font License), bundled so the app needs no font service
  audio/         the fixed questions, pre-recorded in Tamil and English
test/            node --test: parsers, the intake conversation with and without AI, limits
deploy/          how the hosted copy at nalam.kansovhq.com is run (not needed to try the app)
demo/            records the demo video by driving the real app (see docs/demo-script.md)
```

Run the tests with `npm test`.

### Pre-recorded question clips

The intake questions are fixed, so they are recorded once and shipped with the app in `public/audio`. The kiosk sounds the same on every device and asking a question costs nothing. The clips in the repository were generated with Sarvam's voice. If you change a question in `server/intake.js`, record it again: put files named `<lang>-<question>.mp3` in `public/audio` (for example `ta-name.mp3`, `en-problem.mp3`), or regenerate them all:

```bash
SARVAM_API_KEY=... node scripts/generate-audio.js
```

## Limits of this prototype

- Voice needs Chrome, Edge or Safari. Firefox has no speech recognition, so it falls back to typing.
- Browsers allow the microphone only on `localhost` or over HTTPS. To use a tablet or phone, deploy behind HTTPS.
- Browser speech recognition sends audio to the browser vendor's speech service. Sarvam speech and Claude receive the audio and text of each answer; nothing is anonymised in this prototype.
- With Sarvam listening there is no live text while the person speaks; the words appear when they let go of the button.
- Whether a device has a Tamil voice varies. If it has none, the questions are shown but not spoken, and the screen says so.
- There are no logins or roles. Anyone who opens the address can open any screen.
- One clinic, one day's queue, stored in a JSON file.

## Roadmap

Other Indian languages, patient history across visits, appointments and queue management, staff logins by mobile number, and links to pharmacy, lab and existing clinic record systems.
