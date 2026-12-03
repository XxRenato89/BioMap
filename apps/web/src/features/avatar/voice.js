/*
 * Voz de Quibar: la de ElevenLabs, que la API sintetiza y guarda en caché
 * (POST /api/tts). Sin ella (sin clave o sin red) se usa la del navegador:
 * una voz femenina/ligera en español, tono alto y algo rápida.
 */
export const QUIBAR_PITCH = 1.7;
export const QUIBAR_RATE = 1.1;

// Voces ligeras conocidas (Windows, Edge, Chrome, Android, macOS).
const LIGHT_VOICES =
  /catalina|dalia|elena|sabina|helena|laura|paulina|monica|mónica|soledad|ximena|salome|salomé|google español|female|mujer/i;
const MALE_VOICES = /lorenzo|raul|raúl|pablo|jorge|diego|tomas|tomás|alvaro|álvaro|male|hombre/i;

const langRank = (lang = '') => {
  const l = lang.toLowerCase();
  if (l === 'es-cl') return 0;
  if (/^es-(419|mx|us|ar|co|pe)$/.test(l)) return 1;
  if (l.startsWith('es')) return 2;
  return 9;
};

const genderRank = (name) => (LIGHT_VOICES.test(name) ? 0 : MALE_VOICES.test(name) ? 2 : 1);

/* Las voces "Online"/Google se sintetizan en la nube y quedan mudas sin internet. */
const offlineRank = (v) => (v.localService === false || /online|google/i.test(v.name) ? 1 : 0);

/**
 * Elige la voz en español que más suena a niño. Sin internet solo sirven las
 * instaladas en el equipo, así que esas van primero; luego ligera, luego Chile.
 */
export function pickQuibarVoice(voices, online = globalThis.navigator?.onLine ?? true) {
  const spanish = voices.filter((v) => langRank(v.lang) < 9);
  spanish.sort(
    (a, b) =>
      (online ? 0 : offlineRank(a) - offlineRank(b)) ||
      genderRank(a.name) - genderRank(b.name) ||
      langRank(a.lang) - langRank(b.lang),
  );
  return spanish[0] ?? null;
}

/** Dice el texto con la voz del navegador. Espera a que el navegador cargue sus voces. */
export function speakWithBrowser(text, synth = window.speechSynthesis) {
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = 'es-CL';
  utterance.pitch = QUIBAR_PITCH;
  utterance.rate = QUIBAR_RATE;

  const speak = () => {
    const voice = pickQuibarVoice(synth.getVoices());
    if (voice) {
      utterance.voice = voice;
      utterance.lang = voice.lang;
    }
    synth.speak(utterance);
  };

  if (synth.getVoices().length) speak();
  else synth.addEventListener('voiceschanged', speak, { once: true });
  return () => synth.removeEventListener('voiceschanged', speak);
}

/* Se apaga si la API avisa que no tiene la voz configurada: no se vuelve a pedir. */
let serverVoice = true;

/* Audios pre-generados con la voz de Quibar (PJ Amigable v2) para frases fijas. */
const STATIC_CLIPS = {
  '¡Hola! Soy Quibar, tu guía. Toca un lugar del mapa y te llevo corriendo.':
    '/audio/quibar-hola.wav',
};

/**
 * Dice el texto con la voz de Quibar: clip pre-generado si existe, el audio de
 * la API si está disponible o, si no, la voz del navegador. Devuelve cómo callarlo.
 *
 * @param {string} text
 * @param {{ synth?: SpeechSynthesis, fetchImpl?: typeof fetch, createAudio?: (url: string) => HTMLAudioElement }} [options]
 * @returns {() => void}
 */
export function speakAsQuibar(
  text,
  { synth = window.speechSynthesis, fetchImpl = fetch, createAudio = (url) => new Audio(url) } = {},
) {
  let stopped = false;
  let audio = null;
  let url = null;
  let stopBrowser = () => {};
  const browser = () => {
    if (!stopped && synth) stopBrowser = speakWithBrowser(text, synth);
  };
  const playApiOrBrowser = () => {
    if (!serverVoice) {
      browser();
      return;
    }
    fetchImpl('/api/tts', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text }),
    })
      .then(async (response) => {
        if (response.status === 503) serverVoice = false;
        if (!response.ok) throw new Error(`tts ${response.status}`);
        const blob = await response.blob();
        if (stopped) return;
        url = URL.createObjectURL(blob);
        audio = createAudio(url);
        await audio.play();
      })
      .catch(browser);
  };

  const staticClip = STATIC_CLIPS[text];
  if (staticClip) {
    audio = createAudio(staticClip);
    Promise.resolve(audio.play()).catch(() => {
      if (!stopped) playApiOrBrowser();
    });
  } else {
    playApiOrBrowser();
  }

  return () => {
    stopped = true;
    audio?.pause();
    if (url) URL.revokeObjectURL(url);
    stopBrowser();
  };
}
