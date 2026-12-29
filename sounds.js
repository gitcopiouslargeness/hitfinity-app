"use strict";

// Every sound the game makes, built from plain tones so nothing is copied from anywhere.

// Each note is: pitch in Hz, when it starts and how long it lasts in seconds, its wave shape, how loud it is, and the
// pitch it slides to, if it slides.
const SOUNDS = {
  // The clip is over.
  chime: [[784, 0, 0.9, "sine", 0.4], [1175, 0.18, 0.9, "sine", 0.4]],
  // Quick and rising.
  right: [
    [523, 0, 0.16, "triangle", 0.5], [659, 0.11, 0.16, "triangle", 0.5], [784, 0.22, 0.16, "triangle", 0.5],
    [1047, 0.33, 0.75, "triangle", 0.45], [1319, 0.33, 0.75, "triangle", 0.25], [2093, 0.33, 0.5, "sine", 0.12],
  ],
  // Two low buzzes, the second one lower. The buzz carries on small speakers, which can't play deep notes.
  wrong: [
    [220, 0, 0.3, "sawtooth", 0.4], [233, 0, 0.3, "sawtooth", 0.3],
    [156, 0.36, 0.7, "sawtooth", 0.4], [165, 0.36, 0.7, "sawtooth", 0.3],
  ],
  // Nobody wins or loses: the same note twice.
  unsettled: [[587, 0, 0.3, "sine", 0.45], [587, 0.3, 0.75, "sine", 0.45]],
  // One of the last seconds: short, like a clock.
  tick: [[1568, 0, 0.12, "triangle", 0.6]],
  // The ball on the wheel.
  click: [[2100, 0, 0.04, "triangle", 0.5]],
  // Match point: three slow heartbeats, each a "lub" and a softer "dub". The short higher note in each carries on small speakers.
  heartbeat: [0, 0.8, 1.6].flatMap((at) => [
    [120, at, 0.16, "sine", 0.7, 58], [240, at, 0.09, "triangle", 0.3, 110],
    [100, at + 0.22, 0.2, "sine", 0.52, 50], [200, at + 0.22, 0.09, "triangle", 0.22, 95],
  ]),
  // The winner.
  win: [
    [392, 0, 0.17, "triangle", 0.5], [523, 0.15, 0.17, "triangle", 0.5], [659, 0.3, 0.17, "triangle", 0.5],
    [784, 0.45, 0.38, "triangle", 0.5], [659, 0.83, 0.17, "triangle", 0.45],
    [784, 1, 1.4, "triangle", 0.28], [1047, 1, 1.4, "triangle", 0.35], [1319, 1, 1.4, "triangle", 0.22], [2093, 1, 1, "sine", 0.08],
  ],
};
const LEAD_S = 0.15; // Before every sound, so a speaker that is awake loses nothing.
const WAKE_S = 0.6; // The same, for a speaker that may be asleep.
const HISS = 0.0004; // Too quiet to hear, but enough to keep a Bluetooth speaker awake.

let audio = null;
let hiss = null;
let playing = []; // The notes of the last sound.

// Phones allow sound only after a tap, so this is called from one.
function wakeAudio() {
  audio ??= new AudioContext();
  audio.resume();
}

function scheduleSound(context, name, at) {
  return SOUNDS[name].map(([pitch, delay, length, shape, loudness, slideTo]) => {
    const start = at + delay;
    const tone = context.createOscillator();
    const volume = context.createGain();
    tone.type = shape;
    tone.frequency.setValueAtTime(pitch, start);
    if (slideTo) tone.frequency.exponentialRampToValueAtTime(slideTo, start + length);
    volume.gain.setValueAtTime(0.0001, start);
    volume.gain.exponentialRampToValueAtTime(loudness, start + 0.02);
    // A buzz holds, then stops. The others ring out.
    if (shape === "sawtooth") volume.gain.setValueAtTime(loudness, start + length * 0.7);
    volume.gain.exponentialRampToValueAtTime(0.0001, start + length);
    tone.connect(volume).connect(context.destination);
    tone.start(start);
    tone.stop(start + length + 0.05);
    return tone;
  });
}

function playSound(name) {
  wakeAudio();
  playing = scheduleSound(audio, name, audio.currentTime + (hiss ? LEAD_S : WAKE_S));
}

// Cuts off the last sound, so nothing plays over the video.
function hush() {
  for (const tone of playing) tone.stop();
  playing = [];
}

// Bluetooth speakers doze off in silence and then miss the start of the next sound.
function keepSpeakerAwake() {
  if (!audio || hiss) return;
  const noise = audio.createBuffer(1, audio.sampleRate, audio.sampleRate);
  const samples = noise.getChannelData(0);
  for (let i = 0; i < samples.length; i++) samples[i] = (Math.random() * 2 - 1) * HISS;
  hiss = audio.createBufferSource();
  hiss.buffer = noise;
  hiss.loop = true;
  hiss.connect(audio.destination);
  hiss.start();
}

function letSpeakerSleep() {
  hiss?.stop();
  hiss = null;
}
