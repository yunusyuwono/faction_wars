const {
  ROWS,
  ROW_BOMB_COOLDOWN,
  ROW_BOMB_DAMAGE,
  FACTION_ULT_COOLDOWN,
  LEGENDARY_ULT_COOLDOWN,
  LEGENDARY_ULT_DAMAGE,
  ULT_TOWER_DAMAGE_MULT,
} = require('./constants');
const {
  computeLinearBarrierMult,
  computeRadialFalloffMult,
  getFactionDamageMult,
  rollDamageVariance,
} = require('./combat');

function triggerBombUlt(room, team, row, targetCol, roomEmit) {
  if (typeof targetCol === 'function') {
    roomEmit = targetCol;
    targetCol = null;
  }
  const gs = room.gameState;
  gs.ultCooldowns[team].bomb = ROW_BOMB_COOLDOWN;
  if (gs.stats?.[team]) gs.stats[team].ultsUsed += 1;
  const hitUnits = [];
  const hasCol = Number.isInteger(targetCol);
  for (const u of gs.units) {
    if (u.team !== team && u.row === row && u.hp > 0) {
      if (hasCol && Math.abs(Math.round(u.col) - targetCol) > 2) continue;
      const radialMult = hasCol ? computeRadialFalloffMult(0, Math.round(u.col) - targetCol) : 1.0;
      const towerMult = u.mode === 'tower' ? ULT_TOWER_DAMAGE_MULT : 1.0;
      const dmg = rollDamageVariance(ROW_BOMB_DAMAGE * radialMult * towerMult);
      u.hp -= dmg;
      hitUnits.push({
        id: u.id,
        row: u.row,
        col: Number(u.col.toFixed(2)),
        dmg,
        barrier: radialMult < 1 ? Math.round(radialMult * 100) : null,
      });
    }
  }
  roomEmit(room, 'ult_fx', {
    type: 'bomb',
    team,
    row,
    col: hasCol ? targetCol : null,
    hitUnits,
    label: `☄️ BOM 1×5! (${hitUnits.length} kena)`,
  });
}

function triggerFactionUlt(room, team, f, targetRow, targetCol, roomEmit) {
  const gs = room.gameState;
  gs.ultCooldowns[team].faction = FACTION_ULT_COOLDOWN;
  if (gs.stats?.[team]) gs.stats[team].ultsUsed += 1;
  const hitUnits = [];
  const healedUnits = [];
  const rowsHit = [];
  let label = '';

  if (f === 'plant') {
    let allies;
    if (Number.isInteger(targetRow) && Number.isInteger(targetCol)) {
      allies = gs.units.filter(
        (u) =>
          u.team === team &&
          u.hp > 0 &&
          Math.abs(u.row - targetRow) <= 1 &&
          Math.abs(Math.round(u.col) - targetCol) <= 2
      );
      label = `🌿 HEAL AREA! (+160 HP, ${allies.length} unit)`;
    } else {
      allies = gs.units
        .filter((u) => u.team === team && u.hp > 0)
        .sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)
        .slice(0, 4);
      label = `🌿 HEAL BLOOM! (+160 HP, ${allies.length} unit)`;
    }
    for (const u of allies) {
      const before = u.hp;
      u.hp = Math.min(u.maxHp, u.hp + 160);
      healedUnits.push({ id: u.id, row: u.row, col: Number(u.col.toFixed(2)), heal: Math.round(u.hp - before) || 160 });
    }
  } else if (f === 'zombie') {
    let row = Number.isInteger(targetRow) ? targetRow : -1;
    if (row < 0 || row >= ROWS) {
      const rowCounts = [0, 0, 0, 0, 0];
      for (const u of gs.units) {
        if (u.team !== team && u.hp > 0) rowCounts[u.row]++;
      }
      row = rowCounts.indexOf(Math.max(...rowCounts));
    }
    rowsHit.push(row);
    // Linear barrier falloff from attacker side (frontline takes full hit) + faction pros/cons
    const targets = gs.units
      .filter((u) => u.team !== team && u.row === row && u.hp > 0)
      .sort((a, b) => (team === 1 ? a.col - b.col : b.col - a.col));
    targets.forEach((u, idx) => {
      const barrierMult = computeLinearBarrierMult(idx);
      const factionMult = getFactionDamageMult('zombie', u.faction);
      const dmg = rollDamageVariance(100 * barrierMult * factionMult);
      u.hp -= dmg;
      if (u.statuses) u.statuses.poison = Math.max(u.statuses.poison, 4.5);
      hitUnits.push({
        id: u.id,
        row: u.row,
        col: Number(u.col.toFixed(2)),
        dmg,
        barrier: barrierMult < 1 ? Math.round(barrierMult * 100) : null,
      });
    });
    label = `🧟 PLAGUE LANE ${row + 1}! (Barrier + Tags)`;
  } else if (f === 'human') {
    gs.frenzyTimer[team] = 5.0;
    if (Number.isInteger(targetRow) && targetRow >= 0 && targetRow < ROWS) {
      rowsHit.push(targetRow);
      for (const u of gs.units) {
        if (u.team === team && u.row === targetRow && u.hp > 0) {
          const before = u.hp;
          u.hp = Math.min(u.maxHp, u.hp + 60);
          healedUnits.push({ id: u.id, row: u.row, col: Number(u.col.toFixed(2)), heal: Math.round(u.hp - before) || 60 });
        }
      }
      label = `🪖 FRENZY LANE ${targetRow + 1}! (Buff 5 dtk)`;
    } else {
      label = '🪖 FRENZY RALLY! (Buff 5 dtk)';
    }
  } else if (f === 'robot') {
    gs.shieldTimer[team] = 3.5;
    let enemies;
    if (Number.isInteger(targetRow) && Number.isInteger(targetCol)) {
      enemies = gs.units.filter(
        (u) =>
          u.team !== team &&
          u.hp > 0 &&
          Math.abs(u.row - targetRow) <= 1 &&
          Math.abs(Math.round(u.col) - targetCol) <= 2
      );
      label = `🤖 EMP AREA! (${enemies.length} stun + Kebal 3.5s)`;
    } else {
      enemies = gs.units
        .filter((u) => u.team !== team && u.hp > 0)
        .sort((a, b) => (team === 1 ? a.col - b.col : b.col - a.col))
        .slice(0, 4);
      label = `🤖 EMP & SHIELD! (${enemies.length} stun + Kebal 3.5s)`;
    }
    for (const u of enemies) {
      const radialMult = (Number.isInteger(targetRow) && Number.isInteger(targetCol))
        ? computeRadialFalloffMult(u.row - targetRow, Math.round(u.col) - targetCol)
        : 1.0;
      const factionMult = getFactionDamageMult('robot', u.faction);
      const dmg = rollDamageVariance(85 * radialMult * factionMult);
      u.hp -= dmg;
      if (u.statuses) u.statuses.stun = Math.max(u.statuses.stun, 1.5);
      hitUnits.push({
        id: u.id,
        row: u.row,
        col: Number(u.col.toFixed(2)),
        dmg,
        barrier: radialMult < 1 ? Math.round(radialMult * 100) : null,
      });
    }
  } else if (f === 'worm') {
    let enemies;
    if (Number.isInteger(targetRow) && Number.isInteger(targetCol)) {
      enemies = gs.units.filter(
        (u) =>
          u.team !== team &&
          u.hp > 0 &&
          Math.abs(u.row - targetRow) <= 1 &&
          Math.abs(Math.round(u.col) - targetCol) <= 2
      );
      label = `🌋 MAGMA ERUPTION! (${enemies.length} kena + Burn 3.5s)`;
    } else {
      enemies = gs.units
        .filter((u) => u.team !== team && u.hp > 0)
        .sort((a, b) => (team === 1 ? a.col - b.col : b.col - a.col))
        .slice(0, 5);
      label = `🌋 MAGMA BURROW! (${enemies.length} kena + Burn 3.5s)`;
    }
    for (const u of enemies) {
      const radialMult = (Number.isInteger(targetRow) && Number.isInteger(targetCol))
        ? computeRadialFalloffMult(u.row - targetRow, Math.round(u.col) - targetCol)
        : 1.0;
      const dmg = rollDamageVariance(95 * radialMult);
      u.hp -= dmg;
      if (u.statuses) u.statuses.burn = Math.max(u.statuses.burn, 3.5);
      hitUnits.push({
        id: u.id,
        row: u.row,
        col: Number(u.col.toFixed(2)),
        dmg,
        barrier: radialMult < 1 ? Math.round(radialMult * 100) : null,
      });
    }
  } else {
    // Dynamic Ultimate handler for custom factions added via Admin Master Data!
    const { factionMaster } = require('./constants');
    const fm = factionMaster.find((x) => x.id === f) || {};
    const ultType = fm.ultType || 'area_burn';
    const baseDmg = Number(fm.ultDamage || 90);
    const baseHeal = Number(fm.ultHeal || 120);
    const dur = Number(fm.ultDuration || 2.5);
    if (ultType === 'heal_area') {
      const allies = gs.units.filter((u) => u.team === team && u.hp > 0).slice(0, 6);
      for (const u of allies) {
        const before = u.hp;
        u.hp = Math.min(u.maxHp, u.hp + baseHeal);
        healedUnits.push({ id: u.id, row: u.row, col: Number(u.col.toFixed(2)), heal: Math.round(u.hp - before) || baseHeal });
      }
      label = `${fm.icon || '✨'} ${fm.ultTitle || f.toUpperCase() + ' HEAL'}! (+${baseHeal} HP)`;
    } else if (ultType === 'lane_frenzy') {
      gs.frenzyTimer[team] = Math.max(gs.frenzyTimer[team] || 0, dur || 5.0);
      label = `${fm.icon || '✨'} ${fm.ultTitle || f.toUpperCase() + ' RALLY'}!`;
    } else {
      const enemies = gs.units
        .filter((u) => u.team !== team && u.hp > 0)
        .filter((u) => !Number.isInteger(targetRow) || Math.abs(u.row - targetRow) <= 1)
        .slice(0, 6);
      for (const u of enemies) {
        const dmg = rollDamageVariance(baseDmg);
        u.hp -= dmg;
        if (u.statuses) {
          if (ultType === 'lane_poison') u.statuses.poison = Math.max(u.statuses.poison, dur);
          else if (ultType === 'area_stun') u.statuses.stun = Math.max(u.statuses.stun, dur);
          else u.statuses.burn = Math.max(u.statuses.burn, dur);
        }
        hitUnits.push({ id: u.id, row: u.row, col: Number(u.col.toFixed(2)), dmg, barrier: null });
      }
      label = `${fm.icon || '✨'} ${(fm.ultTitle || f.toUpperCase() + ' ULT').toUpperCase()}! (${enemies.length} kena)`;
    }
  }
  roomEmit(room, 'ult_fx', { type: 'faction', faction: f, team, rows: rowsHit, hitUnits, healedUnits, label });
}

function triggerLegendaryUlt(room, team, targetRow, roomEmit) {
  const gs = room.gameState;
  const legs = gs.units.filter((u) => u.team === team && u.isLegendary && u.hp > 0);
  if (legs.length === 0) return false;
  gs.ultCooldowns[team].legendary = LEGENDARY_ULT_COOLDOWN;
  if (gs.stats?.[team]) gs.stats[team].ultsUsed += 1;
  const rowsHit =
    Number.isInteger(targetRow) && targetRow >= 0 && targetRow < ROWS
      ? [targetRow]
      : [...new Set(legs.map((l) => l.row))];
  const hitUnits = [];
  const casterFaction = legs[0]?.faction || null;
  // Apply linear barrier falloff per lane (frontline shields backline!) + caster faction pros/cons
  for (const r of rowsHit) {
    const laneTargets = gs.units
      .filter((u) => u.team !== team && u.row === r && u.hp > 0)
      .sort((a, b) => (team === 1 ? a.col - b.col : b.col - a.col));
    laneTargets.forEach((u, idx) => {
      const barrierMult = computeLinearBarrierMult(idx);
      const towerMult = u.mode === 'tower' ? ULT_TOWER_DAMAGE_MULT : 1.0;
      const factionMult = getFactionDamageMult(casterFaction, u.faction);
      const dmg = rollDamageVariance(LEGENDARY_ULT_DAMAGE * barrierMult * towerMult * factionMult);
      u.hp -= dmg;
      hitUnits.push({
        id: u.id,
        row: u.row,
        col: Number(u.col.toFixed(2)),
        dmg,
        barrier: barrierMult < 1 ? Math.round(barrierMult * 100) : null,
      });
    });
  }
  roomEmit(room, 'ult_fx', {
    type: 'legendary',
    team,
    rows: rowsHit,
    casterIds: legs.map((l) => l.id),
    hitUnits,
    label: `⚡ LEGENDARY BURST${Number.isInteger(targetRow) ? ` LANE ${targetRow + 1}` : ''}! (-${LEGENDARY_ULT_DAMAGE} HP)`,
  });
  return true;
}

module.exports = {
  triggerBombUlt,
  triggerFactionUlt,
  triggerLegendaryUlt,
};
