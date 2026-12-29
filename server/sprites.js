const fs = require('fs');
const path = require('path');
const { ROOT_DIR, mobs, RAID_BOSS_CATALOG, SPRITE_STATES } = require('./constants');

const mobsAssetsDir = path.join(ROOT_DIR, 'public', 'assets', 'mobs');
const projAssetsDir = path.join(ROOT_DIR, 'public', 'assets', 'projectiles');
fs.mkdirSync(mobsAssetsDir, { recursive: true });
fs.mkdirSync(projAssetsDir, { recursive: true });

function scanSprites() {
  const available = {};
  const ids = new Set([
    ...mobs.map((m) => m.id),
    ...Object.keys(RAID_BOSS_CATALOG),
  ]);
  // Also auto-discover any extra folders inside public/assets/mobs
  try {
    for (const d of fs.readdirSync(mobsAssetsDir, { withFileTypes: true })) {
      if (d.isDirectory()) ids.add(d.name);
    }
  } catch {}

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
    const SPRITE_VER = '20261230i';
    for (const st of SPRITE_STATES) {
      const match =
        files.find((f) => f.toLowerCase() === `${st}.png`) ||
        files.find((f) => f.toLowerCase() === `${st}.webp`) ||
        files.find((f) => f.toLowerCase() === `${st}.gif`);
      if (match) {
        states[st] = `/assets/mobs/${mobId}/${match}?v=${SPRITE_VER}`;
      }
    }
    if (!states.idle) {
      states.idle = `/assets/mobs/${mobId}/${files[0]}?v=${SPRITE_VER}`;
    }
    const sheet25d = files.find((f) => f.toLowerCase() === 'sheet25d.webp');
    if (sheet25d) {
      states.sheet25d = `/assets/mobs/${mobId}/${sheet25d}?v=${SPRITE_VER}`;
    }
    available[mobId] = states;
  }
  return available;
}

function scanVfx() {
  const vfx = { units: {}, comboLinks: {} };
  try {
    for (const d of fs.readdirSync(projAssetsDir, { withFileTypes: true })) {
      if (!d.isDirectory()) continue;
      const full = path.join(projAssetsDir, d.name);
      if (d.name === 'combo') {
        for (const f of fs.readdirSync(full)) {
          const m = f.match(/^link_([a-z0-9_]+)\.(webp|png)$/i);
          if (m) vfx.comboLinks[m[1].toLowerCase()] = `/assets/projectiles/combo/${f}`;
        }
        continue;
      }
      const files = new Set(fs.readdirSync(full).map((f) => f.toLowerCase()));
      vfx.units[d.name] = {
        strip: files.has('vfx_strip.webp'),
        proj: files.has('proj.png'),
        impact: files.has('impact.png'),
        critProj: files.has('crit_proj.png'),
        critImpact: files.has('crit_impact.png'),
        wave: files.has('wave.png'),
        attack1: files.has('attack1_strip.webp'),
        attack2: files.has('attack2_strip.webp'),
        ult: files.has('ult_strip.webp'),
      };
    }
  } catch {}
  return vfx;
}

let cachedSprites = scanSprites();
let cachedVfx = scanVfx();

function getAvailableSprites() {
  return cachedSprites;
}

function getAvailableVfx() {
  return cachedVfx;
}

function reloadSprites() {
  cachedSprites = scanSprites();
  cachedVfx = scanVfx();
  return cachedSprites;
}

module.exports = {
  mobsAssetsDir,
  projAssetsDir,
  getAvailableSprites,
  getAvailableVfx,
  reloadSprites,
};
