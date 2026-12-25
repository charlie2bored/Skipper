import assert from 'node:assert/strict';
import test from 'node:test';
import { parseCommand, PHRASES } from '../src/voice/intents.js';

const type = (text, options) => parseCommand(text, options)?.type ?? null;

test('every phrase works after "Skipper", and none works without it', () => {
  for (const [name, { open, wake }] of Object.entries(PHRASES)) {
    for (const phrase of [...open, ...wake]) {
      assert.equal(type(`Skipper, ${phrase}.`), name, `skipper ${phrase}`);
      assert.equal(type(`Hey Skipper, ${phrase}`), name, `hey skipper ${phrase}`);
      assert.equal(type(phrase), null, `${phrase} without the name`);
    }
  }
});

test('understands how the speech models mishear the name and the commands', () => {
  const cases = {
    'Skibber next song': 'skip', 'Skip or play.': 'resume', 'Skip her turn it down.': 'volumeDown', 'Super pause.': 'pause', "Let's keep her start over.": 'restart',
    'Skipper Paulas.': 'pause', 'Skipper and pause.': 'resume', 'Skipper on potholes': null, 'Skippers shuffle.': 'shuffle', 'Skip a resume': 'resume', 'Skipper ladder': 'volumeUp',
    'Skipper Next Psalm': 'skip', 'Skipper cleared the queue.': 'clear', 'Skipper looped the song': 'loopSong', 'Hey Skipper, can you pause the music, please?': 'pause',
    'okay wait skipper pause': 'pause', 'Skipper next song. Next song.': 'skip', 'Skipper, un-pause': 'resume',
  };
  for (const [text, want] of Object.entries(cases)) assert.equal(type(text) === 'unknown' ? null : type(text), want, text);
});

test('ignores ordinary conversation', () => {
  for (const text of [
    'pause', 'play', 'next song', 'skip', 'stop', 'Can we pause for a second?', 'So the next song he wrote was really bad', 'I told Skipper to pause the music.',
    'I think we should pause it.', 'Skip her and go next', 'We should skip or play later.', 'Play Fortnite later', 'super', 'super cool', 'keep going', 'the captain said stop right there',
    "don't pause", 'yeah', '', '...', 'I think Skipper paused', 'let us get her a gift', 'cooper is here',
  ]) assert.equal(type(text), null, text);
});

test('talking about Skipper does nothing', () => {
  for (const text of ['Skipper is a really good bot.', 'Skipper is a good bot', 'Skipper can you believe what he just did to me today']) assert.ok([null, 'unknown'].includes(type(text)), text);
  assert.equal(type('Skipper flibber the jib'), 'unknown');
});

test('"Skipper", a pause, then the command', () => {
  assert.equal(type('Skipper.'), 'name');
  assert.equal(type('Hey Skipper'), 'name');
  assert.equal(type('pause', { named: true }), 'pause');
  assert.deepEqual(parseCommand('play Blinding Lights', { named: true }), { type: 'play', query: 'blinding lights' });
  assert.equal(type('I need some water', { named: true }), null);
});

test('songs and playlists by name', () => {
  const cases = {
    'Skipper, play Mr. Brightside.': 'mr brightside', 'Skipper played blinding lights.': 'blinding lights', 'Skip or playblinding lights': 'blinding lights',
    'Skipper, play playlist gym': 'playlist gym', 'Skipper play my gym playlist please': 'my gym playlist', 'Skipper, play Next to Me': 'next to me', 'Skipper can you play Stay': 'stay',
  };
  for (const [text, query] of Object.entries(cases)) assert.deepEqual(parseCommand(text), { type: 'play', query }, text);
  assert.equal(type('Skipper play the next song'), 'skip');
  assert.equal(type('Skipper play the music'), 'resume');
});

test('volume numbers', () => {
  const cases = { 'Skipper volume 50': 50, 'Skip or volume thirty?': 30, 'Skipper, set the volume to twenty five percent': 25, 'Skipper volume one hundred': 100, 'Skipper turn the volume down to 10': 10 };
  for (const [text, want] of Object.entries(cases)) assert.deepEqual(parseCommand(text), { type: 'volume', value: want }, text);
  assert.notEqual(type('Skipper volume 400'), 'volume');
});

test('with the name turned off, clear phrases work alone and everyday words don\'t', () => {
  const off = { needsName: false };
  for (const [name, { open, wake }] of Object.entries(PHRASES)) {
    for (const phrase of open) assert.equal(type(phrase, off), name, phrase);
    for (const phrase of wake) assert.equal(type(phrase, off), null, phrase);
  }
  assert.equal(type('play Mr. Brightside', off), null);
});
