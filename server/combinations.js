const fs = require('fs');
const path = require('path');

const recipesPath = path.join(__dirname, '..', 'data', 'tower_combinations.json');
const towerCombinations = JSON.parse(fs.readFileSync(recipesPath, 'utf8'));

const MAX_COMBO_DMG_BONUS = 0.25;

function areAdjacent(a, b, pattern) {
  const dr = Math.abs(a.row - b.row);
  const dc = Math.abs(Math.round(a.col) - Math.round(b.col));
  if (pattern === 'vertical') return dc === 0 && dr === 1;
  if (pattern === 'horizontal') return dr === 0 && dc === 1;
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
        if (u1.id === u0.id || !areAdjacent(u0, u1, 'any')) continue;
        for (const u2 of groups[2]) {
          if (u2.id === u0.id || u2.id === u1.id) continue;
          if (areAdjacent(u1, u2, 'any') || areAdjacent(u0, u2, 'any')) {
            return [u0, u1, u2];
          }
        }
      }
    }
    return null;
  }
  return null;
}

function evaluateTowerCombinations(room, roomEmit) {
  const gs = room.gameState;
  const prevMap = new Map((gs.towerLinks || []).map((l) => [`${l.team}:${l.id}`, l]));
  const nextLinks = [];

  // Reset per-unit combo modifiers before recomputing
  for (const u of gs.units) {
    u.comboDmgBonus = 0;
    u.comboRegenPerSec = 0;
    u.comboSlowChance = 0;
  }

  for (const team of [1, 2]) {
    const towers = gs.units.filter((u) => u.team === team && u.mode === 'tower' && u.hp > 0);
    for (const recipe of towerCombinations) {
      const matched = findMatchingTowersForRecipe(towers, recipe);
      if (!matched) continue;
      for (const u of matched) {
        u.comboDmgBonus = Math.min(MAX_COMBO_DMG_BONUS, (u.comboDmgBonus || 0) + (recipe.dmgBonus || 0));
        u.comboRegenPerSec = (u.comboRegenPerSec || 0) + (recipe.regenPerSec || 0);
        u.comboSlowChance = Math.max(u.comboSlowChance || 0, recipe.slowChance || 0);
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
  MAX_COMBO_DMG_BONUS,
  evaluateTowerCombinations,
};
