const fs = require('fs');
const path = require('path');
const { ROOT_DIR, mobs, RAID_BOSS_WAVES, SPRITE_STATES } = require('./constants');

const mobsAssetsDir = path.join(ROOT_DIR, 'public', 'assets', 'mobs');
fs.mkdirSync(mobsAssetsDir, { recursive: true });

function scanSprites() {
  const available = {};
  const ids = [
    ...mobs.map((m) => m.id),
    ...RAID_BOSS_WAVES.map((w) => w.bossMobId),
  ];
  for (const mobId of ids) {
    const mobDir = path.join(mobsAssetsDir, mobId);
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
        states[st] = `/assets/mobs/${mobId}/${match}`;
      }
    }
    if (!states.idle) {
      states.idle = `/assets/mobs/${mobId}/${files[0]}`;
    }
    const sheet25d = files.find((f) => f.toLowerCase() === 'sheet25d.webp');
    if (sheet25d) {
      states.sheet25d = `/assets/mobs/${mobId}/${sheet25d}`;
    }
    available[mobId] = states;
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
