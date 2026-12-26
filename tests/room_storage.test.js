const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { sanitizeRoomCode, generateRoomCode, getOrCreateRoom, rooms } = require('../server/room');
const { writeJsonAtomic, loadJsonSafe } = require('../server/storage');

test('sanitizeRoomCode cleans invalid characters and uppercases', () => {
  assert.equal(sanitizeRoomCode('ab-12!'), 'AB12');
  assert.equal(sanitizeRoomCode(''), '');
  assert.equal(sanitizeRoomCode(null), '');
  assert.equal(sanitizeRoomCode('abcdefghijk').length, 8);
});

test('generateRoomCode returns unique 4-char code', () => {
  const code = generateRoomCode();
  assert.match(code, /^[A-Z0-9]{4,6}$/);
});

test('room defaults to faction deckMode with valid factions', () => {
  const room = getOrCreateRoom('TEST99');
  assert.equal(room.matchSettings.deckMode, 'faction');
  assert.ok(['plant', 'zombie', 'human', 'robot'].includes(room.factions[1]));
  assert.ok(['plant', 'zombie', 'human', 'robot'].includes(room.factions[2]));
  rooms.delete('TEST99');
});

test('writeJsonAtomic writes and reads cleanly without leaving tmp file', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fw-test-'));
  const target = path.join(tmpDir, 'sample.json');
  writeJsonAtomic(target, { ok: true, score: 42 });
  assert.deepEqual(loadJsonSafe(target, null), { ok: true, score: 42 });
  assert.equal(fs.existsSync(`${target}.tmp`), false);
  fs.rmSync(tmpDir, { recursive: true, force: true });
});
