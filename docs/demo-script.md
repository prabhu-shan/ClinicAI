# Nalam demo video: script and timeline

The video follows one patient, Lakshmi, through one clinic visit: front desk, nurse, doctor, prescription. It is recorded from the real app by `demo/record.js` and assembled by `demo/build.js`. The draft runs 2:30, under the 3:00 limit. The times below are from that run; they move a little each time, because the app's own answers take as long as they take.

A line across the top of the video shows where Lakshmi is in her visit, and a short note at the top right says what each step saves.

## Voices

| Voice | Language | Clips | Notes |
|---|---|---|---|
| Narrator | English | N1 to N11 | Calm, plain, telling a story. The draft clips add up to about 63 seconds; keep yours under about 80 seconds in total so the video stays under 3:00 |
| Lakshmi, the patient, 52 | Tamil | P_name, P_age, P_problem, P_yes (heard); P_duration, P_fu_fever, P_history, P_allergy (sent to the app, not heard) | Older woman, everyday spoken Tamil |
| Nurse | English | S1 | Brisk |
| Doctor | English | D1 | Unhurried, a pause at each full stop |

To replace a draft voice, save your clip as `demo/voice/<code>.mp3` (for example `demo/voice/N1.mp3`). Any clip not supplied keeps its draft. The questions the tablet asks are the app's own recorded clips.

The exact words are in `demo/lines.js`; change them there and the captions follow.

## Timeline

| Time | Part of the story | On screen | Clip | Words |
|---|---|---|---|---|
| 0:00–0:10 | Who she is, and a visit today | Lakshmi, then three places each asking "What is the problem?" | N1 | This is Lakshmi, fifty-two, with a fever for three days. In most small clinics she explains it three times: at the desk, to the nurse, and again to the doctor. |
| 0:10–0:15 | What changes | The same picture: she says it once at the tablet; the nurse and the doctor read it | N2 | Here, she says it once, to a tablet at the front desk, in Tamil. |
| 0:15–0:27 | Front desk | The tablet asks her name. The camera moves in on the talk button | N3 | It asks one question at a time, and listens only while she holds the button, so other voices in the room are not picked up. |
| 0:27–0:41 | Front desk | Three questions, each answered by holding the button: name, age, problem | P_name, P_age, P_problem | லட்சுமி. · அம்பத்திரண்டு. · காய்ச்சல், இருமல் இருக்கு. |
| 0:41–0:54 | Front desk | The remaining four questions, marked "shortened" on screen | N4 | In the same way it asks how long, her other conditions, and allergies. |
| 0:54–1:07 | Front desk | The tablet reads the answers back; she says yes; token 4 | P_yes, N5 | ஆமா, சரி. · It reads everything back. She says yes, and gets her token. |
| 1:07–1:16 | If something is urgent | "Call the receptionist" is tapped; the nurse's screen shows that alert and one for another patient who said "chest pain" | N6 | If she needs help, one tap calls the receptionist. And if a patient says chest pain, staff are alerted at once. |
| 1:16–1:34 | Nurse | Lakshmi's answers on the nurse's screen; the readings are spoken and saved | N7, S1 | At the nurse's station, her answers are already on screen. The nurse only adds the readings, by voice. · BP 130 over 85, temperature 100.2, weight 68. |
| 1:34–1:41 | Doctor | Her words, the English summary and the readings | N8 | The doctor does not start from the beginning. Her words, a short English summary and the readings are in front of him. |
| 1:41–1:57 | Doctor | The doctor holds the button and dictates | D1 | Viral fever. Paracetamol 650, one zero one, after food, five days. Cetirizine 10 milligrams, at night, three days. |
| 1:57–2:11 | Doctor | Two medicine lines; each is confirmed; saved | N9 | He dictates instead of writing. Each medicine becomes one clear line, and he confirms every line before saving. |
| 2:11–2:22 | Prescription | The printed sheet in Tamil and English, then the text on her phone | N10 | Lakshmi gets a prescription she can read, in Tamil. The pharmacist sees one-zero-one: morning and night, after food, five days. Nothing to guess. |
| 2:22–2:30 | Close | Closing card with the four gains and the start command | N11 | She spoke once. Nobody asked twice. That is Nalam: check-in and prescriptions by voice. |

## English subtitles for the Tamil lines

| Clip | Subtitle |
|---|---|
| P_name | Lakshmi. |
| P_age | Fifty-two. |
| P_problem | Fever, and a cough. |
| P_duration | For three days. |
| P_fu_fever | A little body pain. |
| P_history | I have diabetes; I take metformin. |
| P_allergy | No, no allergies. |
| P_yes | Yes, that is right. |

## What is real and what is staged

- Real: a fresh copy of the app runs during the recording. Every transcript, answer, summary, medicine line, alert and prescription on screen is what it produced in that run.
- Staged: the pointer is moved by the script. Each spoken clip is sent to the app's speech service in place of a microphone recording. The opening picture, the journey line, the captions, the camera moves and the closing card are added around the app.
- Shortened: four of the seven questions are shown with a brief press and no waiting for the voices, and are marked "shortened" on screen. The app still receives and transcribes each full answer.

## Making the video again

From the `demo` folder, with both keys in `../.env` and ffmpeg installed:

```bash
node --env-file=../.env voices.js
```

```bash
node record.js
```

```bash
node build.js
```

The result is `demo/out/nalam-demo.mp4`.
