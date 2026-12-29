    function getSpriteUrlForState(mobId, state) {
      const set = availableSprites[mobId];
      if (!set) return null;
      if (typeof set === 'string') return set;
      return set[state] || set.idle || null;
    }

    function createUnitElement(u) {
      const mob = mobMap.get(u.mobId);
      const el = document.createElement('div');
      el.className = `unit p${u.team} ${u.mode}${mob?.rarity === 'legendary' ? ' legendary' : ''}${u.isBoss ? ' boss-unit' : ''}`;
      el.innerHTML = `<div class="unit-statuses"></div><div class="unit-hp"><div class="unit-hp-fill"></div></div><div class="unit-visual"></div>`;
      const cache = {
        tempState: null,
        until: 0,
        lastUrl: null,
        lastUnit: u,
        lastLeft: '',
        lastTop: '',
        lastZ: '',
        lastHpPct: -1,
        lastStatusKey: '',
        lastDesiredState: '',
        lastTransform: '',
        lastCls: '',
        lastCanSell: null,
        lastFrenzy: null,
        lastTopRow: null,
        stEl: el.querySelector('.unit-statuses'),
        hpFill: el.querySelector('.unit-hp-fill'),
        visualEl: el.querySelector('.unit-visual'),
        sheetEl: null,
        imgEl: null,
      };
      unitStateCache.set(u.id, cache);
      applyUnitAppearance(el, u, u.mode === 'tower' ? 'tower' : 'idle');
      unitElements.set(u.id, el);
      unitsLayerEl.appendChild(el);
      return el;
    }

    function resolveUnitVisualState(u) {
      const now = performance.now();
      const cache = unitStateCache.get(u.id);
      if (cache && cache.tempState && now < cache.until) {
        return cache.tempState;
      }
      const st = Array.isArray(u.statuses) ? u.statuses : [];
      if (availableSprites[u.mobId]?.sheet25d) {
        if (st.includes('frozen')) return 'frozen';
        if (st.includes('stun')) return 'stun';
        if (st.includes('burn')) return 'burn';
        if (st.includes('poison')) return 'poison';
        if (st.includes('berserk')) return 'berserk';
      }
      if (u.mode === 'tower') return 'tower';
      if (u.moving) return 'walk';
      return 'idle';
    }

    function setUnitTempState(unitId, tempState, durationMs = 260) {
      const cache = unitStateCache.get(unitId);
      const el = unitElements.get(unitId);
      if (!cache || !el) return;
      cache.tempState = tempState;
      cache.until = performance.now() + durationMs;
      if (tempState === 'attack' || tempState === 'attack2') {
        // Restart animation cleanly without destroying DOM or forcing layout reflow
        cache.lastCls = '';
      }
      applyUnitAppearance(el, cache.lastUnit, tempState);
    }

    function spawnDeadGhost(u) {
      const sheetUrl = availableSprites[u.mobId]?.sheet25d || null;
      const deadUrl = getSpriteUrlForState(u.mobId, 'dead');
      if (!sheetUrl && !deadUrl) return;
      const ghost = document.createElement('div');
      ghost.className = 'dead-ghost';
      ghost.style.left = `${((u.col + 0.5) / cols) * 100}%`;
      ghost.style.top = `${((u.row + 0.5) / rows) * 100}%`;
      const manifest = assetManifest?.mobs?.[u.mobId] || {};
      const scale = manifest.scale || 1;
      const offsetY = manifest.offset_y || 0;
      const flip = u.team === 2 && assetManifest.flip_p2 !== false ? -1 : 1;
      if (sheetUrl) {
        const div = document.createElement('div');
        div.className = 'sheet25d-sprite st-dead';
        div.style.cssText = `background-image:url('${sheetUrl}'); transform:translateY(${offsetY}px) scale(${flip * scale}, ${scale});`;
        ghost.appendChild(div);
        unitsLayerEl.appendChild(ghost);
        setTimeout(() => ghost.remove(), 660);
        return;
      }
      const tint = u.team === 2 && manifest.tint_p2 ? `filter:${manifest.tint_p2};` : '';
      const isCartoon = deadUrl.split('?')[0].toLowerCase().endsWith('.png');
      const img = document.createElement('img');
      img.src = deadUrl;
      img.style.cssText = `
        image-rendering: ${isCartoon ? 'auto' : 'pixelated'};
        transform: translateY(${offsetY}px) scale(${flip * scale}, ${scale});
        ${tint}
      `;
      ghost.appendChild(img);
      unitsLayerEl.appendChild(ghost);
      setTimeout(() => ghost.remove(), 660);
    }

    function applyUnitAppearance(el, u, desiredState = 'idle') {
      const mob = mobMap.get(u.mobId);
      const faction = mob?.faction || 'human';
      const fallback = FACTION_FALLBACK[faction] || FACTION_FALLBACK.human;
      const spriteUrl = getSpriteUrlForState(u.mobId, desiredState);
      const sheetUrl = availableSprites[u.mobId]?.sheet25d || null;
      const cache = unitStateCache.get(u.id);
      const visualEl = cache?.visualEl || el.querySelector('.unit-visual');
      if (u.isBarrier || u.mobId === 'raid_iron_barrier') {
        el.classList.remove('sprite-mode', 'sheet25d-mode');
        el.style.background = '';
        el.style.borderColor = '';
        const pct = u.maxHp > 0 ? u.hp / u.maxHp : 1;
        const stage = pct >= 0.65 ? 'full' : pct >= 0.30 ? 'mid' : 'low';
        const src = `/assets/items/barrier_${stage}.webp`;
        let img = visualEl.querySelector('.iron-barrier-img');
        if (!img) {
          visualEl.innerHTML = `<img class="iron-barrier-img" src="${src}" alt="Iron Barrier" />`;
        } else if (img.dataset.stage !== stage) {
          img.dataset.stage = stage;
          img.src = src;
        }
        return;
      }
      const manifest = assetManifest?.mobs?.[u.mobId] || {};

      if (sheetUrl) {
        const flip = u.team === 2 && assetManifest.flip_p2 !== false ? -1 : 1;
        const scale = manifest.scale || 1;
        const offsetY = manifest.offset_y || 0;
        const isBossSheet = Boolean(u.isBoss || (u.mobId && u.mobId.startsWith('boss_')));
        const baseCls = isBossSheet ? 'sheet25d-sprite boss-sheet' : 'sheet25d-sprite';
        const desiredCls = `${baseCls} st-${desiredState}`;
        const desiredTf = `translateY(${offsetY}px) scale(${flip * scale}, ${scale})`;

        let sheetEl = cache?.sheetEl;
        if (!sheetEl || cache?.lastUrl !== sheetUrl) {
          el.classList.add('sprite-mode', 'sheet25d-mode');
          el.style.background = '';
          el.style.borderColor = '';
          visualEl.innerHTML = '';
          sheetEl = document.createElement('div');
          sheetEl.className = desiredCls;
          sheetEl.style.backgroundImage = `url('${sheetUrl}')`;
          sheetEl.style.transform = desiredTf;
          visualEl.appendChild(sheetEl);
          if (cache) {
            cache.lastUrl = sheetUrl;
            cache.sheetEl = sheetEl;
            cache.lastCls = desiredCls;
            cache.lastTransform = desiredTf;
          }
          return;
        }
        if (cache.lastCls !== desiredCls) {
          // Avoid forced synchronous reflow (void offsetWidth) which stalls 20+ mob fights!
          if (desiredState === 'attack' || desiredState === 'attack2') {
            sheetEl.className = baseCls;
            requestAnimationFrame(() => {
              if (sheetEl.isConnected) sheetEl.className = desiredCls;
            });
          } else {
            sheetEl.className = desiredCls;
          }
          cache.lastCls = desiredCls;
        }
        if (cache.lastTransform !== desiredTf) {
          sheetEl.style.transform = desiredTf;
          cache.lastTransform = desiredTf;
        }
        return;
      }

      if (spriteUrl) {
        if (cache && cache.lastUrl === spriteUrl) {
          // Only toggle walk/idle CSS class without recreating <img>
          const existingImg = visualEl.querySelector('img');
          if (existingImg) {
            existingImg.classList.toggle('walk-anim', desiredState === 'walk');
          }
          return;
        }
        if (cache) cache.lastUrl = spriteUrl;

        el.classList.add('sprite-mode');
        el.style.background = '';
        el.style.borderColor = '';
        const scale = manifest.scale || 1;
        const offsetY = manifest.offset_y || 0;
        const flip = u.team === 2 && assetManifest.flip_p2 !== false ? -1 : 1;
        const tint = u.team === 2 && manifest.tint_p2 ? `filter:${manifest.tint_p2};` : '';

        visualEl.innerHTML = '';
        const img = document.createElement('img');
        const isCartoon = spriteUrl.toLowerCase().endsWith('.png');
        img.src = spriteUrl;
        img.alt = u.mobId;
        if (isCartoon) {
          img.className = desiredState === 'walk' ? 'cartoon-sprite walk-anim' : 'cartoon-sprite';
        }
        img.style.cssText = `
          width: 100%;
          height: 100%;
          object-fit: contain;
          image-rendering: ${isCartoon ? 'auto' : 'pixelated'};
          transform: translateY(${offsetY}px) scale(${flip * scale}, ${scale});
          ${tint}
        `;
        img.onerror = () => {
          // Drop broken sprite state from memory so future updates use fallback without 404 loop
          if (typeof availableSprites[u.mobId] === 'string') {
            delete availableSprites[u.mobId];
          } else if (availableSprites[u.mobId]) {
            delete availableSprites[u.mobId][desiredState];
          }
          if (cache) cache.lastUrl = null;
          applyUnitAppearance(el, u, 'idle');
        };
        visualEl.appendChild(img);
      } else {
        if (cache) cache.lastUrl = null;
        el.classList.remove('sprite-mode');
        el.style.background = fallback.bg;
        el.style.borderColor = u.team === 1 ? '#7ee787' : '#ffa198';
        const icon = MOB_ICONS[u.mobId] || fallback.icon;
        const roleTag = u.mode === 'tower' ? 'T' : 'W';
        visualEl.innerHTML = `
          <div class="unit-icon">${icon}</div>
          <div class="unit-role">${roleTag}</div>
        `;
      }
    }

