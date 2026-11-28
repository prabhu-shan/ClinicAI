// Every line spoken in the demo video, by clip code. The same text is in docs/demo-script.md.
// voice: who says it. sub: the English subtitle for a Tamil line.
// A clip saved as demo/voice/<code>.mp3 (for example from ElevenLabs) is used as it is;
// a missing one is generated as a draft with Sarvam's voices (demo/voices.js).
//
// The video follows one patient, Lakshmi, through one visit:
// front desk -> nurse -> doctor -> prescription.

export const VOICES = {
  narrator: { label: '', lang: 'en', speaker: 'shubh', pace: 1.0 },
  patient: { label: '👩🏽 Lakshmi', lang: 'ta', speaker: 'ritu', pace: 1.0 },
  nurse: { label: '👩🏽‍⚕️ Nurse', lang: 'en', speaker: 'priya', pace: 1.05 },
  doctor: { label: '👨🏽‍⚕️ Doctor', lang: 'en', speaker: 'rahul', pace: 0.95 },
}

export const LINES = {
  // The story so far.
  N1: { voice: 'narrator', text: 'This is Lakshmi, fifty-two, with a fever for three days. In most small clinics she explains it three times: at the desk, to the nurse, and again to the doctor.' },
  N2: { voice: 'narrator', text: 'Here, she says it once, to a tablet at the front desk, in Tamil.' },
  // Front desk.
  N3: { voice: 'narrator', text: 'It asks one question at a time, and listens only while she holds the button, so other voices in the room are not picked up.' },
  N4: { voice: 'narrator', text: 'In the same way it asks how long, her other conditions, and allergies.' },
  N5: { voice: 'narrator', text: 'It reads everything back. She says yes, and gets her token.' },
  N6: { voice: 'narrator', text: 'If she needs help, one tap calls the receptionist. And if a patient says chest pain, staff are alerted at once.' },
  // Nurse.
  N7: { voice: 'narrator', text: 'At the nurse\'s station, her answers are already on screen. The nurse only adds the readings, by voice.' },
  // Doctor.
  N8: { voice: 'narrator', text: 'The doctor does not start from the beginning. Her words, a short English summary and the readings are in front of him.' },
  N9: { voice: 'narrator', text: 'He dictates instead of writing. Each medicine becomes one clear line, and he confirms every line before saving.' },
  // Prescription.
  N10: { voice: 'narrator', text: 'Lakshmi gets a prescription she can read, in Tamil. The pharmacist sees one-zero-one: morning and night, after food, five days. Nothing to guess.' },
  N11: { voice: 'narrator', text: 'She spoke once. Nobody asked twice. That is Nalam: check-in and prescriptions by voice.' },

  // What Lakshmi says: one answer to each question.
  P_name: { voice: 'patient', text: 'லட்சுமி.', sub: 'Lakshmi.' },
  P_age: { voice: 'patient', text: 'அம்பத்திரண்டு.', sub: 'Fifty-two.' },
  P_problem: { voice: 'patient', text: 'காய்ச்சல், இருமல் இருக்கு.', sub: 'Fever, and a cough.' },
  P_duration: { voice: 'patient', text: 'மூணு நாளா இருக்கு.', sub: 'For three days.' },
  P_fu_fever: { voice: 'patient', text: 'உடம்பு வலி கொஞ்சம் இருக்கு.', sub: 'A little body pain.' },
  P_fu_cough: { voice: 'patient', text: 'தொண்டை வலி இல்ல.', sub: 'No throat pain.' },
  P_history: { voice: 'patient', text: 'sugar இருக்கு, metformin சாப்பிடுறேன்.', sub: 'I have diabetes; I take metformin.' },
  P_allergy: { voice: 'patient', text: 'இல்ல, அலர்ஜி எதுவும் இல்ல.', sub: 'No, no allergies.' },
  P_yes: { voice: 'patient', text: 'ஆமா, சரி.', sub: 'Yes, that is right.' },

  S1: { voice: 'nurse', text: 'BP 130 over 85, temperature 100.2, weight 68.' },
  D1: { voice: 'doctor', text: 'Viral fever. Paracetamol 650, one zero one, after food, five days. Cetirizine 10 milligrams, at night, three days.' },
}

// Which answer fits which question, by the question's id in server/intake.js.
export const ANSWER_FOR = {
  name: 'P_name', age: 'P_age', problem: 'P_problem', duration: 'P_duration',
  fu_fever: 'P_fu_fever', fu_cough: 'P_fu_cough', history: 'P_history', allergy: 'P_allergy',
}
