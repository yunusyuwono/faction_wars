const fs = require('fs');
const path = require('path');

const recipesPath = path.join(__dirname, '..', 'data', 'tower_combinations.json');
const rawData = JSON.parse(fs.readFileSync(recipesPath, 'utf8'));

const towerCombinations = Array.isArray(rawData) ? rawData : (rawData.tower || []);
const walkerCombinations = Array.isArray(rawData) ? [] : (rawData.walker || []);
const hybridCombinations = Array.isArray(rawData) ? [] : (rawData.hybrid || []);
const universalCombinations = Array.isArray(rawData) ? [] : (rawData.universal || []);

const MAX_COMBO_DMG_BONUS = 0.25;
const MAX_COMBO_ATK_SPEED_BONUS = 0.15;
const MAX_COMBO_MOVE_SPEED_BONUS = 0.15;
const MAX_COMBO_SHIELD_PCT = 0.25;
const MAX_COMBO_CRIT_BONUS = 0.18;
const MAX_COMBO_LIFESTEAL_PCT = 0.20;
const MAX_COMBO_THORNS_PCT = 0.20;

function areAdjacent(a, b, pattern) {
  const dr = Math.abs(a.row - b.row);
  const dc = Math.abs(Math.round(a.col) - Math.round(b.col));
  if (pattern === 'vertical') return dc === 0 && dr === 1;
  if (pattern === 'horizontal') return dr === 0 && dc === 1;
  if (pattern === 'diagonal') return dr === 1 && dc === 1;
  if (pattern === 'gap2') return dr === 0 && dc >= 2 && dc <= 3;
  return dr + dc <= 2;
}

function findMatchingTowersForRecipe(towers, recipe) {
  const need = recipe.units;
  if (need.length === 2) {
    for (let i = 0; i < towers.length; i++) {
      if (towers[i].mobId !== need[0]) continue;
      for (let j = 0; j < towers.length; j++) {
        if (i === j || towers[j].mobId !== need[1]) continue;
        if (areAdjacent(towers[i], towers[j], recipe.pattern)) {
          return [towers[i], towers[j]];
        }
      }
    }
    return null;
  }
  if (need.length === 3) {
    const groups = need.map((id) => towers.filter((t) => t.mobId === id));
    if (groups.some((g) => g.length === 0)) return null;
    for (const u0 of groups[0]) {
      for (const u1 of groups[1]) {
        if (u1.id === u0.id) continue;
        for (const u2 of groups[2]) {
          if (u2.id === u0.id || u2.id === u1.id) continue;
          const pts = [u0, u1, u2].map((u) => ({ r: u.row, c: Math.round(u.col) }));
          if (recipe.pattern === 'line3') {
            const sameRow = pts[0].r === pts[1].r && pts[1].r === pts[2].r;
            const sameCol = pts[0].c === pts[1].c && pts[1].c === pts[2].c;
            if (sameRow || sameCol) {
              const vals = (sameRow ? pts.map((p) => p.c) : pts.map((p) => p.r)).sort((x, y) => x - y);
              if (vals[1] - vals[0] === 1 && vals[2] - vals[1] === 1) return [u0, u1, u2];
            }
            continue;
          }
          if (recipe.pattern === 'l_shape') {
            const rs = new Set(pts.map((p) => p.r));
            const cs = new Set(pts.map((p) => p.c));
            const orthoCount =
              (Math.abs(pts[0].r - pts[1].r) + Math.abs(pts[0].c - pts[1].c) === 1 ? 1 : 0) +
              (Math.abs(pts[1].r - pts[2].r) + Math.abs(pts[1].c - pts[2].c) === 1 ? 1 : 0) +
              (Math.abs(pts[0].r - pts[2].r) + Math.abs(pts[0].c - pts[2].c) === 1 ? 1 : 0);
            if (rs.size === 2 && cs.size === 2 && orthoCount === 2) return [u0, u1, u2];
            continue;
          }
          if (areAdjacent(u0, u1, 'any') && (areAdjacent(u1, u2, 'any') || areAdjacent(u0, u2, 'any'))) {
            return [u0, u1, u2];
          }
        }
      }
    }
    return null;
  }
  return null;
}

function applyBuffCapped(u, dmg = 0, regen = 0, slow = 0, atkSpd = 0, moveSpd = 0, extra = null) {
  if (dmg > 0) u.comboDmgBonus = Math.min(MAX_COMBO_DMG_BONUS, (u.comboDmgBonus || 0) + dmg);
  if (regen > 0) u.comboRegenPerSec = (u.comboRegenPerSec || 0) + regen;
  if (slow > 0) u.comboSlowChance = Math.max(u.comboSlowChance || 0, slow);
  if (atkSpd > 0) u.comboAtkSpeedBonus = Math.min(MAX_COMBO_ATK_SPEED_BONUS, (u.comboAtkSpeedBonus || 0) + atkSpd);
  if (moveSpd > 0) u.comboMoveSpeedBonus = Math.min(MAX_COMBO_MOVE_SPEED_BONUS, (u.comboMoveSpeedBonus || 0) + moveSpd);
  if (extra) {
    if (extra.shieldPct > 0) u.comboShieldPct = Math.min(MAX_COMBO_SHIELD_PCT, (u.comboShieldPct || 0) + extra.shieldPct);
    if (extra.critBonus > 0) u.comboCritBonus = Math.min(MAX_COMBO_CRIT_BONUS, (u.comboCritBonus || 0) + extra.critBonus);
    if (extra.lifeStealPct > 0) u.comboLifeStealPct = Math.min(MAX_COMBO_LIFESTEAL_PCT, (u.comboLifeStealPct || 0) + extra.lifeStealPct);
    if (extra.thornsPct > 0) u.comboThornsPct = Math.min(MAX_COMBO_THORNS_PCT, (u.comboThornsPct || 0) + extra.thornsPct);
    if (extra.poisonChance > 0) u.comboPoisonChance = Math.max(u.comboPoisonChance || 0, extra.poisonChance);
    if (extra.burnChance > 0) u.comboBurnChance = Math.max(u.comboBurnChance || 0, extra.burnChance);
    if (extra.stunChance > 0) u.comboStunChance = Math.max(u.comboStunChance || 0, extra.stunChance);
  }
}

function evaluateTowerCombinations(room, roomEmit) {
  const gs = room.gameState;
  const now = Date.now();
  const prevMap = new Map((gs.towerLinks || []).map((l) => [`${l.team}:${l.id}`, l]));
  const nextLinks = [];

  for (const u of gs.units) {
    u.comboDmgBonus = 0;
    u.comboRegenPerSec = 0;
    u.comboSlowChance = 0;
    u.comboAtkSpeedBonus = 0;
    u.comboMoveSpeedBonus = 0;
    u.comboShieldPct = 0;
    u.comboCritBonus = 0;
    u.comboLifeStealPct = 0;
    u.comboThornsPct = 0;
    u.comboPoisonChance = 0;
    u.comboBurnChance = 0;
    u.comboStunChance = 0;

    // Re-apply active timed hybrid buff if still alive
    if (u.hybridBuff && u.hybridBuff.until > now) {
      applyBuffCapped(
        u,
        u.hybridBuff.dmgBonus || 0,
        0,
        0,
        u.hybridBuff.atkSpeedBonus || 0,
        u.hybridBuff.moveSpeedBonus || 0
      );
    }
  }

  for (const team of [1, 2]) {
    const alive = gs.units.filter((u) => u.team === team && u.hp > 0);
    const towers = alive.filter((u) => u.mode === 'tower');
    const walkers = alive.filter((u) => u.mode === 'walker');

    // 1. Tower Combinations (16 recipes)
    for (const recipe of towerCombinations) {
      const matched = findMatchingTowersForRecipe(towers, recipe);
      if (!matched) continue;
      for (const u of matched) {
        applyBuffCapped(u, recipe.dmgBonus, recipe.regenPerSec, recipe.slowChance, recipe.atkSpeedBonus, 0, recipe);
      }
      nextLinks.push({
        team,
        id: recipe.id,
        name: recipe.name,
        color: recipe.color || '#facc15',
        dmgBonus: recipe.dmgBonus || 0,
        regenPerSec: recipe.regenPerSec || 0,
        slowChance: recipe.slowChance || 0,
        cells: matched.map((u) => ({ row: u.row, col: Math.round(u.col) })),
      });
    }

    // 2. Walker Combinations (8 recipes — proximity <= 1.6 cols on same lane, with live link line!)
    for (const recipe of walkerCombinations) {
      const [idA, idB] = recipe.units;
      let matchedPair = null;
      for (const a of walkers) {
        if (a.mobId !== idA) continue;
        for (const b of walkers) {
          if (a.id === b.id || b.mobId !== idB) continue;
          if (a.row === b.row && Math.abs(a.col - b.col) <= 1.6) {
            applyBuffCapped(a, recipe.dmgBonus, 0, recipe.slowChance, recipe.atkSpeedBonus, recipe.moveSpeedBonus, recipe);
            applyBuffCapped(b, recipe.dmgBonus, 0, recipe.slowChance, recipe.atkSpeedBonus, recipe.moveSpeedBonus, recipe);
            if (!matchedPair) matchedPair = [a, b];
          }
        }
      }
      if (matchedPair) {
        nextLinks.push({
          team,
          kind: 'walker',
          id: recipe.id,
          name: recipe.name,
          color: recipe.color || '#facc15',
          dmgBonus: recipe.dmgBonus || 0,
          cells: matchedPair.map((u) => ({ row: u.row, col: Number(u.col.toFixed(2)) })),
        });
      }
    }

    // 3. Hybrid Combinations (8 recipes — Walker passing Tower, strict 8s cooldown!)
    for (const recipe of hybridCombinations) {
      for (const t of towers) {
        if (t.mobId !== recipe.tower) continue;
        for (const w of walkers) {
          if (w.mobId !== recipe.walker) continue;
          if (t.row !== w.row || Math.abs(t.col - w.col) > 0.85) continue;
          const cdKey = `hcd_${recipe.id}`;
          if ((w[cdKey] || 0) > now) continue;
          w[cdKey] = now + (recipe.cooldown || 8.0) * 1000;
          w.hybridBuff = {
            id: recipe.id,
            name: recipe.name,
            until: now + (recipe.duration || 4.0) * 1000,
            dmgBonus: recipe.dmgBonus || 0,
            atkSpeedBonus: recipe.atkSpeedBonus || 0,
            moveSpeedBonus: recipe.moveSpeedBonus || 0,
          };
          applyBuffCapped(w, recipe.dmgBonus, 0, 0, recipe.atkSpeedBonus, recipe.moveSpeedBonus);
          if (recipe.healPct > 0) {
            w.hp = Math.min(w.maxHp, w.hp + Math.round(w.maxHp * recipe.healPct));
          }
          if (roomEmit) {
            roomEmit(room, 'tower_combo_event', {
              type: 'hybrid',
              team,
              id: recipe.id,
              name: recipe.name,
              color: recipe.color || '#facc15',
              cells: [{ row: w.row, col: Math.round(w.col) }],
            });
          }
        }
      }
    }

    // 4. Universal Cross-Faction Tag Synergies (2 recipes)
    const dir = team === 1 ? 1 : -1;
    for (const syn of universalCombinations) {
      if (syn.id === 'swarm_solidarity') {
        for (let r = 0; r < 5; r++) {
          const laneSwarms = walkers.filter((u) => u.row === r && Array.isArray(u.tags) && u.tags.includes(syn.tag));
          if (laneSwarms.length >= syn.minCount) {
            for (const u of laneSwarms) applyBuffCapped(u, 0, 0, 0, 0, syn.moveSpeedBonus);
          }
        }
      } else if (syn.id === 'bastion_protocol') {
        for (const front of alive) {
          if (!Array.isArray(front.tags) || !front.tags.includes(syn.frontTag)) continue;
          for (const back of alive) {
            if (back.id === front.id || back.row !== front.row) continue;
            if (!Array.isArray(back.tags) || !back.tags.includes(syn.backTag)) continue;
            const d = (front.col - back.col) * dir;
            if (d > 0 && d <= 1.5) {
              applyBuffCapped(back, syn.dmgBonus, 0, 0, 0, 0);
            }
          }
        }
      }
    }
  }

  const nextMap = new Map(nextLinks.map((l) => [`${l.team}:${l.id}`, l]));
  if (roomEmit) {
    for (const [k, link] of nextMap.entries()) {
      if (!prevMap.has(k)) {
        roomEmit(room, 'tower_combo_event', { type: 'activated', ...link });
      }
    }
    for (const [k, oldLink] of prevMap.entries()) {
      if (!nextMap.has(k)) {
        roomEmit(room, 'tower_combo_event', { type: 'denied', ...oldLink });
      }
    }
  }

  gs.towerLinks = nextLinks;
  return nextLinks;
}

module.exports = {
  towerCombinations,
  walkerCombinations,
  hybridCombinations,
  universalCombinations,
  MAX_COMBO_DMG_BONUS,
  evaluateTowerCombinations,
};
