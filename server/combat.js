const {
  COLS,
  DT,
  modeModifiers,
  FACTION_BEATS,
  LEGENDARY_COST_SCALE_PER_ALIVE,
  TAG_BONUS_CAP,
} = require('./constants');

function getFactionAdvantage() {
  // Replaced by Universal Trait Tags (computeTagDamageMult)
  return 0;
}

function computeUnitStats(mob, mode, aliveLegendaries = 0) {
  const mod = modeModifiers[mode];
  const isLegendary = mob.rarity === 'legendary' || mob.tier === 'legendary';
  const isRare = mob.rarity === 'rare' || mob.tier === 'rare';
  const legScale = isLegendary && aliveLegendaries > 0
    ? 1 + LEGENDARY_COST_SCALE_PER_ALIVE * aliveLegendaries
    : 1;
  const cost = Math.round(mob.base_cost * mod.cost_multiplier * legScale);
  const maxHp = Math.round(mob.base_hp * mod.hp_multiplier);
  const defaultCritChance = isLegendary ? 0.10 : isRare ? 0.07 : 0.05;
  const defaultCritMult = isLegendary ? 1.85 : isRare ? 1.65 : 1.50;
  const defaultCritRange = isLegendary
    ? 4
    : mob.range_type === 'melee' || mob.range_type === 'short'
      ? mob.max_range + 1
      : mob.max_range;
  return {
    mobId: mob.id,
    name: mob.name,
    faction: mob.faction,
    rangeType: mob.range_type,
    isLegendary,
    mode,
    cost,
    bounty: Math.floor(mob.base_cost * mod.cost_multiplier * mod.bounty_ratio),
    maxHp,
    hp: maxHp,
    damage: Math.round(mob.base_damage * mod.damage_multiplier),
    critChance: mob.crit_chance ?? defaultCritChance,
    critMultiplier: mob.crit_multiplier ?? defaultCritMult,
    critRange: mob.crit_range ?? defaultCritRange,
    attackCooldown: Number((mob.attack_cooldown * mod.attack_cooldown_multiplier).toFixed(2)),
    moveSpeed: Number((mob.move_speed * mod.move_speed_multiplier).toFixed(2)),
    minRange: mob.min_range,
    maxRange: mob.max_range,
    laneSpread: mob.lane_spread || 0,
    spawnCooldown: mob.spawn_cooldown,
    tags: Array.isArray(mob.tags) ? mob.tags : [],
    strongVsTags: Array.isArray(mob.strong_vs_tags) ? mob.strong_vs_tags : [],
    tagBonusMultiplier: mob.tag_bonus_multiplier || 1.18,
    lifestealPct: Math.min(0.20, Number(mob.lifesteal_pct || 0)),
    piercing: Math.max(0, Math.min(2, Number(mob.piercing || 0))),
    knockback: Math.max(0, Math.min(1.2, Number(mob.knockback || 0))),
    dodgePct: Math.min(0.25, (Number(mob.dodge_pct || 0) > 0 ? Number(mob.dodge_pct) : 0.04) + (mob.faction === 'shinobi' && mode === 'tower' ? 0.05 : 0)),
    blockPct: Math.min(0.25, Number(mob.block_pct || 0) > 0 ? Number(mob.block_pct) : 0.05),
    knockbackCd: 0,
    statuses: { stun: 0, poison: 0, slow: 0, frozen: 0, burn: 0 },
    statusTick: 0,
  };
}

function getActiveStatusList(u, gs) {
  const list = [];
  if (u.statuses) {
    for (const k of ['stun', 'poison', 'slow', 'frozen', 'burn']) {
      if (u.statuses[k] > 0) list.push(k);
    }
  }
  const isBerserk =
    (gs.frenzyTimer[u.team] > 0) ||
    (u.hp > 0 && u.hp <= u.maxHp * 0.35 && (u.rangeType === 'melee' || u.isLegendary));
  if (isBerserk) list.push('berserk');
  if (u.hasteTimer > 0) list.push('haste');
  return list;
}

function applyOnHitStatuses(room, attacker, target, isCrit, emitFn = null) {
  if (!target.statuses) return null;
  const id = attacker.mobId;
  let newStatus = null;
  // Poison sources (Zombie, Worm, Shinobi)
  if (id === 'zombie_spitter' || id === 'zombie_plague_mage' || id === 'worm_spore_burrower' || id === 'worm_acid_spitter' || (id === 'shinobi_seal_acolyte' && (isCrit || Math.random() < 0.24))) {
    target.statuses.poison = Math.max(target.statuses.poison, 4.0);
    newStatus = 'poison';
  }
  // Slow sources (Plant, Robot, Military)
  if (id === 'plant_vine_whip' || id === 'plant_druid_sage' || ((id === 'robot_drone' || id === 'military_sentry_operator') && Math.random() < 0.20)) {
    target.statuses.slow = Math.max(target.statuses.slow, 3.0);
    newStatus = 'slow';
  }
  // Frozen sources (Zombie, Human)
  if (id === 'zombie_soul_archer' || (id === 'human_star_sniper' && (isCrit || Math.random() < 0.22))) {
    target.statuses.frozen = Math.max(target.statuses.frozen, 2.5);
    newStatus = 'frozen';
  }
  // Burn sources (Human, Worm, Military, Shinobi, Pirate)
  if (id === 'human_pyro_captain' || id === 'human_mortar' || id === 'worm_magma_broodling' || id === 'worm_hive_skimmer' || id === 'military_grenadier' || id === 'military_mortar_trooper' || (id === 'shinobi_bomb_shinobi' && Math.random() < 0.30) || (id === 'pirate_powder_keg' && Math.random() < 0.40) || (id === 'pirate_heavy_cannon' && (isCrit || Math.random() < 0.25))) {
    target.statuses.burn = Math.max(target.statuses.burn, 3.5);
    newStatus = 'burn';
  }
  // Stun sources (Robot, Plant, Military, Pirate)
  if (
    ((id === 'robot_crusher' || id === 'robot_tesla_lord' || id === 'robot_omega' || id === 'robot_spark_bot') &&
      (isCrit || Math.random() < (id === 'robot_spark_bot' ? 0.14 : 0.22))) ||
    ((id === 'plant_elder_titan' || id === 'military_pulse_gunner' || id === 'pirate_heavy_cannon') && (isCrit || Math.random() < 0.18))
  ) {
    target.statuses.stun = Math.max(target.statuses.stun, 1.2);
    newStatus = 'stun';
  }

  if (!newStatus || target.hp <= 0) return null;
  const st = target.statuses;
  let reaction = null;
  if (newStatus === 'burn' && st.poison > 0) {
    st.poison = 0;
    target.hp -= 65;
    reaction = { name: 'TOXIC BLAST!', icon: '💥', bonus: 65, cls: 'crit' };
  } else if (newStatus === 'burn' && st.frozen > 0) {
    st.frozen = 0;
    target.hp -= 55;
    reaction = { name: 'MELT!', icon: '💧', bonus: 55, cls: 'emp' };
  } else if (newStatus === 'stun' && st.slow > 0) {
    st.slow = 0;
    target.hp -= 45;
    reaction = { name: 'CRUSH!', icon: '🔨', bonus: 45, cls: 'legendary' };
  } else if (newStatus === 'frozen' && st.poison > 0) {
    st.slow = Math.max(st.slow, 3.0);
    target.hp -= 40;
    reaction = { name: 'FROST BITE!', icon: '🧊', bonus: 40, cls: 'emp' };
  }

  if (reaction && room) {
    if (room.gameState.stats?.[attacker.team]) {
      room.gameState.stats[attacker.team].reactions += 1;
    }
    if (emitFn) {
      emitFn(room, 'reaction_fx', {
        team: attacker.team,
        row: target.row,
        col: Number(target.col.toFixed(2)),
        targetId: target.id,
        ...reaction,
      });
    }
  }
  return reaction;
}

function isValidTowerZone(team, col) {
  if (team === 1) return col >= 0 && col <= 3;
  return col >= 16 && col <= 19;
}

function getTeamDir(team) {
  return team === 1 ? 1 : -1;
}

function getTeamFactionCounts(room, team) {
  const { FACTIONS } = require('./constants');
  const counts = {};
  for (const f of FACTIONS) counts[f] = 0;
  let legCount = 0;
  for (const u of room.gameState.units) {
    if (u.team !== team || u.hp <= 0) continue;
    if (counts[u.faction] === undefined) counts[u.faction] = 0;
    counts[u.faction]++;
    if (u.isLegendary) legCount++;
  }
  const readyFactions = Object.entries(counts)
    .filter(([, c]) => c >= 3)
    .map(([f]) => f);
  return { counts, readyFactions, readyFaction: readyFactions[0] || null, legCount };
}

function findClosestTarget(unit, allUnits, overrideMaxRange = null) {
  const dir = getTeamDir(unit.team);
  const effectiveMax = overrideMaxRange !== null ? overrideMaxRange : unit.maxRange;
  const spread = unit.laneSpread || 0;
  let closest = null;
  let minScore = Infinity;

  for (const other of allUnits) {
    if (other.team === unit.team || other.hp <= 0) continue;
    const rowDiff = Math.abs(other.row - unit.row);
    if (rowDiff > spread) continue;
    const dist = (other.col - unit.col) * dir;
    if (dist >= -0.35 && dist <= effectiveMax) {
      const score = dist + rowDiff * 0.35;
      if (score < minScore) {
        minScore = score;
        closest = other;
      }
    }
  }
  return closest;
}

function canAttackEnemyBase(unit, overrideMaxRange = null) {
  const dir = getTeamDir(unit.team);
  const effectiveMax = overrideMaxRange !== null ? overrideMaxRange : unit.maxRange;
  const enemyBaseCol = unit.team === 1 ? COLS - 1 : 0;
  const distToBase = (enemyBaseCol - unit.col) * dir;
  return distToBase >= 0 && distToBase <= effectiveMax;
}

function canWalkerAdvance(unit, allUnits) {
  if (findClosestTarget(unit, allUnits) || canAttackEnemyBase(unit)) {
    return false;
  }
  const dir = getTeamDir(unit.team);
  const nextCol = unit.col + dir * unit.moveSpeed * DT;
  if (nextCol < 0 || nextCol > COLS - 1) return false;

  const enemyBlocking = allUnits.some((other) => {
    if (other.team === unit.team || other.row !== unit.row || other.hp <= 0) {
      return false;
    }
    const dist = (other.col - unit.col) * dir;
    return dist >= -0.2 && dist <= 0.65;
  });
  return !enemyBlocking;
}

function canSellUnit(unit, team) {
  if (!unit || unit.team !== team || unit.hp <= 0) return false;
  if (unit.mode === 'tower') return true;
  // Walkers CAN be sold while still inside their own spawn zone!
  if (unit.mode === 'walker') {
    return isValidTowerZone(team, Math.round(unit.col));
  }
  return false;
}

function getSellRefund(unit) {
  return Math.floor(unit.cost * 0.5);
}

/**
 * Barrier falloff for linear lane attacks (frontline absorbs full hit, backline takes less).
 * hitIndex: 0 = closest to attacker, 1 = second, etc.
 */
function computeLinearBarrierMult(hitIndex) {
  if (hitIndex <= 0) return 1.0;
  if (hitIndex === 1) return 0.80;
  if (hitIndex === 2) return 0.65;
  if (hitIndex === 3) return 0.50;
  return 0.40;
}

/**
 * Radial falloff for area attacks (BOM 1x5, EMP 3x5): center gets full hit, edges get less.
 */
function computeRadialFalloffMult(rowDist, colDist) {
  const d = Math.hypot(rowDist, colDist);
  if (d < 0.6) return 1.0;
  if (d < 1.5) return 0.78;
  if (d < 2.5) return 0.58;
  return 0.45;
}

function getFactionDamageMult() {
  // Replaced by Universal Trait Tags (computeTagDamageMult)
  return 1.0;
}

/**
 * Universal Trait Tag bonus multiplier (capped at +25% / TAG_BONUS_CAP).
 * Never stacks uncontrollably even when target has multiple matching tags.
 */
function computeTagDamageMult(attacker, defender) {
  const strong = attacker?.strongVsTags;
  const tags = defender?.tags;
  if (!Array.isArray(strong) || !Array.isArray(tags) || strong.length === 0 || tags.length === 0) {
    return 1.0;
  }
  const hasMatch = strong.some((t) => tags.includes(t));
  if (!hasMatch) return 1.0;
  return Math.min(TAG_BONUS_CAP, attacker.tagBonusMultiplier || 1.18);
}

/**
 * Natural RPG damage range roll (default 88% to 115% of base value).
 */
function rollDamageVariance(baseDamage, minMult = 0.88, maxMult = 1.15) {
  const mult = minMult + Math.random() * (maxMult - minMult);
  return Math.max(1, Math.round(baseDamage * mult));
}

module.exports = {
  getFactionAdvantage,
  getFactionDamageMult,
  computeTagDamageMult,
  rollDamageVariance,
  computeLinearBarrierMult,
  computeRadialFalloffMult,
  computeUnitStats,
  getActiveStatusList,
  applyOnHitStatuses,
  isValidTowerZone,
  getTeamDir,
  getTeamFactionCounts,
  findClosestTarget,
  canAttackEnemyBase,
  canWalkerAdvance,
  canSellUnit,
  getSellRefund,
};
