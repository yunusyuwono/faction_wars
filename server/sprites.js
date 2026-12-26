const fs = require('fs');
const path = require('path');
const { ROOT_DIR, mobs, SPRITE_STATES } = require('./constants');

const mobsAssetsDir = path.join(ROOT_DIR, 'public', 'assets', 'mobs');
fs.mkdirSync(mobsAssetsDir, { recursive: true });

function scanSprites() {
  const available = {};
  for (const mob of mobs) {
    const mobDir = path.join(mobsAssetsDir, mob.id);
    if (!fs.existsSync(mobDir)) continue;
    let files;
    try {
      files = fs.readdirSync(mobDir).filter((f) => /\.(png|webp|gif)$/i.test(f));
    } catch {
      continue;
    }
    if (files.length === 0) continue;

    const states = {};
    for (const st of SPRITE_STATES) {
      const match =
        files.find((f) => f.toLowerCase() === `${st}.png`) ||
        files.find((f) => f.toLowerCase() === `${st}.webp`) ||
        files.find((f) => f.toLowerCase() === `${st}.gif`);
      if (match) {
        states[st] = `/assets/mobs/${mob.id}/${match}`;
      }
    }
    if (!states.idle) {
      states.idle = `/assets/mobs/${mob.id}/${files[0]}`;
    }
    available[mob.id] = states;
  }
  return available;
}

let cachedSprites = scanSprites();

function getAvailableSprites() {
  return cachedSprites;
}

function reloadSprites() {
  cachedSprites = scanSprites();
  return cachedSprites;
}

module.exports = {
  mobsAssetsDir,
  getAvailableSprites,
  reloadSprites,
};
