    function buildGrid() {
      gridEl.innerHTML = '';
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const cell = document.createElement('div');
          cell.className = 'cell';
          if (r % 2 === 1) cell.classList.add('row-alt');
          if (c <= 3) cell.classList.add('zone-p1');
          if (c === 3) cell.classList.add('zone-edge-p1');
          if (c >= 16) cell.classList.add('zone-p2');
          if (c === 16) cell.classList.add('zone-edge-p2');
          cell.dataset.row = r;
          cell.dataset.col = c;
          cell.addEventListener('mouseenter', () => previewUltHighlight(r, c));
          cell.addEventListener('touchstart', () => previewUltHighlight(r, c), { passive: true });
          cell.addEventListener('click', () => onCellClick(r, c));
          gridEl.appendChild(cell);
        }
      }
      gridEl.addEventListener('mouseleave', clearUltHighlight);
      highlightCells();
    }

    function highlightCells() {
      gridEl.querySelectorAll('.cell').forEach((cell) => {
        const c = Number(cell.dataset.col);
        const isTowerValid =
          gameMode === 'raid'
            ? Boolean(myTeam) && c <= 3
            : myTeam === 1 ? c <= 3 : myTeam === 2 ? c >= 16 : false;
        const isValid =
          selectedMode === 'walker' ||
          selectedMode === 'bomb' ||
          selectedMode === 'faction_ult' ||
          selectedMode === 'legendary_ult' ||
          selectedMode === 'raid_item'
            ? Boolean(myTeam)
            : selectedMode === 'sell'
              ? isTowerValid
              : isTowerValid;
        cell.classList.toggle('valid-cell', isValid);
        cell.classList.toggle('sell-zone', selectedMode === 'sell' && isTowerValid);
      });
      updateComboHintCells();
    }

    function updateComboHintCells() {
      const allCells = gridEl.querySelectorAll('.cell');
      allCells.forEach((cell) => {
        cell.classList.remove('combo-hint-cell');
        cell.removeAttribute('data-combo-hint');
      });
      if (!myTeam || !selectedMobId) return;
      if (selectedMode !== 'tower' && selectedMode !== 'walker') return;

      const myTowers = (lastLiveUnits || []).filter(
        (u) => u.team === myTeam && u.mode === 'tower' && u.hp > 0
      );
      if (selectedMode === 'tower' && myTowers.length === 0) return;

      const occupied = new Set(myTowers.map((u) => `${u.row},${Math.round(u.col)}`));
      const hintMap = new Map(); // "r,c" -> combo name

      if (selectedMode === 'tower') {
        const recipes = Array.isArray(comboCatalog?.tower) ? comboCatalog.tower : [];
        for (const rcp of recipes) {
          if (!rcp.units.includes(selectedMobId)) continue;
          const othersNeeded = rcp.units.filter((id, idx) => idx !== rcp.units.indexOf(selectedMobId));
          for (const t of myTowers) {
            if (!othersNeeded.includes(t.mobId)) continue;
            const tr = t.row;
            const tc = Math.round(t.col);
            const candidates = [];
            if (rcp.pattern === 'vertical') {
              candidates.push([tr - 1, tc], [tr + 1, tc]);
            } else if (rcp.pattern === 'horizontal') {
              candidates.push([tr, tc - 1], [tr, tc + 1]);
            } else {
              for (let dr = -2; dr <= 2; dr++) {
                for (let dc = -2; dc <= 2; dc++) {
                  const md = Math.abs(dr) + Math.abs(dc);
                  if (md > 0 && md <= 2) candidates.push([tr + dr, tc + dc]);
                }
              }
            }
            for (const [rr, cc] of candidates) {
              if (rr < 0 || rr >= rows || cc < 0 || cc >= cols) continue;
              const isZone = gameMode === 'raid' || myTeam === 1 ? cc <= 3 : cc >= 16;
              if (!isZone || occupied.has(`${rr},${cc}`)) continue;
              if (!hintMap.has(`${rr},${cc}`)) hintMap.set(`${rr},${cc}`, rcp.name);
            }
          }
        }
      } else if (selectedMode === 'walker') {
        const spawnCol = gameMode === 'raid' || myTeam === 1 ? 0 : cols - 1;
        // 1. Highlight Hybrid (Walker passing matching Tower)
        const hybrids = Array.isArray(comboCatalog?.hybrid) ? comboCatalog.hybrid : [];
        for (const rcp of hybrids) {
          if (rcp.walker !== selectedMobId) continue;
          for (const t of myTowers) {
            if (t.mobId !== rcp.tower) continue;
            hintMap.set(`${t.row},${spawnCol}`, rcp.name);
            hintMap.set(`${t.row},${Math.round(t.col)}`, rcp.name);
          }
        }
        // 2. Highlight Walker-to-Walker combos (match live ally Walkers on the same lane!)
        const myWalkers = (lastLiveUnits || []).filter(
          (u) => u.team === myTeam && u.mode === 'walker' && u.hp > 0
        );
        const wRecipes = Array.isArray(comboCatalog?.walker) ? comboCatalog.walker : [];
        for (const rcp of wRecipes) {
          if (!rcp.units.includes(selectedMobId)) continue;
          const otherId = rcp.units[0] === selectedMobId ? rcp.units[1] : rcp.units[0];
          for (const w of myWalkers) {
            if (w.mobId !== otherId) continue;
            hintMap.set(`${w.row},${spawnCol}`, rcp.name);
            hintMap.set(`${w.row},${Math.round(w.col)}`, rcp.name);
          }
        }
      }

      if (hintMap.size === 0) return;
      allCells.forEach((cell) => {
        const key = `${cell.dataset.row},${cell.dataset.col}`;
        if (hintMap.has(key)) {
          cell.classList.add('combo-hint-cell');
          cell.dataset.comboHint = hintMap.get(key);
        }
      });
    }

    function toggleRaidItemMode(itemKey) {
      if (selectedMode === 'raid_item' && window._activeRaidItem === itemKey) {
        window._activeRaidItem = null;
        setMode(lastSpawnMode);
        return;
      }
      window._activeRaidItem = itemKey;
      selectedMode = 'raid_item';
      document.querySelectorAll('.raid-item-btn').forEach((b) => b.classList.remove('active'));
      const map = { heal: 'riHeal', barrier: 'riBarrier', haste: 'riHaste', frost: 'riFrost' };
      const btn = document.getElementById(map[itemKey]);
      if (btn) btn.classList.add('active');
      const hint = document.getElementById('modeHint');
      const txt = {
        heal: 'Tap sel target untuk Heal Potion 3×3',
        barrier: 'Tap sel target untuk Iron Barrier 1×1 (HP 1000)',
        haste: 'Tap sel target untuk Haste Tonic 3×3 (+25% ASPD/SPD)',
        frost: 'Tap sel target untuk Frost Flask 3×3 (Freeze+Slow)',
      };
      if (hint) hint.textContent = txt[itemKey] || 'Tap sel target';
      highlightCells();
    }

    function onCellClick(row, col) {
      if (!myTeam) return showErr('Kamu sedang mode Spectator.');
      if (selectedMode === 'bomb') {
        socket.emit('use_bomb', { row, col });
        setMode(lastSpawnMode);
        return;
      }
      if (selectedMode === 'faction_ult' && activeUltFaction) {
        socket.emit('use_faction_ult', { faction: activeUltFaction, row, col });
        setMode(lastSpawnMode);
        return;
      }
      if (selectedMode === 'legendary_ult') {
        socket.emit('use_legendary_ult', { row });
        setMode(lastSpawnMode);
        return;
      }
      if (selectedMode === 'raid_item' && window._activeRaidItem) {
        socket.emit('use_raid_item', { item: window._activeRaidItem, row, col });
        window._activeRaidItem = null;
        setMode(lastSpawnMode);
        return;
      }
      if (selectedMode === 'sell') {
        socket.emit('sell_tower', { row, col });
        return;
      }
      if (!selectedMobId) return;
      socket.emit('spawn_unit', {
        mobId: selectedMobId,
        mode: selectedMode,
        row,
        col,
      });
    }

