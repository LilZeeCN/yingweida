const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const vm = require('node:vm');

// Run the component's playback handlers with controllable media and React state.
const app = readFileSync(join(__dirname, '../web-src/app.jsx'), 'utf8');
const start = app.indexOf('  function stopTutorSpeech(');
const end = app.indexOf('\n  async function ', app.indexOf('async function handlePlayTutorAudio(') + 1);
assert.ok(start >= 0 && end > start);

function playback() {
  const players = [];
  const spoken = [];
  const cloudCalls = [];
  class Audio {
    constructor() { players.push(this); }
    play() { return new Promise((resolve, reject) => Object.assign(this, { resolve, reject })); }
    pause() {}
    load() {}
    removeAttribute() {}
  }
  const state = {
    Audio, coachEngine: 'pro', activeTutorAudioKey: null, tutorAudioLoadingKey: null,
    tutorSpeechSeq: { current: 0 }, tutorAudioRef: { current: null }, tutorTtsNoticeShown: { current: false },
    SpeechSynthesisUtterance: class { constructor(text) { this.text = text; } },
    setActiveTutorAudioKey(update) {
      state.activeTutorAudioKey = typeof update === 'function' ? update(state.activeTutorAudioKey) : update;
    },
    setTutorAudioLoadingKey(update) { state.tutorAudioLoadingKey = update; },
    showToast() {},
    window: {
      useCloudProxyMode: () => true, __ywdCloudStatus: { isProUnlocked: true },
      async cloudAiTts(text) { cloudCalls.push(text); return { ok: true, audioDataUrl: 'mock-audio' }; },
      speechSynthesis: { cancel() {}, getVoices: () => [], speak: (utterance) => spoken.push(utterance.text) },
    },
  };
  vm.runInNewContext(app.slice(start, end), state);
  return { state, players, spoken, cloudCalls, play: state.handlePlayTutorAudio };
}

test('a delayed failure from a cancelled cached track leaves the new track playing without requesting TTS', async () => {
  const { state, players, cloudCalls, play } = playback();
  const first = play('first', 'First sentence', 'en-US', 'cache-one');
  const second = play('second', 'Second sentence', 'en-US', 'cache-two');
  players[1].resolve();
  await second;
  players[0].reject(new Error('cached playback interrupted'));
  await new Promise(setImmediate);
  assert.deepEqual(cloudCalls, []);
  assert.equal(state.activeTutorAudioKey, 'second');
  await first;
});

test('a cloud media error and a failed play promise speak the local fallback only once', async () => {
  const { state, players, spoken, cloudCalls, play } = playback();
  const result = play('sentence', 'Listen carefully');
  await new Promise(setImmediate);
  players[0].onerror();
  players[0].reject(new Error('media decode failed'));
  await result;
  assert.deepEqual(cloudCalls, ['Listen carefully']);
  assert.deepEqual(spoken, ['Listen carefully']);
  assert.equal(state.activeTutorAudioKey, 'sentence');
});
