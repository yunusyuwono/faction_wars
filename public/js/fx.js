    function showBanner(text, cls = 'legendary', durationMs = 2000) {
      eventBannerEl.textContent = text;
      eventBannerEl.className = `event-banner ${cls} show`;
      clearTimeout(bannerTimer);
      bannerTimer = setTimeout(() => {
        eventBannerEl.classList.remove('show');
      }, durationMs);
    }

    function shakeBoard(hard = false) {
      if (typeof RUNTIME_VFX_CFG !== 'undefined' && RUNTIME_VFX_CFG.enableScreenShake === false) return;
      const cls = hard ? 'shake-hard' : 'shake';
      boardWrapEl.classList.remove('shake', 'shake-hard');
      void boardWrapEl.offsetWidth;
      boardWrapEl.classList.add(cls);
    }

    function flashArena(bgColor) {
      const f = document.createElement('div');
      f.className = 'fx-screen-flash';
      f.style.background = bgColor;
      shotsLayerEl.appendChild(f);
      setTimeout(() => f.remove(), 400);
    }

    function spawnBurst(row, col, emoji, delayMs = 0) {
      // Upgraded: routes legacy emoji calls to GPU-accelerated rich 2D VFX
      const kind =
        emoji === '🔥' || emoji === '💥' ? 'fire'
        : emoji === '⚡' ? 'electric'
        : emoji === '✨' ? 'gold'
        : emoji === '💚' ? 'heal'
        : emoji === '☠️' ? 'plague'
        : null;
      if (kind) {
        setTimeout(() => spawnRichBurst(row, col, kind), delayMs);
        return;
      }
      setTimeout(() => {
        const el = document.createElement('div');
        el.className = 'fx-burst';
        el.textContent = emoji;
        el.style.left = `${((col + 0.5) / cols) * 100}%`;
        el.style.top = `${((row + 0.5) / rows) * 100}%`;
        shotsLayerEl.appendChild(el);
        setTimeout(() => el.remove(), 520);
      }, delayMs);
    }

    function spawnShockwave(row, col, kind = 'fire', delayMs = 0) {
      setTimeout(() => {
        const el = document.createElement('div');
        el.className = `vfx-shockwave ${kind}`;
        el.style.left = `${((col + 0.5) / cols) * 100}%`;
        el.style.top = `${((row + 0.5) / rows) * 100}%`;
        shotsLayerEl.appendChild(el);
        setTimeout(() => el.remove(), 540);
      }, delayMs);
    }

    function spawnRichBurst(row, col, kind = 'fire') {
      // Adaptive VFX quality: core flash + shockwave always render; spark count scales down smoothly only when crowded!
      if (!shotsLayerEl) return;
      const activeFx = shotsLayerEl.childElementCount;
      if (activeFx > 95) return;
      const cx = ((col + 0.5) / cols) * 100;
      const cy = ((row + 0.5) / rows) * 100;

      // Glowing core flash
      const core = document.createElement('div');
      core.className = `vfx-core ${kind}`;
      core.style.left = `${cx}%`;
      core.style.top = `${cy}%`;
      shotsLayerEl.appendChild(core);
      setTimeout(() => core.remove(), 360);

      // Expanding shockwave ring
      spawnShockwave(row, col, kind, 0);

      // Adaptive directional CSS spark shards (6 normal -> 3 crowded -> 0 extreme)
      const shardCount = activeFx > 65 ? 0 : activeFx > 35 ? 3 : 6;
      for (let i = 0; i < shardCount; i++) {
        const sp = document.createElement('div');
        sp.className = `vfx-spark ${kind}`;
        const ang = (Math.PI * 2 * i) / shardCount + (Math.random() - 0.5) * 0.35;
        const dist = 26 + Math.random() * 26;
        sp.style.left = `${cx}%`;
        sp.style.top = `${cy}%`;
        sp.style.setProperty('--dx', `${Math.cos(ang) * dist}px`);
        sp.style.setProperty('--dy', `${Math.sin(ang) * dist}px`);
        sp.style.setProperty('--rot', `${(ang * 180) / Math.PI}deg`);
        shotsLayerEl.appendChild(sp);
        setTimeout(() => sp.remove(), 440);
      }
    }

    function spawnSunPillar(row, col, kind = 'gold', delayMs = 0) {
      setTimeout(() => {
        const el = document.createElement('div');
        el.className = `vfx-sun-pillar ${kind}`;
        el.style.left = `${((col + 0.5) / cols) * 100}%`;
        el.style.top = `${((row + 0.5) / rows) * 100}%`;
        shotsLayerEl.appendChild(el);
        setTimeout(() => el.remove(), 620);
      }, delayMs);
    }

    function spawnSvgLightning(row, col, delayMs = 0) {
      setTimeout(() => {
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        svg.setAttribute('viewBox', '0 0 60 180');
        svg.setAttribute('class', 'vfx-svg-bolt');
        svg.style.left = `${((col + 0.5) / cols) * 100}%`;
        svg.style.top = `${((row + 0.5) / rows) * 100}%`;
        const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        path.setAttribute('d', 'M32 0 L18 52 L34 56 L14 114 L31 118 L24 180');
        path.setAttribute('fill', 'none');
        path.setAttribute('stroke', '#e0f7ff');
        path.setAttribute('stroke-width', '5');
        path.setAttribute('stroke-linecap', 'round');
        path.setAttribute('stroke-linejoin', 'round');
        svg.appendChild(path);
        const branch = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        branch.setAttribute('d', 'M24 62 L44 92 M20 112 L42 138');
        branch.setAttribute('fill', 'none');
        branch.setAttribute('stroke', '#38bdf8');
        branch.setAttribute('stroke-width', '2.5');
        branch.setAttribute('stroke-linecap', 'round');
        svg.appendChild(branch);
        shotsLayerEl.appendChild(svg);
        setTimeout(() => svg.remove(), 340);
      }, delayMs);
    }

    function spawnPlagueCloud(row, col, delayMs = 0) {
      setTimeout(() => {
        const el = document.createElement('div');
        el.className = 'vfx-plague-cloud';
        el.style.left = `${((col + 0.5) / cols) * 100}%`;
        el.style.top = `${((row + 0.5) / rows) * 100}%`;
        shotsLayerEl.appendChild(el);
        setTimeout(() => el.remove(), 760);
      }, delayMs);
    }

    function spawnLaneBeam(row, kind = 'gold', reverse = false) {
      const el = document.createElement('div');
      el.className = `vfx-lane-beam ${kind}${reverse ? ' rev' : ''}`;
      el.style.top = `${((row + 0.5) / rows) * 100}%`;
      shotsLayerEl.appendChild(el);
      setTimeout(() => el.remove(), 580);
    }

    function spawnLightning(col) {
      spawnSvgLightning(2, col, 0);
    }

    function spawnMeteor(row, reverse = false) {
      const el = document.createElement('div');
      el.className = 'fx-meteor';
      el.style.top = `${((row + 0.5) / rows) * 100}%`;
      if (reverse) {
        el.style.transform = 'translateY(-50%) scaleX(-1)';
      }
      shotsLayerEl.appendChild(el);
      setTimeout(() => el.remove(), 440);
    }

    function spawnRowFx(row, cls) {
      const el = document.createElement('div');
      el.className = `row-fx ${cls}`;
      if (row !== null && row !== undefined) {
        el.style.top = `${(row / rows) * 100}%`;
      }
      shotsLayerEl.appendChild(el);
      setTimeout(() => el.remove(), 680);
    }

    let activeUltFaction = null; // when selectedMode === 'faction_ult'

    function showFloatingText(row, col, text, extraClass = '') {
      const el = document.createElement('div');
      el.className = `dmg-float ${extraClass}`;
      el.textContent = text;
      el.style.left = `${((col + 0.5) / cols) * 100}%`;
      el.style.top = `${((row + 0.25) / rows) * 100}%`;
      shotsLayerEl.appendChild(el);
      setTimeout(() => el.remove(), 700);
    }

    function triggerUnitAnim(unitId, className) {
      if (!unitId) return;
      const el = unitElements.get(unitId);
      if (!el) return;
      el.classList.remove(className);
      void el.offsetWidth; // restart animation
      el.classList.add(className);
    }

    function drawBeam(fromRow, fromCol, toRow, toCol, className, durationMs = 200) {
      const wrapW = shotsLayerEl.clientWidth || 800;
      const wrapH = shotsLayerEl.clientHeight || 200;
      const x1 = ((fromCol + 0.5) / cols) * wrapW;
      const y1 = ((fromRow + 0.5) / rows) * wrapH;
      const x2 = ((toCol + 0.5) / cols) * wrapW;
      const y2 = ((toRow + 0.5) / rows) * wrapH;
      const dx = x2 - x1;
      const dy = y2 - y1;
      const len = Math.max(10, Math.hypot(dx, dy));
      const angle = (Math.atan2(dy, dx) * 180) / Math.PI;

      const el = document.createElement('div');
      el.className = className;
      el.style.left = `${x1}px`;
      el.style.top = `${y1}px`;
      el.style.width = `${len}px`;
      el.style.transformOrigin = '0 50%';
      el.style.transform = `translateY(-50%) rotate(${angle}deg)`;
      shotsLayerEl.appendChild(el);
      setTimeout(() => el.remove(), durationMs);
    }

    const PROJ_MAP = {
      human_pyro_captain: { icon: '🔥', cls: 'fire' },
      human_mortar:       { icon: '💣', cls: 'fire' },
      human_archer:       { icon: '🏹', cls: 'arrow' },
      human_rifle:        { icon: '➶', cls: 'arrow' },
      human_star_sniper:  { icon: '💠', cls: 'laser' },
      plant_pea:          { icon: '🟢', cls: 'acid' },
      plant_thorn_dart:   { icon: '➴', cls: 'arrow' },
      plant_druid_sage:   { icon: '🍃', cls: 'acid' },
      plant_solar_lotus:  { icon: '✨', cls: 'fire' },
      zombie_spitter:     { icon: '🧪', cls: 'acid' },
      zombie_plague_mage: { icon: '☠️', cls: 'acid' },
      zombie_bone_lancer: { icon: '🦴', cls: 'arrow' },
      zombie_soul_archer: { icon: '❄️', cls: 'laser' },
      zombie_brute_gun:   { icon: '💥', cls: 'fire' },
      robot_drone:        { icon: '⚡', cls: 'laser' },
      robot_sniper:       { icon: '🔹', cls: 'laser' },
      robot_tesla_lord:   { icon: '⚡', cls: 'laser' },
      robot_ion_cannon:   { icon: '🔷', cls: 'laser' },
      worm_spore_burrower:  { icon: '🟢', cls: 'acid' },
      worm_acid_spitter:    { icon: '🧪', cls: 'acid' },
      worm_hive_skimmer:    { icon: '✨', cls: 'laser' },
      worm_magma_broodling: { icon: '🔥', cls: 'fire' },
    };

    const CUSTOM_PROJECTILES = new Set([
      'human_rifle', 'human_archer', 'human_mortar', 'human_pyro_captain', 'human_star_sniper',
      'plant_pea', 'plant_thorn_dart', 'plant_druid_sage', 'plant_solar_lotus',
      'zombie_spitter', 'zombie_brute_gun', 'zombie_bone_lancer', 'zombie_plague_mage', 'zombie_soul_archer',
      'robot_drone', 'robot_sniper', 'robot_tesla_lord', 'robot_ion_cannon',
      'worm_spore_burrower', 'worm_acid_spitter', 'worm_hive_skimmer', 'worm_magma_broodling',
    ]);

    const CUSTOM_MELEE_VFX = new Set([
      'human_brawler', 'human_knight', 'human_valkyrie', 'human_riot',
      'plant_vine_whip', 'plant_chomper', 'plant_elder_titan', 'plant_sprout', 'plant_ironbark',
      'robot_sawbot', 'robot_brawler', 'robot_crusher', 'robot_omega', 'robot_spark_bot',
      'zombie_crawler', 'zombie_shambler', 'zombie_butcher', 'zombie_dread_lord',
      'worm_sand_wyrmling', 'worm_pebble_hopper', 'worm_coil_jumper', 'worm_spine_lasher', 'worm_dread_tunneler',
      'boss_human_king_arthur', 'boss_plant_worldtree_wyrm', 'boss_zombie_grave_behemoth', 'boss_robot_clockwork_leviathan', 'boss_worm_obsidian_magma_wyrm',
    ]);

    const LEGENDARY_WAVE_AURA = new Set([
      'human_valkyrie', 'plant_elder_titan', 'robot_omega', 'zombie_dread_lord', 'worm_dread_tunneler',
      'boss_human_king_arthur', 'boss_plant_worldtree_wyrm', 'boss_zombie_grave_behemoth', 'boss_robot_clockwork_leviathan', 'boss_worm_obsidian_magma_wyrm',
    ]);

    function hasCustomProj(mobId) {
      return CUSTOM_PROJECTILES.has(mobId) || Boolean(availableVfx?.units?.[mobId]?.proj);
    }

    function hasCustomMeleeVfx(mobId) {
      return CUSTOM_MELEE_VFX.has(mobId) || Boolean(availableVfx?.units?.[mobId]?.proj);
    }

    function hasWaveVfx(mobId) {
      return LEGENDARY_WAVE_AURA.has(mobId) || Boolean(availableVfx?.units?.[mobId]?.wave);
    }

    function hasCritVfx(mobId, kind = 'impact') {
      if (LEGENDARY_CRIT_VFX.has(mobId)) return true;
      const u = availableVfx?.units?.[mobId];
      return Boolean(u && (kind === 'proj' ? u.critProj : u.critImpact));
    }

    function hasAnimVfxStrip(mobId) {
      return ANIM_VFX_MOBS.has(mobId) || Boolean(availableVfx?.units?.[mobId]?.strip);
    }

    function spawnMeleeVfx(s, targetRow) {
      const midCol = (s.fromCol + s.toCol) / 2;
      const midRow = (s.row + targetRow) / 2;
      const isLeft = s.team === 2;

      // Sync with Frame 3 (Release/Impact peak ~90ms into lunge animation)
      setTimeout(() => {
        if (hasCustomMeleeVfx(s.mobId)) {
          const slash = document.createElement('img');
          slash.className = `melee-slash-img${isLeft ? ' flip' : ''}`;
          slash.src = `/assets/projectiles/${s.mobId}/proj.png`;
          slash.style.left = `${((midCol + 0.5) / cols) * 100}%`;
          slash.style.top = `${((midRow + 0.5) / rows) * 100}%`;
          shotsLayerEl.appendChild(slash);
          setTimeout(() => slash.remove(), 260);

          const imp = document.createElement('img');
          imp.className = 'impact-vfx-img';
          imp.src = `/assets/projectiles/${s.mobId}/impact.png`;
          imp.style.left = `${((s.toCol + 0.5) / cols) * 100}%`;
          imp.style.top = `${((targetRow + 0.5) / rows) * 100}%`;
          shotsLayerEl.appendChild(imp);
          setTimeout(() => imp.remove(), 300);
        } else {
          const clash = document.createElement('div');
          clash.className = 'melee-clash';
          clash.style.left = `${((midCol + 0.5) / cols) * 100}%`;
          clash.style.top = `${((midRow + 0.5) / rows) * 100}%`;
          shotsLayerEl.appendChild(clash);
          setTimeout(() => clash.remove(), 200);
        }

        // Separate lane_spread wave/aura layer for Legendaries/Bosses (uses crit_proj on CRIT!)
        if (hasWaveVfx(s.mobId) && (targetRow !== s.row || s.isCrit || Math.abs(s.toCol - s.fromCol) >= 1.2)) {
          const useCrit = s.isCrit && hasCritVfx(s.mobId, 'proj');
          const wave = document.createElement('img');
          wave.className = `lane-aura-fx${isLeft ? ' flip' : ''}`;
          wave.src = `/assets/projectiles/${s.mobId}/${useCrit ? 'crit_proj.png' : 'wave.png'}`;
          wave.style.left = `${((midCol + 0.5) / cols) * 100}%`;
          wave.style.top = `${((targetRow + 0.5) / rows) * 100}%`;
          laneAuraLayerEl.appendChild(wave);
          setTimeout(() => wave.remove(), useCrit ? 460 : 380);
        }
      }, 90);
    }

    const LEGENDARY_CRIT_VFX = new Set([
      'human_valkyrie', 'human_pyro_captain', 'human_star_sniper',
      'plant_elder_titan', 'plant_druid_sage', 'plant_solar_lotus',
      'robot_omega', 'robot_tesla_lord', 'robot_ion_cannon',
      'zombie_dread_lord', 'zombie_plague_mage', 'zombie_soul_archer',
      'worm_dread_tunneler', 'worm_hive_skimmer', 'worm_magma_broodling',
      'boss_human_king_arthur', 'boss_plant_worldtree_wyrm', 'boss_zombie_grave_behemoth', 'boss_robot_clockwork_leviathan', 'boss_worm_obsidian_magma_wyrm',
    ]);

    const ANIM_VFX_MOBS = new Set([
      // Batch 5 (16 Common)
      'zombie_shambler', 'zombie_crawler', 'zombie_butcher', 'zombie_spitter',
      'plant_sprout', 'plant_ironbark', 'plant_chomper', 'plant_pea',
      'robot_spark_bot', 'robot_sawbot', 'robot_brawler', 'robot_sniper',
      'human_riot', 'human_brawler', 'human_knight', 'human_archer',
      // Batch 4 (2 remaining Common + 6 multi-lane Rare)
      'human_rifle', 'zombie_bone_lancer', 'human_mortar', 'zombie_brute_gun',
      'plant_thorn_dart', 'plant_vine_whip', 'robot_drone', 'robot_crusher',
      // Batch 3 (12 Legendary ★ -> 36/36 mobs complete!)
      'human_valkyrie', 'human_pyro_captain', 'human_star_sniper', 'plant_elder_titan',
      'plant_druid_sage', 'plant_solar_lotus', 'robot_omega', 'robot_ion_cannon',
      'robot_tesla_lord', 'zombie_dread_lord', 'zombie_plague_mage', 'zombie_soul_archer',
      // Giant Worm faction (9/9 mobs -> 45/45 mobs complete!)
      'worm_sand_wyrmling', 'worm_pebble_hopper', 'worm_spore_burrower',
      'worm_acid_spitter', 'worm_coil_jumper', 'worm_spine_lasher',
      'worm_dread_tunneler', 'worm_hive_skimmer', 'worm_magma_broodling',
    ]);

    const IS_MOBILE_FX = /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent) || window.innerWidth <= 960;
    let MAX_ACTIVE_VFX_STRIPS = IS_MOBILE_FX ? 10 : 22;
    let RUNTIME_VFX_CFG = {
      projBaseFlightMs: 165,
      projMsPerBlock: 24,
      projMinFlightMs: 190,
      projMaxFlightMs: 380,
      enableCritWave: true,
      enableScreenShake: true,
    };
    window.applyRuntimeVfxConfig = function applyRuntimeVfxConfig(vfx) {
      if (!vfx) return;
      if (IS_MOBILE_FX && Number.isFinite(Number(vfx.maxActiveVfxMobile))) MAX_ACTIVE_VFX_STRIPS = Math.max(2, Number(vfx.maxActiveVfxMobile));
      if (!IS_MOBILE_FX && Number.isFinite(Number(vfx.maxActiveVfxDesktop))) MAX_ACTIVE_VFX_STRIPS = Math.max(4, Number(vfx.maxActiveVfxDesktop));
      RUNTIME_VFX_CFG = { ...RUNTIME_VFX_CFG, ...vfx };
    };
    let activeVfxStripCount = 0;

    function spawnStrip4(row, col, url, extraCls = '', isLeft = false, delayMs = 0, durationMs = 420) {
      if (activeVfxStripCount >= MAX_ACTIVE_VFX_STRIPS) return;
      activeVfxStripCount++;
      setTimeout(() => {
        const el = document.createElement('div');
        el.className = `vfx-strip-4 ${extraCls}${isLeft ? ' flip' : ''}`;
        el.style.left = `${((col + 0.5) / cols) * 100}%`;
        el.style.top = `${((row + 0.5) / rows) * 100}%`;
        el.style.backgroundImage = `url('${url}')`;
        shotsLayerEl.appendChild(el);
        setTimeout(() => {
          el.remove();
          activeVfxStripCount = Math.max(0, activeVfxStripCount - 1);
        }, durationMs);
      }, delayMs);
    }

    function spawnAnimVfxStrip(row, col, mobId, isLeft = false, delayMs = 0) {
      if (!hasAnimVfxStrip(mobId)) return false;
      if (activeVfxStripCount >= MAX_ACTIVE_VFX_STRIPS) return true;
      activeVfxStripCount++;
      setTimeout(() => {
        const el = document.createElement('div');
        el.className = `vfx-strip-fx${isLeft ? ' flip' : ''}`;
        el.style.left = `${((col + 0.5) / cols) * 100}%`;
        el.style.top = `${((row + 0.5) / rows) * 100}%`;
        el.style.backgroundImage = `url('/assets/projectiles/${mobId}/vfx_strip.webp')`;
        shotsLayerEl.appendChild(el);
        setTimeout(() => {
          el.remove();
          activeVfxStripCount = Math.max(0, activeVfxStripCount - 1);
        }, 400);
      }, delayMs);
      return true;
    }

    function spawnImpactVfx(row, col, mobId, isCrit = false, isLeft = false) {
      if (!isCrit && spawnAnimVfxStrip(row, col, mobId, isLeft, 0)) return;
      if (!hasCustomProj(mobId)) return;
      const useCrit = isCrit && hasCritVfx(mobId, 'impact');
      const img = document.createElement('img');
      img.className = 'impact-vfx-img';
      img.src = `/assets/projectiles/${mobId}/${useCrit ? 'crit_impact.png' : 'impact.png'}`;
      img.style.left = `${((col + 0.5) / cols) * 100}%`;
      img.style.top = `${((row + 0.5) / rows) * 100}%`;
      if (useCrit) {
        img.style.width = 'clamp(38px, 5.8vw, 68px)';
        img.style.height = 'clamp(38px, 5.8vw, 68px)';
        img.style.filter = 'drop-shadow(0 0 10px rgba(242, 204, 96, 0.9))';
      }
      shotsLayerEl.appendChild(img);
      setTimeout(() => img.remove(), useCrit ? 380 : 300);
    }

    function spawnFlyingProjectile(s, targetRow) {
      const sx = ((s.fromCol + 0.5) / cols) * 100;
      const sy = ((s.row + 0.5) / rows) * 100;
      const ex = ((s.toCol + 0.5) / cols) * 100;
      const ey = ((targetRow + 0.5) / rows) * 100;
      const distBlocks = Math.max(0.5, Math.hypot(s.toCol - s.fromCol, targetRow - s.row));
      // Distance-proportional flight time driven by live Admin VFX config
      const flightMs = Math.round(
        Math.min(
          RUNTIME_VFX_CFG.projMaxFlightMs,
          Math.max(RUNTIME_VFX_CFG.projMinFlightMs, RUNTIME_VFX_CFG.projBaseFlightMs + distBlocks * RUNTIME_VFX_CFG.projMsPerBlock)
        )
      );

      if (hasCustomProj(s.mobId)) {
        const useCrit = s.isCrit && hasCritVfx(s.mobId, 'proj');
        const wrapW = shotsLayerEl.clientWidth || 800;
        const wrapH = shotsLayerEl.clientHeight || 200;
        const dx = ((s.toCol - s.fromCol) / cols) * wrapW;
        const dy = ((targetRow - s.row) / rows) * wrapH;
        const deg = (Math.atan2(dy, dx) * 180) / Math.PI;

        const img = document.createElement('img');
        img.className = 'flying-proj-img';
        img.src = `/assets/projectiles/${s.mobId}/${useCrit ? 'crit_proj.png' : 'proj.png'}`;
        img.style.left = `${sx}%`;
        img.style.top = `${sy}%`;
        img.style.transition = `left ${flightMs}ms linear, top ${flightMs}ms linear`;
        img.style.transform =
          dx < 0
            ? `translate(-50%, -50%) scaleX(-1) rotate(${180 - deg}deg)`
            : `translate(-50%, -50%) rotate(${deg}deg)`;
        if (useCrit) {
          img.style.width = 'clamp(38px, 5.4vw, 62px)';
          img.style.height = 'clamp(38px, 5.4vw, 62px)';
          img.style.filter = 'drop-shadow(0 0 10px rgba(242, 204, 96, 0.95))';
        }
        shotsLayerEl.appendChild(img);
        // Double rAF guarantees initial position is painted so CSS transition never teleports!
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            img.style.left = `${ex}%`;
            img.style.top = `${ey}%`;
          });
        });
        setTimeout(() => {
          img.remove();
          spawnImpactVfx(targetRow, s.toCol, s.mobId, s.isCrit, dx < 0);
        }, flightMs + 20);
        return;
      }

      const spec = PROJ_MAP[s.mobId] || (s.faction === 'robot' ? { icon: '⚡', cls: 'laser' } : s.faction === 'plant' ? { icon: '🍃', cls: 'acid' } : { icon: '•', cls: '' });
      const el = document.createElement('div');
      el.className = `flying-proj ${spec.cls}`;
      el.textContent = spec.icon;
      el.style.left = `${sx}%`;
      el.style.top = `${sy}%`;
      el.style.transition = `left ${flightMs}ms linear, top ${flightMs}ms linear`;
      if (s.team === 2) el.style.transform = 'translate(-50%, -50%) scaleX(-1)';
      shotsLayerEl.appendChild(el);
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          el.style.left = `${ex}%`;
          el.style.top = `${ey}%`;
        });
      });
      setTimeout(() => el.remove(), flightMs + 25);
    }

    function renderShots(shots) {
      if (!shots || shots.length === 0) return;
      for (const s of shots) {
        const targetRow = s.toRow ?? s.row;
        playShootSfx(s.rangeType, s.isLegendary, s.isCrit, s.faction, s.mobId);
        triggerUnitAnim(s.attackerId, s.team === 1 ? 'lunge-p1' : 'lunge-p2');
        setUnitTempState(s.attackerId, s.attackVariant === 2 ? 'attack2' : 'attack', s.attackVariant === 2 ? 560 : 390);
        if (s.mobId && (s.mobId.startsWith('boss_') || availableVfx?.units?.[s.mobId]?.attack1)) {
          const isV2 = s.attackVariant === 2;
          const vfxEntry = availableVfx?.units?.[s.mobId];
          const hasBossStrip = !vfxEntry || Boolean(isV2 ? vfxEntry.attack2 : vfxEntry.attack1);
          if (hasBossStrip) {
            spawnStrip4(
              targetRow,
              isV2 ? (s.fromCol + s.toCol) / 2 : s.toCol,
              `/assets/projectiles/${s.mobId}/${isV2 ? 'attack2_strip.webp' : 'attack1_strip.webp'}`,
              'boss-vfx',
              s.team === 2,
              130,
              480
            );
          } else {
            spawnRichBurst(targetRow, s.toCol, isV2 ? 'fire' : 'gold');
          }
          if (isV2) shakeBoard(false);
        } else if (s.attackVariant === 2) {
          shakeBoard(false);
          if (s.mobId === 'boss_human_king_arthur') {
            spawnLaneBeam(targetRow, 'gold', true);
            spawnSunPillar(targetRow, s.toCol, 'gold', 0);
          } else if (s.mobId === 'boss_plant_worldtree_wyrm') {
            spawnLaneBeam(targetRow, 'plague', true);
            spawnPlagueCloud(targetRow, s.toCol, 0);
          } else if (s.mobId === 'boss_zombie_grave_behemoth') {
            spawnLaneBeam(targetRow, 'plague', true);
            spawnPlagueCloud(targetRow, s.toCol, 0);
          } else if (s.mobId === 'boss_robot_clockwork_leviathan') {
            spawnSvgLightning(targetRow, s.toCol, 0);
            spawnRichBurst(targetRow, s.toCol, 'electric');
          }
        }
        if (s.targetId) {
          triggerUnitAnim(s.targetId, 'hit-flash');
          setUnitTempState(s.targetId, 'hurt', 220);
        }

        if (s.dodged) {
          showFloatingText(targetRow, s.toCol, 'DODGE!', 'adv');
        } else if (s.damage) {
          const advTag = s.advantage === 1 ? '▲' : s.advantage === -1 ? '▼' : '';
          const dmgText = s.blocked
            ? `BLOCK! -${s.damage}`
            : s.isCrit
              ? `CRIT! -${s.damage}${advTag}`
              : `-${s.damage}${advTag}`;
          const cls = s.blocked
            ? 'legendary'
            : s.isCrit
              ? 'crit'
              : s.isLegendary
                ? 'legendary'
                : s.advantage === 1
                  ? 'adv'
                  : s.advantage === -1
                    ? 'dis'
                    : '';
          showFloatingText(targetRow, s.toCol, dmgText, cls);
        }

        if (s.isCrit && RUNTIME_VFX_CFG.enableCritWave !== false && Math.hypot(s.toCol - s.fromCol, targetRow - s.row) >= 0.8) {
          drawBeam(s.row, s.fromCol, targetRow, s.toCol, `crit-wave ${s.faction || 'human'}`, 300);
        }

        if (s.rangeType === 'melee' || s.rangeType === 'short') {
          if (hasAnimVfxStrip(s.mobId)) {
            // Sync right with Frame 3 (~140ms) of the 5-frame attack animation!
            spawnAnimVfxStrip(targetRow, (s.fromCol + s.toCol) / 2, s.mobId, s.team === 2, 140);
          } else {
            spawnMeleeVfx(s, targetRow);
          }
          continue;
        }
        // Removed distracting .shot-line laser beam so custom projectile sprites fly cleanly!
        spawnFlyingProjectile(s, targetRow);
      }
    }

