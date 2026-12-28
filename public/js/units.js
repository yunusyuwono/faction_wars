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
      unitStateCache.set(u.id, { tempState: null, until: 0, lastUrl: null, lastUnit: u });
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
        // Force animation restart from Frame 1 so Frame 3 lines up with shot release
        cache.lastUrl = null;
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
      const visualEl = el.querySelector('.unit-visual');
      const manifest = assetManifest?.mobs?.[u.mobId] || {};
      const cache = unitStateCache.get(u.id);

      if (sheetUrl) {
        const flip = u.team === 2 && assetManifest.flip_p2 !== false ? -1 : 1;
        const scale = manifest.scale || 1;
        const offsetY = manifest.offset_y || 0;
        el.classList.add('sprite-mode', 'sheet25d-mode');
        el.style.background = '';
        el.style.borderColor = '';
        let sheetEl = visualEl.querySelector('.sheet25d-sprite');
        if (!sheetEl || cache?.lastUrl !== sheetUrl) {
          visualEl.innerHTML = '';
          sheetEl = document.createElement('div');
          sheetEl.className = 'sheet25d-sprite';
          sheetEl.style.backgroundImage = `url('${sheetUrl}')`;
          visualEl.appendChild(sheetEl);
          if (cache) cache.lastUrl = sheetUrl;
        }
        const isBossSheet = Boolean(u.isBoss || (u.mobId && u.mobId.startsWith('boss_')));
        const baseCls = isBossSheet ? 'sheet25d-sprite boss-sheet' : 'sheet25d-sprite';
        const desiredCls = `${baseCls} st-${desiredState}`;
        if (sheetEl.className !== desiredCls) {
          if (desiredState === 'attack' || desiredState === 'attack2') {
            sheetEl.className = baseCls;
            void sheetEl.offsetWidth;
          }
          sheetEl.className = desiredCls;
        }
        sheetEl.style.transform = `translateY(${offsetY}px) scale(${flip * scale}, ${scale})`;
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

