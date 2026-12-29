    socket.on('welcome', (data) => {
      rows = data.rows;
      cols = data.cols;
      if (data.starterOptions) starterOptions = data.starterOptions;
      if (data.baseHpOptions) baseHpOptions = data.baseHpOptions;
      if (data.aiLevels) aiLevels = data.aiLevels;
      mobs = data.mobs || [];
      mobMap = new Map(mobs.map((m) => [m.id, m]));
      modeModifiers = data.modeModifiers || {};
      assetManifest = data.assetManifest || { mobs: {} };
      availableSprites = data.availableSprites || {};
      availableVfx = data.availableVfx || { units: {}, comboLinks: {} };
      if (Array.isArray(data.raidBosses)) raidBossList = data.raidBosses;
      if (Array.isArray(data.factionsMaster) && typeof applyDynamicFactions === 'function') {
        applyDynamicFactions(data.factionsMaster);
      }
      selectedMobId = mobs[0]?.id || null;
      buildGrid();
      buildDeck();
      renderSettingButtons();
      renderAiButtons();
      // If opened via ?room=CODE or QR scan, bypass Starting Page & preview room right away!
      if (initialUrlRoom) {
        showLobbyMain();
        lobbyPeekRoom(initialUrlRoom);
      } else {
        showTitleScreen();
      }
    });

    socket.on('init', (data) => {
      if (data.roomCode) updateRoomUi(data.roomCode);
      myTeam = data.team;
      rows = data.rows;
      cols = data.cols;
      baseMaxHp = data.baseMaxHp;
      if (data.starterOptions) starterOptions = data.starterOptions;
      if (data.baseHpOptions) baseHpOptions = data.baseHpOptions;
      if (data.aiLevels) aiLevels = data.aiLevels;
      if (data.matchSettings) {
        draftSettings = { ...draftSettings, ...data.matchSettings };
        deckMode = data.matchSettings.deckMode || 'faction';
        gameMode = data.matchSettings.gameMode || 'pvp';
      }
      if (data.factions) teamFactions = { ...data.factions };
      if (data.playerNames) roomPlayerNames = { ...data.playerNames };
      if (data.arena) applyArenaTheme(data.arena, false);
      mobs = data.mobs || [];
      mobMap = new Map(mobs.map((m) => [m.id, m]));
      modeModifiers = data.modeModifiers || {};
      assetManifest = data.assetManifest || { mobs: {} };
      availableSprites = data.availableSprites || {};
      availableVfx = data.availableVfx || { units: {}, comboLinks: {} };
      if (Array.isArray(data.raidBosses)) raidBossList = data.raidBosses;
      if (Array.isArray(data.factionsMaster) && typeof applyDynamicFactions === 'function') {
        applyDynamicFactions(data.factionsMaster);
      }
      if (data.comboCatalog) comboCatalog = data.comboCatalog;
      selectedMobId = mobs[0]?.id || null;

      unitElements.clear();
      unitStateCache.clear();
      unitsLayerEl.innerHTML = '';

      buildGrid();
      buildDeck();
      renderFactionBar();
      renderSettingButtons();
      renderAiButtons();
      updateSpectatorBar();
      showLobbyWait();
    });

    socket.on('lobby_created', () => {
      showLobbyWait();
    });

    socket.on('room_preview', (data) => {
      if (typeof renderRoomPreview === 'function') renderRoomPreview(data);
    });

    socket.on('raid_item_fx', (ev) => {
      if (!ev) return;
      if (typeof showBanner === 'function') showBanner(ev.label || 'Item digunakan!', 'gold', 2200);
      const stripMap = {
        heal: '/assets/items/fx_heal_strip.webp?v=2',
        barrier: '/assets/items/fx_barrier_strip.webp',
        haste: '/assets/items/fx_haste_strip.webp?v=2',
        frost: '/assets/items/fx_frost_strip.webp',
      };
      const stripUrl = stripMap[ev.item];
      if (stripUrl && typeof spawnStrip4 === 'function') {
        if (ev.item === 'heal' || ev.item === 'haste') {
          // Smooth 5-strip cross pattern covering the 3x3 area (~45% lighter on mobile GPUs than 9 simultaneous strips!)
          const offsets = [[0,0], [-1,0], [1,0], [0,-1], [0,1]];
          offsets.forEach(([dr, dc], idx) => {
            const rr = ev.row + dr;
            const cc = ev.col + dc;
            if (rr < 0 || rr >= rows || cc < 0 || cc >= cols) return;
            const isCenter = dr === 0 && dc === 0;
            spawnStrip4(rr, cc, stripUrl, isCenter ? 'boss-vfx' : 'vfx-cell-3x3', false, idx * 40, 620);
          });
        } else {
          const size = ev.item === 'barrier' ? 92 : 168;
          spawnStrip4(ev.row, ev.col, stripUrl, 'boss-vfx', false, 0, size === 92 ? 420 : 620);
        }
      } else if (typeof spawnRichBurst === 'function') {
        spawnRichBurst(ev.row, ev.col, ev.item === 'heal' ? 'heal' : ev.item === 'frost' ? 'electric' : 'gold');
      }
    });

    socket.on('return_to_lobby', (data) => {
      if (data?.factions) teamFactions = { ...data.factions };
      if (data?.matchSettings) {
        draftSettings = { ...draftSettings, ...data.matchSettings };
        deckMode = data.matchSettings.deckMode || deckMode;
        gameMode = data.matchSettings.gameMode || gameMode;
      }
      const goOv = document.getElementById('gameOverOverlay');
      if (goOv) goOv.classList.remove('show');
      const fsOv = document.getElementById('factionSelectOverlay');
      if (fsOv) fsOv.classList.remove('show');
      lobbyHasAutoEnteredWait = true;
      showLobbyWait();
      renderFactionBar();
      updateDeck();
    });

    socket.on('factions_updated', (data) => {
      if (data?.factions) {
        teamFactions = { ...data.factions };
        renderFactionBar();
        updateDeck();
        if (typeof renderLobbyWaitUi === 'function' && lobbyModeView === 'wait') {
          renderLobbyWaitUi();
        }
      }
    });

    socket.on('settings_updated', (s) => {
      draftSettings = { ...draftSettings, ...s };
      if (s.deckMode) deckMode = s.deckMode;
      if (s.gameMode) gameMode = s.gameMode;
      if (s.factions) teamFactions = { ...s.factions };
      baseMaxHp = s.baseMaxHp || baseMaxHp;
      renderFactionBar();
      renderSettingButtons();
      renderAiButtons();
      updateDeck();
      if (lobbyModeView === 'wait' && typeof renderLobbyWaitUi === 'function') renderLobbyWaitUi();
      const fsOv = document.getElementById('factionSelectOverlay');
      if (fsOv && fsOv.classList.contains('show') && typeof renderPreMatchFactionCards === 'function') {
        renderPreMatchFactionCards();
      }
    });

    socket.on('hazard_fx', (ev) => {
      for (const h of ev.hits || []) {
        triggerUnitAnim(h.id, 'hit-flash');
        showFloatingText(h.row, h.col, `${ev.icon}-${h.dmg}`, ev.cls === 'bomb' ? 'legendary' : ev.cls);
      }
    });

    socket.on('arena_updated', (data) => {
      if (data?.arena) {
        applyArenaTheme(data.arena, false);
        if (lobbyModeView === 'wait' && typeof renderLobbyWaitUi === 'function') renderLobbyWaitUi();
        const found = ARENA_THEMES.find((t) => t.id === data.arena);
        if (found) showErr(`Arena: ${found.label}`);
      }
    });

    socket.on('chest_spawned', (chest) => {
      playTone(660, 880, 0.12, 'triangle', 0.055, 0);
      playTone(990, 1320, 0.16, 'triangle', 0.055, 0.09);
      showErr(`🎁 Bonus Chest (+${chest.reward}) muncul!`);
    });

    socket.on('chest_collected', (ev) => {
      playSellSfx();
      showFloatingText(ev.row, ev.col, `🎁 +${ev.reward}`, 'refund');
      showErr(`P${ev.team} dapat Bonus Chest +${ev.reward} koin!`);
    });

    socket.on('overdrive_started', () => {
      playTone(440, 880, 0.25, 'sawtooth', 0.06, 0);
      playTone(660, 1100, 0.3, 'sawtooth', 0.06, 0.18);
      showBanner('🔥 OVERDRIVE! CHEST TIAP 5 DETIK!', 'overdrive', 2600);
      shakeBoard();
    });

    socket.on('legendary_spawned', (ev) => {
      showBanner(`★ P${ev.team} MEMANGGIL ${ev.name.toUpperCase()}!`, 'legendary', 2300);
      shakeBoard();
    });

    socket.on('base_critical', (ev) => {
      playTone(720, 420, 0.18, 'square', 0.06, 0);
      playTone(720, 420, 0.18, 'square', 0.06, 0.22);
      showBanner(`⚠️ MARKAS P${ev.team} KRITIS! (HP ${ev.hp})`, 'alert', 2800);
      shakeBoard();
    });

    socket.on('combo_kill', (ev) => {
      if (ev.team === myTeam) {
        playTone(520 + ev.count * 45, 780 + ev.count * 50, 0.12, 'triangle', 0.055);
      }
      showBanner(`🔥 P${ev.team} COMBO ×${ev.count}! (+${ev.bonus}💰)`, 'combo', 1400);
      showFloatingText(ev.row, ev.col, `×${ev.count} +${ev.bonus}`, 'legendary');
    });

    socket.on('reaction_fx', (ev) => {
      playReactionSfx();
      triggerUnitAnim(ev.targetId, 'hit-flash');
      spawnBurst(ev.row, ev.col, ev.icon, 0);
      showFloatingText(ev.row, ev.col, `${ev.icon}${ev.name} -${ev.bonus}`, ev.cls || 'crit');
    });

    socket.on('countdown', (ev) => {
      const c = Number(ev?.count ?? 0);
      playCountdownSfx(c);
      if (c > 0) {
        showBanner(`⏳ ${c}`, 'overdrive', 900);
      } else {
        showBanner('⚔️ FIGHT!', 'legendary', 1100);
      }
    });

    socket.on('raid_boss_spawned', (ev) => {
      if (typeof playBossSpawnSfx === 'function') playBossSpawnSfx();
      shakeBoard(true);
      showBanner(`🐉 WAVE ${ev.wave}/${ev.totalWaves}: ${ev.name}!`, 'alert', 2800);
    });

    socket.on('admin_broadcast', (ev) => {
      if (ev?.message) showBanner(`📣 ${ev.message}`, 'legendary', 4200);
    });

    socket.on('game_config_updated', (cfg) => {
      if (typeof window.applyRuntimeGameConfig === 'function') window.applyRuntimeGameConfig(cfg);
    });

    socket.on('factions_master_updated', (data) => {
      if (Array.isArray(data?.factions) && typeof applyDynamicFactions === 'function') {
        applyDynamicFactions(data.factions);
        updateDeck();
      }
    });

    socket.on('mobs_master_updated', (data) => {
      if (!Array.isArray(data?.mobs)) return;
      mobs = data.mobs;
      mobMap = new Map(mobs.map((m) => [m.id, m]));
      buildDeck();
      if (typeof renderPreMatchFactionCards === 'function') renderPreMatchFactionCards();
      if (typeof updateComboHintCells === 'function') updateComboHintCells();
    });

    socket.on('bosses_master_updated', (data) => {
      if (!Array.isArray(data?.bosses)) return;
      raidBossList = data.bosses;
      if (lobbyModeView === 'wait' && typeof renderLobbyWaitUi === 'function') renderLobbyWaitUi();
    });

    socket.on('sprites_updated', (data) => {
      if (data?.availableSprites) availableSprites = data.availableSprites;
      if (data?.availableVfx) availableVfx = data.availableVfx;
      buildDeck();
      if (typeof renderPreMatchFactionCards === 'function') renderPreMatchFactionCards();
    });

    socket.on('afk_warning', (ev) => {
      if (ev.team === myTeam) {
        const bar = document.getElementById('afkCheckinBar');
        const txt = document.getElementById('afkCheckinText');
        if (ev.mode === 'checkin') {
          playTone(520, 620, 0.12, 'triangle', 0.05, 0);
          if (txt) txt.textContent = `💰 Lagi nabung koin? Konfirmasi (${ev.secondsLeft}s)`;
          if (bar) bar.style.display = 'flex';
        } else {
          playTone(720, 420, 0.16, 'square', 0.06, 0);
          if (txt) txt.textContent = `⚠️ AFK! Lakukan aksi / konfirmasi (${ev.secondsLeft}s)`;
          if (bar) bar.style.display = 'flex';
          showBanner(`⚠️ Kamu terdeteksi AFK! Konfirmasi dalam ${ev.secondsLeft}s atau kalah otomatis.`, 'alert', 3600);
        }
      }
    });

    socket.on('afk_cleared', (ev) => {
      if (ev.team === myTeam && typeof hideAfkCheckinBar === 'function') {
        hideAfkCheckinBar();
      }
    });

    socket.on('afk_forfeit', (ev) => {
      if (typeof hideAfkCheckinBar === 'function') hideAfkCheckinBar();
      showBanner(`⏰ ${roomPlayerNames[ev.team] || `P${ev.team}`} kalah karena AFK!`, 'alert', 2800);
    });

    socket.on('player_forfeited', (ev) => {
      showBanner(`🚪 ${ev.name} menyerah!`, 'alert', 2600);
    });

    socket.on('raid_boss_defeated', (ev) => {
      playSellSfx();
      shakeBoard(false);
      showBanner(`🏆 ${ev.name} KALAH! (${ev.defeated}/${ev.total})`, 'legendary', 2400);
    });

    socket.on('ult_fx', (ev) => {
      shakeBoard(true);
      if (ev.type === 'bomb') {
        if (typeof playBombSfx === 'function') playBombSfx();
        flashArena('rgba(255, 110, 30, 0.48)');
        spawnRowFx(ev.row, 'bomb');
        spawnLaneBeam(ev.row, 'fire', ev.team === 2);
        // Sequential rich shockwave explosions across the row!
        for (let i = 0; i < 8; i++) {
          const c = ev.team === 1 ? i * 2.5 + 1 : 18.5 - i * 2.5;
          setTimeout(() => spawnRichBurst(ev.row, c, 'fire'), i * 42);
        }
        (ev.hitUnits || []).forEach((h) => {
          triggerUnitAnim(h.id, 'hit-flash');
          setUnitTempState(h.id, 'hurt', 320);
          spawnShockwave(h.row, h.col, 'fire', 40);
          const lbl = h.barrier ? `🛡️-${h.dmg} (${h.barrier}%)` : `-${h.dmg}`;
          showFloatingText(h.row, h.col, lbl, h.barrier ? 'barrier' : 'crit');
        });
      } else if (ev.type === 'legendary') {
        if (typeof playUltSfx === 'function') playUltSfx();
        flashArena('rgba(242, 204, 96, 0.5)');
        (ev.casterIds || []).forEach((id) => setUnitTempState(id, 'attack', 450));
        (ev.rows || []).forEach((r) => {
          spawnRowFx(r, 'legendary');
          spawnLaneBeam(r, 'gold', ev.team === 2);
          for (let i = 0; i < 5; i++) {
            const c = ev.team === 1 ? i * 4 + 2 : 17.5 - i * 4;
            spawnSunPillar(r, c, 'gold', i * 48);
            setTimeout(() => spawnRichBurst(r, c, 'gold'), i * 55);
          }
        });
        (ev.hitUnits || []).forEach((h) => {
          triggerUnitAnim(h.id, 'hit-flash');
          setUnitTempState(h.id, 'hurt', 340);
          spawnSunPillar(h.row, h.col, 'gold', 0);
          const lbl = h.barrier ? `🛡️⚡-${h.dmg} (${h.barrier}%)` : `⚡-${h.dmg}`;
          showFloatingText(h.row, h.col, lbl, h.barrier ? 'barrier' : 'crit');
        });
      } else if (ev.type === 'faction') {
        if (ev.faction === 'plant') {
          playTone(440, 880, 0.28, 'triangle', 0.075);
          flashArena('rgba(86, 211, 100, 0.36)');
          spawnRowFx(null, 'heal');
          (ev.healedUnits || []).forEach((h) => {
            spawnRichBurst(h.row, h.col, 'heal');
            spawnSunPillar(h.row, h.col, 'heal', 0);
            showFloatingText(h.row, h.col, `+${h.heal}`, 'heal');
          });
        } else if (ev.faction === 'zombie') {
          playTone(180, 90, 0.38, 'sawtooth', 0.08);
          flashArena('rgba(137, 87, 229, 0.34)');
          (ev.rows && ev.rows.length ? ev.rows : [2]).forEach((r) => {
            spawnRowFx(r, 'plague');
            spawnLaneBeam(r, 'plague', ev.team === 2);
            for (let i = 0; i < 6; i++) {
              spawnPlagueCloud(r, i * 3 + 2, i * 48);
            }
          });
          (ev.hitUnits || []).forEach((h) => {
            spawnRichBurst(h.row, h.col, 'plague');
            triggerUnitAnim(h.id, 'hit-flash');
            setUnitTempState(h.id, 'hurt', 300);
            showFloatingText(h.row, h.col, `-${h.dmg}`, 'plague');
          });
        } else if (ev.faction === 'robot') {
          playTone(880, 140, 0.25, 'square', 0.065);
          flashArena('rgba(72, 224, 255, 0.44)');
          spawnRowFx(null, 'emp');
          (ev.hitUnits || []).forEach((h) => {
            spawnSvgLightning(h.row, h.col, 0);
            spawnRichBurst(h.row, h.col, 'electric');
            triggerUnitAnim(h.id, 'hit-flash');
            setUnitTempState(h.id, 'hurt', 300);
            showFloatingText(h.row, h.col, `-${h.dmg}`, 'emp');
          });
        } else if (ev.faction === 'worm') {
          playTone(140, 62, 0.42, 'sawtooth', 0.09);
          flashArena('rgba(249, 115, 22, 0.44)');
          (ev.rows && ev.rows.length ? ev.rows : [2]).forEach((r) => spawnLaneBeam(r, 'fire', ev.team === 2));
          (ev.hitUnits || []).forEach((h) => {
            spawnRichBurst(h.row, h.col, 'fire');
            triggerUnitAnim(h.id, 'hit-flash');
            setUnitTempState(h.id, 'hurt', 320);
            showFloatingText(h.row, h.col, `🔥-${h.dmg}`, 'crit');
          });
        } else {
          // Human Frenzy Rally
          playTone(392, 587, 0.22, 'triangle', 0.08, 0);
          playTone(587, 784, 0.28, 'triangle', 0.08, 0.12);
          flashArena('rgba(255, 196, 68, 0.4)');
          spawnRowFx(null, 'legendary');
          for (let r = 0; r < rows; r++) {
            spawnLaneBeam(r, 'gold', ev.team === 2);
            spawnSunPillar(r, ev.team === 1 ? 2 : 17, 'gold', r * 40);
            setTimeout(() => spawnRichBurst(r, ev.team === 1 ? 2 : 17, 'gold'), r * 45);
          }
        }
      }
      showBanner(`P${ev.team}: ${ev.label}`, ev.type === 'legendary' ? 'legendary' : 'overdrive', 1900);
    });

    socket.on('tower_combo_event', (ev) => {
      if (ev.type === 'activated') {
        if (typeof playComboActivateSfx === 'function') playComboActivateSfx();
        const first = ev.cells?.[0];
        if (first) showFloatingText(first.row, first.col, `🔗 ${ev.name}!`, 'legendary');
        showBanner(`🔗 P${ev.team} COMBO: ${ev.name}!`, 'legendary', 1600);
      } else if (ev.type === 'hybrid') {
        if (typeof playComboActivateSfx === 'function') playComboActivateSfx();
        const first = ev.cells?.[0];
        if (first) {
          spawnStrip4(first.row, first.col, '/assets/projectiles/combo/ring_strip.webp', '', false, 0, 420);
          showFloatingText(first.row, first.col, `⚡ ${ev.name}!`, 'emp');
        }
      } else if (ev.type === 'denied') {
        if (typeof playComboDeniedSfx === 'function') playComboDeniedSfx();
        const first = ev.cells?.[0];
        if (first) {
          spawnStrip4(first.row, first.col, '/assets/projectiles/combo/shatter_strip.webp', '', false, 0, 420);
          showFloatingText(first.row, first.col, 'COMBO DENIED!', 'crit');
        }
        showBanner(`💥 COMBO DENIED: ${ev.name}!`, 'alert', 1600);
      }
    });

    socket.on('tower_sold', (ev) => {
      if (ev.team === myTeam) {
        playSellSfx();
      }
      showFloatingText(ev.row, ev.col, `+${ev.refund}`, 'refund');
    });

    socket.on('team_assigned', (data) => {
      myTeam = data.team;
      updateSpectatorBar();
      highlightCells();
      updateDeck();
    });

    socket.on('error_msg', (msg) => {
      showErr(msg);
      if (typeof setLobbyErr === 'function') setLobbyErr(msg);
    });

    socket.on('state_update', (state) => {
      lastPoints = state.points;
      lastLiveUnits = Array.isArray(state.units) ? state.units : [];
      const towerHintSig = lastLiveUnits
        .filter((u) => u.team === myTeam)
        .map((u) => `${u.mode}:${u.mobId}:${u.row}_${Math.round(u.col)}`)
        .sort()
        .join(',');
      if (towerHintSig !== lastUnitsSigForHints) {
        lastUnitsSigForHints = towerHintSig;
        if (typeof updateComboHintCells === 'function') updateComboHintCells();
      }
      if (state.baseMaxHp) baseMaxHp = state.baseMaxHp;
      if (state.deckMode) deckMode = state.deckMode;
      if (state.gameMode) gameMode = state.gameMode;
      if (state.factions) teamFactions = { ...state.factions };

      // Co-op Boss Raid HP bar
      const bossBar = document.getElementById('raidBossBar');
      if (bossBar) {
        if (state.gameMode === 'raid' && state.raidInfo) {
          bossBar.style.display = 'flex';
          document.getElementById('raidWaveBadge').textContent = `WAVE ${Math.max(1, state.raidInfo.wave)}/${state.raidInfo.totalWaves}`;
          const boss = state.raidInfo.boss;
          if (boss) {
            document.getElementById('raidBossName').textContent = `🐉 ${boss.name}`;
            document.getElementById('raidBossFill').style.width = `${Math.max(0, (boss.hp / boss.maxHp) * 100)}%`;
            document.getElementById('raidBossHpText').textContent = `${boss.hp}/${boss.maxHp}`;
          } else {
            document.getElementById('raidBossName').textContent = `${state.raidInfo.selectedBossName || 'Raid Boss'} — Wave ${Math.max(1, state.raidInfo.wave)}/10`;
            document.getElementById('raidBossFill').style.width = `${Math.max(0, ((state.raidInfo.wave || 0) / state.raidInfo.totalWaves) * 100)}%`;
            document.getElementById('raidBossHpText').textContent = `Boss di Wave 10`;
          }
        } else {
          bossBar.style.display = 'none';
        }
      }
      if (state.ultStatus) {
        aliveLegendaries[1] = state.ultStatus[1]?.legCount || 0;
        aliveLegendaries[2] = state.ultStatus[2]?.legCount || 0;
      }

      if (state.spawns && state.spawns.length > 0) {
        const hasLeg = state.spawns.some((s) => s.isLegendary);
        playSpawnSfx(hasLeg);
      }

      document.getElementById('hp1').style.width =
        `${Math.max(0, (state.baseHp[1] / baseMaxHp) * 100)}%`;
      document.getElementById('hp2').style.width =
        `${Math.max(0, (state.baseHp[2] / baseMaxHp) * 100)}%`;
      document.getElementById('hp1Text').textContent = state.baseHp[1];
      document.getElementById('hp2Text').textContent = state.baseHp[2];
      document.getElementById('pts1').textContent = state.points[1];
      document.getElementById('pts2').textContent = state.points[2];

      const roleText = myTeam ? `P${myTeam}` : 'Spectator';
      if (state.status === 'waiting') {
        statusBadgeEl.textContent = `${roleText} • Menunggu 2 pemain`;
      } else if (state.status === 'playing') {
        statusBadgeEl.textContent = `${roleText} • Berlangsung`;
      } else {
        statusBadgeEl.textContent = `${roleText} • Selesai`;
      }

      // Match Timer & Overdrive indicator
      timerPillEl.textContent = state.overdrive
        ? `🔥 ${formatTime(state.elapsed)}`
        : formatTime(state.elapsed);
      timerPillEl.classList.toggle('overdrive', Boolean(state.overdrive));

      // Shield visuals on board edges
      boardWrapEl.classList.toggle('shield-p1', Boolean(state.ultStatus?.[1]?.shield > 0));
      boardWrapEl.classList.toggle('shield-p2', Boolean(state.ultStatus?.[2]?.shield > 0));

      // Update Ultimate Buttons for my team (multi-faction options!)
      const u = myTeam ? state.ultStatus?.[myTeam] : null;
      if (u) {
        btnUltBombEl.classList.toggle('ready-bomb', u.bombCd <= 0);
        btnUltBombEl.innerHTML = u.bombCd > 0 ? `${plIcon('bomb')}<span>${Math.ceil(u.bombCd)}s</span>` : `${plIcon('bomb')}<span>BOM</span>`;

        const fList = Array.isArray(u.readyFactions) ? u.readyFactions : (u.readyFaction ? [u.readyFaction] : []);
        const fWrap = document.getElementById('factionUltsWrap');
        const fIcons = { plant: '🌿', zombie: '🧟', human: '🛡️', robot: '🤖', worm: '🌋' };
        const key = `${fList.join(',')}|${u.factionCd > 0 ? Math.ceil(u.factionCd) : 0}`;
        if (key !== lastReadyFactionsKey) {
          lastReadyFactionsKey = key;
          fWrap.innerHTML = '';
          if (fList.length === 0) {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'ult-btn';
            b.textContent = u.factionCd > 0 ? `✦ ${Math.ceil(u.factionCd)}s` : '✦ 3x';
            b.onclick = () => socket.emit('use_faction_ult');
            fWrap.appendChild(b);
          } else {
            for (const f of fList) {
              const b = document.createElement('button');
              b.type = 'button';
              const ready = u.factionCd <= 0;
              b.className = 'ult-btn' + (ready ? ' ready-faction' : '');
              const emb = typeof factionEmblemHtml === 'function'
                ? factionEmblemHtml(f, 'sm')
                : `<span class="faction-emblem-sprite fac-${f} fs-emblem-sm"></span>`;
              b.innerHTML = ready ? `${emb}<span>ULT!</span>` : `${emb}<span>${Math.ceil(u.factionCd)}s</span>`;
              b.title = `Ultimate ${f.toUpperCase()} (3+ unit) — pilih area/baris!`;
              b.onclick = () => toggleFactionUltMode(f);
              fWrap.appendChild(b);
            }
          }
        }

        const lReady = u.legCount > 0 && u.legendaryCd <= 0;
        btnUltLegEl.classList.toggle('ready-legend', lReady);
        btnUltLegEl.textContent =
          u.legendaryCd > 0 ? `⚡ ${Math.ceil(u.legendaryCd)}s` : lReady ? '⚡ ULT!' : '⚡ LEG';
      }

      // Co-op Raid Boss Tactical Items Bar (only visible in Raid mode, per-player escalating CD)
      const riBar = document.getElementById('raidItemsBar');
      if (riBar) {
        const showRi = state.gameMode === 'raid' && Boolean(myTeam);
        riBar.style.display = showRi ? 'inline-flex' : 'none';
        if (showRi && state.raidItemStatus?.[myTeam]) {
          const ic = state.raidItemStatus[myTeam];
          const defs = [
            ['riHeal', '/assets/items/icon_heal.webp', ic.heal, 'heal'],
            ['riBarrier', '/assets/items/icon_barrier.webp', ic.barrier, 'barrier'],
            ['riHaste', '/assets/items/icon_haste.webp', ic.haste, 'haste'],
            ['riFrost', '/assets/items/icon_frost.webp', ic.frost, 'frost'],
          ];
          for (const [id, iconSrc, cdVal, key] of defs) {
            const btn = document.getElementById(id);
            if (!btn) continue;
            btn.disabled = cdVal > 0;
            const want = cdVal > 0 ? `${Math.ceil(cdVal)}s` : '';
            if (btn.dataset.cdTxt !== want) {
              btn.dataset.cdTxt = want;
              btn.innerHTML = want ? want : `<img src="${iconSrc}" alt="${key}" />`;
            }
            btn.classList.toggle('active', selectedMode === 'raid_item' && window._activeRaidItem === key);
          }
        }
      }

      if (myTeam) {
        lastCooldowns = state.cooldowns[myTeam] || {};
      }
      // Throttle deck DOM updates to ~5 Hz (every 4th tick) instead of 20 Hz to prevent lag!
      if (!window._lastDeckTick || state.tick - window._lastDeckTick >= 4 || state.tick < window._lastDeckTick) {
        window._lastDeckTick = state.tick;
        updateDeck();
      }

      // Diff units smoothly using cached DOM refs & dirty checks (huge speedup at 20-50+ mobs!)
      const aliveIds = new Set();
      const statusIcons = { stun: '💫', poison: '☠️', slow: '🐌', frozen: '❄️', burn: '🔥', berserk: '😡', haste: '⚡' };
      for (const u of state.units) {
        aliveIds.add(u.id);
        let el = unitElements.get(u.id);
        if (!el) {
          el = createUnitElement(u);
        }
        const cache = unitStateCache.get(u.id);
        const leftVal = `${((u.col + 0.5) / cols) * 100}%`;
        const topVal = `${((u.row + 0.5) / rows) * 100}%`;
        if (!cache || cache.lastLeft !== leftVal) {
          el.style.left = leftVal;
          if (cache) cache.lastLeft = leftVal;
        }
        if (!cache || cache.lastTop !== topVal) {
          el.style.top = topVal;
          if (cache) cache.lastTop = topVal;
        }
        const isTopRow = u.row === 0;
        if (!cache || cache.lastTopRow !== isTopRow) {
          el.classList.toggle('top-row', isTopRow);
          if (cache) cache.lastTopRow = isTopRow;
        }
        // 2.5D painter's algorithm depth sort
        const zVal = String(10 + Math.round(u.row * 4) + (u.isBoss ? 8 : u.isLegendary ? 2 : 0));
        if (!cache || cache.lastZ !== zVal) {
          el.style.zIndex = zVal;
          if (cache) cache.lastZ = zVal;
        }
        const inSpawnZone = u.team === 1 ? Math.round(u.col) <= 3 : Math.round(u.col) >= 16;
        const canSellThis = selectedMode === 'sell' && u.team === myTeam && (u.mode === 'tower' || (u.mode === 'walker' && inSpawnZone));
        if (!cache || cache.lastCanSell !== canSellThis) {
          el.classList.toggle('sellable-unit', canSellThis);
          if (cache) cache.lastCanSell = canSellThis;
        }
        const isFrenzy = Boolean(state.ultStatus?.[u.team]?.frenzy > 0);
        if (!cache || cache.lastFrenzy !== isFrenzy) {
          el.classList.toggle('frenzy-active', isFrenzy);
          if (cache) cache.lastFrenzy = isFrenzy;
        }
        const stList = Array.isArray(u.statuses) ? u.statuses : [];
        const stKey = stList.join(',');
        if (!cache || cache.lastStatusKey !== stKey) {
          for (const sk of ['stun', 'poison', 'slow', 'frozen', 'burn', 'berserk', 'haste']) {
            el.classList.toggle(`st-${sk}`, stList.includes(sk));
          }
          const stEl = cache?.stEl || el.querySelector('.unit-statuses');
          if (stEl) {
            const text = stList.map((k) => statusIcons[k] || '').join('');
            if (stEl.textContent !== text) stEl.textContent = text;
          }
          if (cache) cache.lastStatusKey = stKey;
        }
        if (cache) cache.lastUnit = u;
        const desiredState = resolveUnitVisualState(u);
        if (!cache || cache.lastDesiredState !== desiredState) {
          applyUnitAppearance(el, u, desiredState);
          if (cache) cache.lastDesiredState = desiredState;
        }
        const hpPct = Math.round(Math.max(0, (u.hp / u.maxHp) * 100));
        if (!cache || cache.lastHpPct !== hpPct) {
          const fill = cache?.hpFill || el.querySelector('.unit-hp-fill');
          if (fill) fill.style.width = `${hpPct}%`;
          if (cache) cache.lastHpPct = hpPct;
        }
      }

      for (const [id, el] of unitElements.entries()) {
        if (!aliveIds.has(id)) {
          const cache = unitStateCache.get(id);
          if (cache?.lastUnit) {
            spawnDeadGhost(cache.lastUnit);
          }
          el.remove();
          unitElements.delete(id);
          unitStateCache.delete(id);
        }
      }

      renderShots(state.shots);

      // Render tileable faction link beams (Batch 2) for active Tower & Walker Combinations
      const links = Array.isArray(state.towerLinks) ? state.towerLinks : [];
      const linkSig = links.map((l) => `${l.team}:${l.id}:${l.cells.map((c) => `${c.row}_${c.col}`).join('.')}`).join('|');
      if (window._lastTowerLinkSig !== linkSig && typeof laneAuraLayerEl !== 'undefined' && laneAuraLayerEl) {
        window._lastTowerLinkSig = linkSig;
        laneAuraLayerEl.querySelectorAll('#towerLinksWrap').forEach((n) => n.remove());
        if (links.length > 0) {
          const wrap = document.createElement('div');
          wrap.id = 'towerLinksWrap';
          wrap.style.cssText = 'position:absolute; inset:0; pointer-events:none;';
          const wPx = laneAuraLayerEl.clientWidth || 800;
          const hPx = laneAuraLayerEl.clientHeight || 200;
          for (const l of links) {
            const fac = (l.id || '').split('_')[0];
            const linkFile = availableVfx?.comboLinks?.[fac] || (
              ['human', 'plant', 'robot', 'zombie', 'worm'].includes(fac)
                ? `/assets/projectiles/combo/link_${fac}.webp`
                : '/assets/projectiles/combo/link_human.webp'
            );
            for (let i = 0; i < l.cells.length - 1; i++) {
              const a = l.cells[i];
              const b = l.cells[i + 1];
              const x1 = ((a.col + 0.5) / cols) * wPx;
              const y1 = ((a.row + 0.5) / rows) * hPx;
              const x2 = ((b.col + 0.5) / cols) * wPx;
              const y2 = ((b.row + 0.5) / rows) * hPx;
              const dist = Math.max(8, Math.hypot(x2 - x1, y2 - y1));
              const deg = (Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI;
              const beam = document.createElement('div');
              beam.className = 'faction-link-beam';
              beam.style.left = `${x1}px`;
              beam.style.top = `${y1 - 7}px`;
              beam.style.width = `${dist}px`;
              beam.style.transform = `rotate(${deg}deg)`;
              beam.style.backgroundImage = `url('${linkFile}')`;
              wrap.appendChild(beam);
            }
          }
          laneAuraLayerEl.appendChild(wrap);
        }
      }

      // Render Bonus Chests (up to 4 in war zone)
      const chests = Array.isArray(state.chests) ? state.chests : [];
      const sig = chests.map((c) => c.id).join(',');
      if (sig !== lastChestSig) {
        lastChestSig = sig;
        chestLayerEl.innerHTML = '';
        for (const ch of chests) {
          const cel = document.createElement('div');
          cel.className = 'bonus-chest';
          cel.style.left = `${((ch.col + 0.5) / cols) * 100}%`;
          cel.style.top = `${((ch.row + 0.5) / rows) * 100}%`;
          cel.innerHTML = `<div class="chest-icon">🎁</div><div class="chest-val">+${ch.reward}</div>`;
          chestLayerEl.appendChild(cel);
        }
      }

      if (state.playerNames) roomPlayerNames = { ...state.playerNames };
      const p1Label = document.querySelector('.team-label-p1');
      const p2Label = document.querySelector('.team-label-p2');
      if (p1Label) p1Label.textContent = roomPlayerNames[1] || 'P1';
      if (p2Label) p2Label.textContent = state.gameMode === 'raid' ? 'BOSS' : (state.aiLevel ? 'AI' : (roomPlayerNames[2] || 'P2'));

      // Auto-dismiss lobby & switch BGM to battle as soon as match starts countdown or playing
      if (state.status === 'countdown' || state.status === 'playing') {
        if (typeof hideTitleScreen === 'function') hideTitleScreen();
        hideLobby();
        if (typeof setBgmTrack === 'function') setBgmTrack('battle');
      } else if (state.status === 'waiting') {
        if (typeof setBgmTrack === 'function') setBgmTrack('idle');
        const p1El = document.getElementById('lwP1Status');
        const p2El = document.getElementById('lwP2Status');
        const n1 = roomPlayerNames[1] || 'P1';
        const n2 = roomPlayerNames[2] || 'P2';
        if (p1El) p1El.textContent = state.playersConnected?.[1] ? `${n1} ✅` : 'P1: Kosong';
        if (p2El) {
          const p2r = state.playerRanks?.[2];
          const p2RankTxt = p2r ? ` • ${p2r.rank} (${p2r.rp} RP)` : '';
          if (state.gameMode === 'raid') {
            p2El.textContent = state.playersConnected?.[2] ? `${n2}${p2RankTxt} ✅` : 'Co-op: Opsional';
          } else if (state.aiLevel) {
            p2El.textContent = `🤖 AI (${state.aiLevel})`;
          } else {
            p2El.textContent = state.playersConnected?.[2] ? `${n2}${p2RankTxt} ✅` : 'P2: Menunggu...';
          }
        }
      }

      // Game Over overlay
      const overlay = document.getElementById('gameOverOverlay');
      if (state.status !== 'playing' && typeof hideAfkCheckinBar === 'function') {
        hideAfkCheckinBar();
      }
      if (state.status === 'ended') {
        if (overlay) {
          overlay.style.display = '';
          overlay.classList.add('show');
        }
        try {
          const won =
            state.winner === 'raid_win' ||
            state.winner === myTeam;
          const myReward = state.rewards && myTeam ? state.rewards[myTeam] : null;
          if (lastGameStatus !== 'ended') {
            if (myReward?.rankedUp && typeof playRankUpSfx === 'function') {
              playRankUpSfx();
            } else if (typeof playGameOverSfx === 'function') {
              playGameOverSfx(won);
            }
            if (typeof setBgmTrack === 'function') setBgmTrack('idle');
            if (typeof refreshPlayerProfileUi === 'function') refreshPlayerProfileUi();
          }
          if (typeof renderScorecard === 'function') renderScorecard(state.stats);
          const btnRetSet = document.getElementById('btnReturnMatchSettings');
          if (btnRetSet) {
            const isMultiplayer = gameMode === 'raid' || !draftSettings?.aiLevel;
            btnRetSet.textContent = isMultiplayer ? `⚙️ Pengaturan Room (${currentRoomCode})` : '⚙️ Pengaturan Match';
          }
          // Victory Faction Emblem Showcase ("<FACTION> WIN!")
          const winEmbEl = document.getElementById('winnerEmblemShowcase');
          if (winEmbEl) {
            const winTeam = state.winner === 1 || state.winner === 2 ? state.winner : (state.winner === 'raid_win' ? (myTeam || 1) : null);
            const winFaction = winTeam ? (teamFactions[winTeam] || 'human') : null;
            if (winFaction) {
              const fObj = (factionsMaster || []).find((x) => x.id === winFaction);
              const labelMap = { plant: 'PLANT', zombie: 'ZOMBIE', human: 'HUMAN', robot: 'ROBOT', worm: 'GIANT WORM', military: 'MILITARY', shinobi: 'SHINOBI' };
              const winLabel = (fObj?.name || labelMap[winFaction] || winFaction).toUpperCase();
              winEmbEl.style.display = 'flex';
              winEmbEl.className = `winner-emblem-showcase fac-${winFaction}`;
              winEmbEl.innerHTML = `
                <div class="wes-halo"></div>
                <div class="wes-emblem">${typeof factionEmblemHtml === 'function' ? factionEmblemHtml(winFaction, 'xl') : `<span class="faction-emblem-sprite fac-${winFaction} fs-emblem-xl"></span>`}</div>
                <div class="wes-label">${winLabel} WIN!</div>
              `;
            } else {
              winEmbEl.style.display = 'none';
            }
          }
          const rewardBox = document.getElementById('matchRewardBox');
          if (rewardBox) {
            if (myReward) {
              const rpTxt = myReward.rpDelta >= 0 ? `+${myReward.rpDelta} RP` : `${myReward.rpDelta} RP`;
              const rpCls = myReward.rpDelta >= 0 ? 'pos' : 'neg';
              const confettiHtml = myReward.rankedUp
                ? `<div class="ru-confetti">${'<span></span>'.repeat(14)}</div>`
                : '';
              const upHeader = myReward.rankedUp
                ? `<div class="ru-banner">🎉 ${myReward.tierUp ? 'RANK TIER UP!' : 'NAIK DIVISI!'} 🎉</div>`
                : '';
              rewardBox.className = `match-reward-box${myReward.rankedUp ? ' ranked-up' : ''}`;
              rewardBox.innerHTML = `
                ${confettiHtml}
                ${upHeader}
                <div class="mr-main">
                  <div class="rank-badge-sprite tier-${myReward.afterTier || myReward.tier || 'recruit'} ${myReward.rankedUp ? 'mr-badge-up' : 'mr-badge'}"></div>
                  <div class="mr-info">
                    <div class="mr-rank">${myReward.afterRank || myReward.rank} <span class="mr-rp-total">(${myReward.rp} RP)</span></div>
                    <div class="mr-pills">
                      <span class="mr-pill ${rpCls}">${rpTxt}</span>
                      <span class="mr-pill coin">+${myReward.coinsDelta || 0} 💰</span>
                      <span class="mr-pill pt">+${myReward.ptsDelta || 0} Pt S1</span>
                    </div>
                  </div>
                </div>
              `;
            } else {
              rewardBox.className = 'match-reward-box';
              rewardBox.innerHTML = `<div style="font-size:11px; color:var(--muted);">Isi Nama atau Login Google di Beranda untuk mendapat RP &amp; Koin Trials.</div>`;
            }
          }
          const winnerText = document.getElementById('winnerText');
          const winnerSub = document.getElementById('winnerSub');
          if (winnerText && winnerSub) {
            if (state.winner === 'raid_win') {
              winnerText.textContent = '🏆 RAID VICTORY!';
              winnerSub.textContent = 'Semua Boss berhasil dikalahkan bersama!';
            } else if (state.winner === 'raid_lose') {
              winnerText.textContent = '💀 Markas Hancur!';
              winnerSub.textContent = 'Pasukan Boss berhasil menembus pertahanan. Coba lagi!';
            } else if (state.winner === 'draw') {
              winnerText.textContent = 'Seri!';
              winnerSub.textContent = 'Kedua markas hancur bersamaan.';
            } else {
              winnerText.textContent = `Pemain ${state.winner} Menang!`;
              winnerSub.textContent =
                myTeam === state.winner
                  ? 'Selamat! Kamu berhasil menghancurkan markas lawan.'
                  : myTeam
                    ? 'Jangan menyerah, ayo coba ronde berikutnya!'
                    : `Pemain ${state.winner} memenangkan pertandingan.`;
            }
          }
        } catch (err) {
          console.error('[GAME OVER UI]', err);
        }
      } else if (overlay) {
        overlay.classList.remove('show');
      }
      lastGameStatus = state.status;
    });
