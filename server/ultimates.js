const {
  ROWS,
  ROW_BOMB_COOLDOWN,
  ROW_BOMB_DAMAGE,
  FACTION_ULT_COOLDOWN,
  LEGENDARY_ULT_COOLDOWN,
  LEGENDARY_ULT_DAMAGE,
  ULT_TOWER_DAMAGE_MULT,
} = require('./constants');

function triggerBombUlt(room, team, row, targetCol, roomEmit) {
  // Backwards compatibility if called as (room, team, row, roomEmit)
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
      const dmg = u.mode === 'tower'
        ? Math.round(ROW_BOMB_DAMAGE * ULT_TOWER_DAMAGE_MULT)
        : ROW_BOMB_DAMAGE;
      u.hp -= dmg;
      hitUnits.push({ id: u.id, row: u.row, col: Number(u.col.toFixed(2)), dmg });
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
    for (const u of gs.units) {
      if (u.team !== team && u.row === row && u.hp > 0) {
        u.hp -= 100;
        if (u.statuses) u.statuses.poison = Math.max(u.statuses.poison, 4.5);
        hitUnits.push({ id: u.id, row: u.row, col: Number(u.col.toFixed(2)), dmg: 100 });
      }
    }
    label = `🧟 PLAGUE LANE ${row + 1}! (-100 HP + Poison)`;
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
      u.hp -= 85;
      if (u.statuses) u.statuses.stun = Math.max(u.statuses.stun, 1.5);
      hitUnits.push({ id: u.id, row: u.row, col: Number(u.col.toFixed(2)), dmg: 85 });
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
  for (const u of gs.units) {
    if (u.team !== team && rowsHit.includes(u.row) && u.hp > 0) {
      const dmg = u.mode === 'tower'
        ? Math.round(LEGENDARY_ULT_DAMAGE * ULT_TOWER_DAMAGE_MULT)
        : LEGENDARY_ULT_DAMAGE;
      u.hp -= dmg;
      hitUnits.push({ id: u.id, row: u.row, col: Number(u.col.toFixed(2)), dmg });
    }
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
