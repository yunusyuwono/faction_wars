    function updateRoomUi(code) {
      if (!code) return;
      currentRoomCode = code;
      btnRoomEl.textContent = `🔑 ${code}`;
      currentRoomDisplayEl.textContent = code;
      const url = new URL(window.location.href);
      if (code === 'MAIN') {
        url.searchParams.delete('room');
      } else {
        url.searchParams.set('room', code);
      }
      window.history.replaceState({}, '', url.toString());
    }

    let cachedLanBaseUrl = null;

    async function getShareableRoomUrl() {
      const host = window.location.hostname;
      let base = window.location.origin;
      if (host === 'localhost' || host === '127.0.0.1') {
        if (!cachedLanBaseUrl) {
          try {
            const res = await fetch('/api/lan-info');
            if (res.ok) {
              const info = await res.json();
              if (info?.baseUrl) cachedLanBaseUrl = info.baseUrl;
            }
          } catch {}
        }
        if (cachedLanBaseUrl) base = cachedLanBaseUrl;
      }
      const url = new URL(base + '/');
      if (currentRoomCode && currentRoomCode !== 'MAIN') {
        url.searchParams.set('room', currentRoomCode);
      }
      return url.toString();
    }

    async function refreshRoomShareUi() {
      const urlEl = document.getElementById('roomShareUrl');
      const qrEl = document.getElementById('roomQrImg');
      const shareUrl = await getShareableRoomUrl();
      if (urlEl) urlEl.textContent = shareUrl;
      if (qrEl) {
        qrEl.style.display = 'block';
        qrEl.onerror = () => { qrEl.style.display = 'none'; };
        qrEl.src = `https://api.qrserver.com/v1/create-qr-code/?size=160x160&margin=6&data=${encodeURIComponent(shareUrl)}`;
      }
    }

    function openRoomModal() {
      currentRoomDisplayEl.textContent = currentRoomCode;
      roomOverlayEl.classList.add('show');
      refreshRoomShareUi();
    }

    function closeRoomModal() {
      roomOverlayEl.classList.remove('show');
    }

    function createNewRoom() {
      socket.emit('create_room');
      showErr('Membuat room baru...');
      setTimeout(refreshRoomShareUi, 250);
    }

    function joinRoomByInput() {
      const code = (roomInputEl.value || '').trim().toUpperCase();
      if (!code) return showErr('Masukkan kode room dulu.');
      socket.emit('join_room', { roomCode: code });
      closeRoomModal();
      showErr(`Masuk ke room ${code}...`);
    }

    async function copyRoomLink() {
      const text = await getShareableRoomUrl();
      try {
        await navigator.clipboard.writeText(text);
        showErr('Link room (LAN) disalin!');
      } catch {
        prompt('Salin link room ini:', text);
      }
    }

    btnRoomEl.addEventListener('click', openRoomModal);

    const boardWrapEl = document.getElementById('boardWrap');
    const eventBannerEl = document.getElementById('eventBanner');
    const timerPillEl = document.getElementById('timerPill');
    const btnUltBombEl = document.getElementById('btnUltBomb');
    const btnUltFactionEl = document.getElementById('btnUltFaction');
    const btnUltLegEl = document.getElementById('btnUltLeg');
    let bannerTimer = null;

    let lastSpawnMode = 'tower';

    function toggleBombMode() {
      if (selectedMode === 'bomb') {
        setMode(lastSpawnMode);
      } else {
        setMode('bomb');
      }
    }

    function toggleFactionUltMode(faction) {
      if (selectedMode === 'faction_ult' && activeUltFaction === faction) {
        activeUltFaction = null;
        setMode(lastSpawnMode);
      } else {
        activeUltFaction = faction;
        setMode('faction_ult');
      }
    }

    function toggleLegendaryUltMode() {
      if (selectedMode === 'legendary_ult') {
        setMode(lastSpawnMode);
      } else {
        setMode('legendary_ult');
      }
    }

    function clearUltHighlight() {
      gridEl.querySelectorAll('.cell').forEach((cell) => {
        const toRemove = [...cell.classList].filter((c) => c.startsWith('ult-hl-'));
        if (toRemove.length) cell.classList.remove(...toRemove);
      });
    }

    function previewUltHighlight(row, col) {
      clearUltHighlight();
      let hlClass = null;
      let isArea = false;
      let isBombStrip = false;
      if (selectedMode === 'bomb') {
        hlClass = 'ult-hl-bomb';
        isBombStrip = true;
      } else if (selectedMode === 'legendary_ult') hlClass = 'ult-hl-legendary';
      else if (selectedMode === 'faction_ult' && activeUltFaction) {
        hlClass = `ult-hl-${activeUltFaction}`;
        const fm = (factionsMaster || []).find((x) => x.id === activeUltFaction);
        isArea = fm?.ultType
          ? String(fm.ultType).startsWith('area_') || fm.ultType === 'heal_area'
          : activeUltFaction === 'plant' || activeUltFaction === 'robot' || activeUltFaction === 'worm';
      }
      if (!hlClass) return;

      gridEl.querySelectorAll('.cell').forEach((cell) => {
        const r = Number(cell.dataset.row);
        const c = Number(cell.dataset.col);
        const match = isBombStrip
          ? r === row && Math.abs(c - col) <= 2
          : isArea
            ? Math.abs(r - row) <= 1 && Math.abs(c - col) <= 2
            : r === row;
        if (match) cell.classList.add(hlClass);
      });
    }

    function formatTime(sec) {
      const s = Math.max(0, Math.floor(sec || 0));
      const mm = String(Math.floor(s / 60)).padStart(2, '0');
      const ss = String(s % 60).padStart(2, '0');
      return `${mm}:${ss}`;
    }

    const ARENA_THEMES = [
      { id: 'general', label: '⚔️ Umum', effect: 'Netral' },
      { id: 'plant', label: '🌿 Plant', effect: '+2 Regen HP/s tengah' },
      { id: 'zombie', label: '🧟 Zombie', effect: '+5% Lifesteal tengah' },
      { id: 'human', label: '🛡️ Human', effect: 'Shield -10% di tower' },
      { id: 'robot', label: '🤖 Robot', effect: '+8% ASPD semua' },
      { id: 'volcano', label: '🌋 Volcano', effect: 'Lava +10% DMG tengah' },
      { id: 'labyrinth', label: '🧱 Labirin', effect: 'Jebakan +10% SPD ringan' },
      { id: 'toxic_swamp', label: '☠️ Rawa', effect: 'Racun -15% SPD heavy' },
      { id: 'ice_peaks', label: '❄️ Es', effect: 'Beku +25% Knockback' },
    ];
    let aiLevels = [
      { id: 'beginner', label: 'Beginner' },
      { id: 'easy', label: 'Easy' },
      { id: 'normal', label: 'Normal' },
      { id: 'hard', label: 'Hard' },
      { id: 'master', label: 'Master' },
    ];

    function startQuickAi() {
      claimTeam(1);
      draftSettings.aiLevel = draftSettings.aiLevel || 'normal';
      socket.emit('set_ai', { aiLevel: draftSettings.aiLevel });
      showErr(`Mode AI: ${draftSettings.aiLevel}`);
    }

    function renderAiButtons() {
      const container = document.getElementById('aiLevelOpts');
      if (!container) return;
      container.innerHTML = '';
      const opts = [{ id: null, label: '👥 PvP' }, ...aiLevels.map((l) => ({ id: l.id, label: `🤖 ${l.label}` }))];
      for (const opt of opts) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'opt-btn' + ((draftSettings.aiLevel || null) === opt.id ? ' active' : '');
        btn.textContent = opt.label;
        btn.style.flex = '1 1 30%';
        btn.onclick = () => {
          draftSettings.aiLevel = opt.id;
          socket.emit('set_ai', { aiLevel: opt.id });
          renderAiButtons();
        };
        container.appendChild(btn);
      }
    }
    let currentArenaTheme = localStorage.getItem('fw_arena') || 'general';

    function applyArenaTheme(themeId, broadcast = false) {
      if (!ARENA_THEMES.some((t) => t.id === themeId)) themeId = 'general';
      currentArenaTheme = themeId;
      localStorage.setItem('fw_arena', themeId);
      ARENA_THEMES.forEach((t) => boardWrapEl.classList.remove(`theme-${t.id}`));
      boardWrapEl.classList.add(`theme-${themeId}`);
      renderArenaButtons();
      if (broadcast) {
        socket.emit('set_arena', { arena: themeId });
      }
    }

    function renderArenaButtons() {
      const container = document.getElementById('arenaThemeOpts');
      if (!container) return;
      container.innerHTML = '';
      for (const t of ARENA_THEMES) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'opt-btn' + (currentArenaTheme === t.id ? ' active' : '');
        btn.textContent = t.label;
        btn.style.flex = '1 1 30%';
        btn.onclick = () => applyArenaTheme(t.id, true);
        container.appendChild(btn);
      }
    }

    document.getElementById('btnArena')?.addEventListener('click', () => {
      const idx = ARENA_THEMES.findIndex((t) => t.id === currentArenaTheme);
      const next = ARENA_THEMES[(idx + 1) % ARENA_THEMES.length];
      applyArenaTheme(next.id, true);
      showErr(`Arena: ${next.label}`);
    });

    applyArenaTheme(currentArenaTheme, false);

    const settingsOverlayEl = document.getElementById('settingsOverlay');
    document.getElementById('btnSettings')?.addEventListener('click', () => {
      renderSettingButtons();
      renderAiButtons();
      renderArenaButtons();
      settingsOverlayEl.classList.add('show');
    });

    function closeSettings() {
      settingsOverlayEl.classList.remove('show');
    }

    function renderSettingButtons() {
      const fill = (containerId, options, key, prefix) => {
        const el = document.getElementById(containerId);
        if (!el) return;
        el.innerHTML = '';
        for (const val of options) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'opt-btn' + (draftSettings[key] === val ? ' active' : '');
          btn.textContent = `${prefix}${val}`;
          btn.onclick = () => {
            draftSettings[key] = val;
            renderSettingButtons();
          };
          el.appendChild(btn);
        }
      };
      fill('starterOpts', starterOptions, 'starterPoints', '💰');
      fill('baseHpOpts', baseHpOptions, 'baseMaxHp', '❤');
      fill('overStarterOpts', starterOptions, 'starterPoints', '💰');
      fill('overBaseHpOpts', baseHpOptions, 'baseMaxHp', '❤');
      const dmEl = document.getElementById('deckModeOpts');
      if (dmEl) {
        dmEl.innerHTML = '';
        for (const opt of [
          { id: 'faction', label: '🎯 1 Faksi (9 kartu)' },
          { id: 'mix', label: '🎲 Mix Bebas (36 kartu)' },
        ]) {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'opt-btn' + (draftSettings.deckMode === opt.id ? ' active' : '');
          b.textContent = opt.label;
          b.onclick = () => setDeckModeDraft(opt.id);
          dmEl.appendChild(b);
        }
      }
      const gmEl = document.getElementById('gameModeOpts');
      if (gmEl) {
        gmEl.innerHTML = '';
        for (const opt of [
          { id: 'pvp', label: '⚔️ PvP / Lawan AI' },
          { id: 'raid', label: '🐉 Co-op Boss Raid' },
        ]) {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'opt-btn' + ((draftSettings.gameMode || gameMode) === opt.id ? ' active' : '');
          b.textContent = opt.label;
          b.onclick = () => {
            draftSettings.gameMode = opt.id;
            socket.emit('set_game_mode', { gameMode: opt.id });
            renderSettingButtons();
          };
          gmEl.appendChild(b);
        }
      }
    }

    function getMvpMobName(byMob) {
      if (!byMob) return '-';
      let bestId = null;
      let bestCount = 0;
      for (const [id, count] of Object.entries(byMob)) {
        if (count > bestCount) { bestCount = count; bestId = id; }
      }
      if (!bestId) return '-';
      const mob = mobMap.get(bestId);
      return `${mob?.name || bestId} (${bestCount}×)`;
    }

    function renderScorecard(stats) {
      const box = document.getElementById('scorecardBox');
      if (!box) return;
      if (!stats || !stats[1] || !stats[2]) {
        box.innerHTML = '';
        return;
      }
      const s1 = stats[1];
      const s2 = stats[2];
      const p1Label = roomPlayerNames[1] || 'P1';
      const p2Label = gameMode === 'raid' ? 'BOSS' : (draftSettings?.aiLevel ? 'AI' : (roomPlayerNames[2] || 'P2'));
      const metrics = [
        ['Kills', s1.kills || 0, s2.kills || 0],
        ['Total Dmg', s1.totalDamage || 0, s2.totalDamage || 0],
        ['Crits', s1.crits || 0, s2.crits || 0],
        ['Reactions', s1.reactions || 0, s2.reactions || 0],
        ['Chests', s1.chestsCollected || 0, s2.chestsCollected || 0],
        ['Ults', s1.ultsUsed || 0, s2.ultsUsed || 0],
        ['Max Combo', s1.maxCombo || 0, s2.maxCombo || 0],
      ];
      const rowsHtml = metrics.map(([lbl, v1, v2]) => {
        const sum = Math.max(1, v1 + v2);
        const w1 = v1 + v2 === 0 ? 50 : Math.round((v1 / sum) * 100);
        const w2 = 100 - w1;
        const txt1 = lbl === 'Max Combo' ? `×${v1}` : v1.toLocaleString('id-ID');
        const txt2 = lbl === 'Max Combo' ? `×${v2}` : v2.toLocaleString('id-ID');
        return `<div class="go-stat-row">
          <div class="go-stat-nums">
            <span class="p1-val">${txt1}</span>
            <span class="mid-lbl">${lbl}</span>
            <span class="p2-val">${txt2}</span>
          </div>
          <div class="go-stat-bar">
            <div class="b1" style="width:${w1}%"></div>
            <div class="b2" style="width:${w2}%"></div>
          </div>
        </div>`;
      }).join('');
      box.innerHTML = `
        <div class="go-stat-nums" style="margin-bottom:4px;font-size:11px;">
          <span class="p1-val">🟢 ${p1Label}</span>
          <span class="mid-lbl">VS</span>
          <span class="p2-val">${p2Label} 🔴</span>
        </div>
        ${rowsHtml}
        <div class="go-mvp-row">
          <div class="go-mvp-box"><span style="color:#86efac;">MVP ${p1Label}</span><b>${getMvpMobName(s1.byMob)}</b></div>
          <div class="go-mvp-box"><span style="color:#fca5a5;">MVP ${p2Label}</span><b>${getMvpMobName(s2.byMob)}</b></div>
        </div>
      `;
    }

    function rematchSameSettings() {
      const goOv = document.getElementById('gameOverOverlay');
      if (goOv) goOv.classList.remove('show');
      const payload = {
        ...draftSettings,
        gameMode,
        deckMode,
        p1Faction: teamFactions[1],
        p2Faction: teamFactions[2],
      };
      socket.emit('restart_game', payload);
    }

    let factionSelectShouldRestart = false;
    let preMatchFactionDraft = null;

    function openFactionSelectModal(shouldRestart = false) {
      factionSelectShouldRestart = shouldRestart;
      const myFaction = myTeam ? (teamFactions[myTeam] || 'human') : (teamFactions[1] || 'human');
      preMatchFactionDraft = myFaction;
      const goOv = document.getElementById('gameOverOverlay');
      if (goOv) goOv.classList.remove('show');
      const ov = document.getElementById('factionSelectOverlay');
      if (!ov) return;
      renderPreMatchFactionCards();
      ov.classList.add('show');
    }

    const FACTION_PREVIEW_INFO = {
      plant: {
        name: '🌿 Plant',
        traits: 'regen, swarm, heavy',
        counters: 'shielded, heavy, undead',
        ultTitle: '🌿 Heal Area (3+ unit)',
        ultDesc: 'Pulihkan +160 HP ke semua unit kawan di area 3×5 • CD 20s.',
      },
      zombie: {
        name: '🧟 Zombie',
        traits: 'undead, swarm, arcane',
        counters: 'heavy, regen, shielded',
        ultTitle: '🧟 Plague Lane (3+ unit)',
        ultDesc: '100 dmg + Poison 4.5s ke seluruh musuh di 1 lane • CD 20s.',
      },
      human: {
        name: '🛡️ Human',
        traits: 'heavy, shielded, aerial',
        counters: 'swarm, undead, regen',
        ultTitle: '🛡️ Frenzy Rally (3+ unit)',
        ultDesc: 'Buff kecepatan serang/gerak 5s ke tim + +60 HP di 1 lane • CD 20s.',
      },
      robot: {
        name: '🤖 Robot',
        traits: 'shielded, heavy, aerial',
        counters: 'swarm, aerial, arcane',
        ultTitle: '🤖 EMP & Shield (3+ unit)',
        ultDesc: '85 dmg + Stun 1.5s di area 3×5 + Markas kebal 3.5s • CD 20s.',
      },
      worm: {
        name: '🐛 Worm',
        traits: 'stealth, swarm, heavy, aerial',
        counters: 'swarm, shielded, heavy',
        ultTitle: '🌋 Magma Eruption (3+ unit)',
        ultDesc: '95 dmg + Burn 3.5s di area 3×5 • CD 20s.',
      },
    };

    const MOB_STATUS_TAGS = {
      zombie_spitter: '☠️ Poison',
      zombie_plague_mage: '☠️ Poison',
      plant_vine_whip: '🐌 Slow',
      plant_druid_sage: '🐌 Slow',
      zombie_soul_archer: '❄️ Freeze',
      human_pyro_captain: '🔥 Burn',
      human_mortar: '🔥 Burn',
      robot_crusher: '💫 Stun',
      robot_tesla_lord: '💫 Stun',
      robot_omega: '💫 Stun',
      robot_spark_bot: '💫 Stun (14%)',
    };

    function renderPreMatchFactionCards() {
      const grid = document.getElementById('factionSelectGrid');
      if (grid) {
        grid.querySelectorAll('.faction-select-card').forEach((card) => {
          const fid = card.dataset.faction;
          const isLocked = typeof isClientFactionUnlocked === 'function' && !isClientFactionUnlocked(fid);
          card.classList.toggle('active', fid === preMatchFactionDraft);
          card.classList.toggle('locked', isLocked);
          let lockTag = card.querySelector('.fsc-lock-badge');
          if (isLocked && !lockTag) {
            lockTag = document.createElement('span');
            lockTag.className = 'fsc-lock-badge';
            lockTag.textContent = '🔒';
            card.appendChild(lockTag);
          } else if (!isLocked && lockTag) {
            lockTag.remove();
          }
        });
      }
      renderFactionPreviewPanel(preMatchFactionDraft || 'human');
    }

    function renderFactionPreviewPanel(faction) {
      const panel = document.getElementById('factionPreviewPanel');
      if (!panel) return;
      const info = FACTION_PREVIEW_INFO[faction];
      if (!info) {
        panel.innerHTML = '';
        return;
      }
      const list = mobs
        .filter((m) => m.faction === faction)
        .sort((a, b) => (a.rarity === 'legendary' ? 1 : 0) - (b.rarity === 'legendary' ? 1 : 0) || a.base_cost - b.base_cost);

      const mobRows = list.map((m) => {
        const sp = availableSprites[m.id];
        const url = typeof sp === 'string' ? sp : sp?.idle;
        const imgHtml = url
          ? `<img src="${url}" alt="${m.name}" class="fp-mob-img" />`
          : `<span style="font-size:20px;">${MOB_ICONS[m.id] || '⚔️'}</span>`;
        const isLeg = m.rarity === 'legendary';
        const rangeTxt = m.range_type === 'melee' ? `M ${m.min_range}-${m.max_range}` : `${m.range_type[0].toUpperCase()} 1-${m.max_range}`;
        const spreadTxt = (m.lane_spread || 0) > 0 ? ` ↕${m.lane_spread * 2 + 1}L` : '';
        const statusTxt = MOB_STATUS_TAGS[m.id] ? ` <span class="fp-tag">${MOB_STATUS_TAGS[m.id]}</span>` : '';
        const traitTxt = Array.isArray(m.tags) && m.tags.length ? ` • [${m.tags.join(', ')}]` : '';
        return `
          <div class="fp-mob-card${isLeg ? ' legendary' : ''}">
            ${imgHtml}
            <div class="fp-mob-body">
              <div class="fp-mob-name">${m.name}${isLeg ? ' <span style="color:var(--gold)">★</span>' : ''}${statusTxt}</div>
              <div class="fp-mob-stats">💰${m.base_cost} • ❤️${m.base_hp} • ⚔️${m.base_damage} • ${rangeTxt}${spreadTxt} • ⏱${m.attack_cooldown}s${traitTxt}</div>
            </div>
          </div>`;
      }).join('');

      const traitSet = [...new Set(list.flatMap((m) => m.tags || []))].join(', ') || info.traits;
      const counterSet = [...new Set(list.flatMap((m) => m.strong_vs_tags || []))].join(', ') || info.counters;

      panel.innerHTML = `
        <div class="fp-summary">
          <div class="fp-proscons">
            <span class="fp-neu">🏷️ Trait Faksi: ${traitSet}</span>
            <span class="fp-pro">⚔️ Efektif vs Tag: ${counterSet}</span>
            <span class="fp-con">🔒 Bonus maks +25% (tanpa faksi &gt; faksi)</span>
          </div>
          <div class="fp-ult">
            <span class="fp-ult-title">${info.ultTitle}:</span> ${info.ultDesc}
          </div>
        </div>
        <div class="fp-mobs-header">Daftar Mob ${info.name} (${list.length} unit)</div>
        <div class="fp-mobs-grid">${mobRows}</div>
      `;
    }

    function pickPreMatchFaction(faction) {
      if (typeof isClientFactionUnlocked === 'function' && !isClientFactionUnlocked(faction)) {
        renderFactionPreviewPanel(faction);
        if (typeof showGameAlert === 'function') {
          const priceLabel = faction === 'worm'
            ? '💰3.000 Koin'
            : faction === 'shinobi'
              ? '💳 Rp10.000 (QRIS)'
              : faction === 'pirate'
                ? '💳 Rp15.000 (QRIS)'
                : '💳 Rp12.000 (QRIS)';
          showGameAlert({
            variant: 'pending',
            icon: '🔒',
            title: `Faksi ${String(faction).toUpperCase()} Terkunci`,
            itemName: `Buka permanen: ${priceLabel}`,
            message: 'Kamu tetap bisa melihat daftar mob di bawah. Buka faksi ini di menu Toko untuk memakainya di arena!',
            btnLabel: 'Mengerti',
          });
        }
        return;
      }
      preMatchFactionDraft = faction;
      if (myTeam) {
        teamFactions[myTeam] = faction;
        if (lastGameStatus !== 'playing') {
          socket.emit('set_faction', { faction, userId: typeof googleUserId !== 'undefined' ? googleUserId : '' });
        }
      } else {
        teamFactions[1] = faction;
      }
      renderPreMatchFactionCards();
      renderFactionBar();
      updateDeck();
    }

    function confirmFactionAndStart() {
      const ov = document.getElementById('factionSelectOverlay');
      if (ov) ov.classList.remove('show');
      const chosen = preMatchFactionDraft || 'human';
      if (myTeam) {
        teamFactions[myTeam] = chosen;
        socket.emit('set_faction', { faction: chosen, userId: typeof googleUserId !== 'undefined' ? googleUserId : '' });
      } else {
        teamFactions[1] = chosen;
      }
      renderFactionBar();
      updateDeck();
      if (typeof renderLobbyWaitUi === 'function' && lobbyModeView === 'wait') {
        renderLobbyWaitUi();
        return;
      }
      if (factionSelectShouldRestart || lastGameStatus === 'ended') {
        factionSelectShouldRestart = false;
        const payload = { ...draftSettings, deckMode: 'faction' };
        if (myTeam === 1) payload.p1Faction = chosen;
        else payload.p2Faction = chosen;
        socket.emit('restart_game', payload);
      }
    }

    function startMixFromModal() {
      const ov = document.getElementById('factionSelectOverlay');
      if (ov) ov.classList.remove('show');
      if (!myTeam) return showErr('Ambil slot P1 atau P2 dulu.');
      const payload = { ...draftSettings, deckMode: 'mix' };
      if (factionSelectShouldRestart || lastGameStatus === 'ended') {
        factionSelectShouldRestart = false;
        socket.emit('restart_game', payload);
      } else {
        socket.emit('set_deck_mode', { deckMode: 'mix' });
      }
    }

    function applySettingsAndRestart() {
      closeSettings();
      if (!myTeam) {
        return showErr('Ambil slot P1 atau P2 dulu.');
      }
      if ((draftSettings.deckMode || deckMode) === 'faction') {
        openFactionSelectModal(true);
        return;
      }
      socket.emit('restart_game', draftSettings);
    }

    // Cached DOM references for smooth mobile performance
    const deckButtons = new Map();
    const unitElements = new Map();

    const gridEl = document.getElementById('grid');
    const unitsLayerEl = document.getElementById('unitsLayer');
    const chestLayerEl = document.getElementById('chestLayer');
    const laneAuraLayerEl = document.getElementById('laneAuraLayer');
    const shotsLayerEl = document.getElementById('shotsLayer');
    const mobInfoOverlayEl = document.getElementById('mobInfoOverlay');
    const mobInfoCardEl = document.getElementById('mobInfoCard');
    let lastChestId = null;

    const FACTION_META = {
      plant:  { label: 'Plant 🌿' },
      robot:  { label: 'Robot 🤖' },
      zombie: { label: 'Zombie 🧟' },
      human:  { label: 'Human 🛡️' },
      worm:   { label: 'Worm 🐛' },
    };

    function openMobInfo(mobId) {
      const m = mobMap.get(mobId);
      if (!m) return;
      const tMod = modeModifiers.tower || { cost_multiplier: 1, hp_multiplier: 1.3, attack_cooldown_multiplier: 0.9, bounty_ratio: 0.5 };
      const wMod = modeModifiers.walker || { cost_multiplier: 1.15, hp_multiplier: 1, attack_cooldown_multiplier: 1, bounty_ratio: 0.5 };
      const tCost = Math.round(m.base_cost * tMod.cost_multiplier);
      const wCost = Math.round(m.base_cost * wMod.cost_multiplier);
      const tHp = Math.round(m.base_hp * tMod.hp_multiplier);
      const wHp = Math.round(m.base_hp * wMod.hp_multiplier);
      const bountyT = Math.floor(tCost * (tMod.bounty_ratio || 0.5));
      const dps = (m.base_damage / m.attack_cooldown).toFixed(1);
      const isLeg = m.rarity === 'legendary';
      const isRare = m.rarity === 'rare';
      const critChance = m.crit_chance ?? (isLeg ? 0.10 : isRare ? 0.07 : 0.05);
      const critMult = m.crit_multiplier ?? (isLeg ? 1.85 : isRare ? 1.65 : 1.50);
      const critRange = m.crit_range ?? (isLeg ? 4 : (m.range_type === 'melee' || m.range_type === 'short') ? m.max_range + 1 : m.max_range);
      const laneCount = (m.lane_spread || 0) * 2 + 1;
      const fMeta = FACTION_META[m.faction] || { label: m.faction };
      const ownTags = Array.isArray(m.tags) && m.tags.length ? m.tags.join(', ') : '-';
      const strongTags = Array.isArray(m.strong_vs_tags) && m.strong_vs_tags.length ? m.strong_vs_tags.join(', ') : '-';
      const bonusPct = Math.round(((Math.min(1.25, m.tag_bonus_multiplier || 1.18)) - 1) * 100);
      const spriteSet = availableSprites[m.id];
      const spriteUrl = typeof spriteSet === 'string' ? spriteSet : spriteSet?.idle;
      const rarityLabel = isLeg ? '★ LEGENDARY' : isRare ? '◆ RARE' : '● COMMON';

      mobInfoCardEl.className = 'mob-info-card' + (isLeg ? ' legendary' : '');
      mobInfoCardEl.innerHTML = `
        <div class="mob-info-head">
          ${spriteUrl ? `<img class="mob-info-sprite" src="${spriteUrl}" alt="${m.name}" />` : `<div class="mob-info-sprite" style="display:flex;align-items:center;justify-content:center;font-size:32px">${MOB_ICONS[m.id] || '⚔️'}</div>`}
          <div style="flex:1;min-width:0">
            <h3 style="font-size:17px;margin-bottom:2px">${m.name}</h3>
            <div style="font-size:11px;color:${isLeg ? '#f2cc60' : '#8b98a9'};font-weight:700">${rarityLabel} • ${fMeta.label}</div>
          </div>
          <button class="secondary-btn" onclick="closeMobInfo()" style="padding:5px 10px">✕</button>
        </div>
        <div class="mob-info-grid">
          <div class="stat-box"><span class="lbl">Biaya (Tower / Walker)</span><span class="val">💰${tCost} / 💰${wCost}</span></div>
          <div class="stat-box"><span class="lbl">Bounty Kalah (50%)</span><span class="val">💰${bountyT}+</span></div>
          <div class="stat-box"><span class="lbl">HP (Tower / Walker)</span><span class="val">❤${tHp} / ❤${wHp}</span></div>
          <div class="stat-box"><span class="lbl">Damage / DPS</span><span class="val">⚔${m.base_damage} (${dps}/s)</span></div>
          <div class="stat-box"><span class="lbl">Jarak & Jalur</span><span class="val">${m.min_range}-${m.max_range} blk • ${laneCount > 1 ? `${laneCount} Lane ↕` : '1 Lane'}</span></div>
          <div class="stat-box"><span class="lbl">Critical Strike</span><span class="val">${Math.round(critChance * 100)}% • ×${critMult} (⚡${critRange})</span></div>
          <div class="stat-box"><span class="lbl">Kecepatan Jalan</span><span class="val">${m.move_speed} blk/dtk</span></div>
          <div class="stat-box"><span class="lbl">Cooldown / Atk CD</span><span class="val">${m.spawn_cooldown}s / ${m.attack_cooldown}s</span></div>
        </div>
        <div class="pros-cons">
          <div><strong style="color:#7ee787">🏷️ Trait Unit:</strong> ${ownTags}</div>
          <div><strong style="color:#58a6ff">⚔️ Efektif vs Tag (+${bonusPct}% dmg, cap 25%):</strong> ${strongTags}</div>
        </div>
      `;
      mobInfoOverlayEl.classList.add('show');
    }

    function closeMobInfo() {
      mobInfoOverlayEl.classList.remove('show');
    }
    const deckEl = document.getElementById('deck');
    const statusBadgeEl = document.getElementById('statusBadge');
    const errToastEl = document.getElementById('errToast');
    const rotateOverlayEl = document.getElementById('rotateOverlay');
    const spectatorBarEl = document.getElementById('spectatorBar');

    function updateSpectatorBar() {
      spectatorBarEl.classList.toggle('show', !myTeam);
    }

    function claimTeam(team) {
      socket.emit('claim_team', { team, force: true });
    }

    function resetSlots() {
      socket.emit('reset_slots');
    }

    const FACTION_FALLBACK = {
      plant:  { icon: '🌿', bg: '#1e5631', border: '#56d364' },
      zombie: { icon: '🧟', bg: '#4a2c4f', border: '#d2a8ff' },
      human:  { icon: '🛡️', bg: '#1f4e78', border: '#79c0ff' },
      robot:  { icon: '🤖', bg: '#4b5563', border: '#e5e7eb' },
      worm:   { icon: '🐛', bg: '#7c2d12', border: '#fb923c' },
    };

    const MOB_ICONS = {
      plant_sprout: '🌱',
      plant_ironbark: '🪵',
      plant_pea: '🟢',
      plant_thorn_dart: '🌵',
      plant_vine_whip: '🍃',
      plant_chomper: '🪷',
      plant_elder_titan: '🌳',
      zombie_shambler: '🧟',
      zombie_spitter: '🧪',
      zombie_brute_gun: '👹',
      zombie_bone_lancer: '💀',
      zombie_crawler: '🕷️',
      zombie_butcher: '🪓',
      zombie_dread_lord: '👑',
      human_riot: '🛡️',
      human_rifle: '🔫',
      human_archer: '🏹',
      human_mortar: '💣',
      human_brawler: '🗡️',
      human_knight: '⚔️',
      human_valkyrie: '🌟',
      robot_brawler: '🦾',
      robot_drone: '🚁',
      robot_sniper: '🎯',
      robot_sawbot: '🪚',
      robot_crusher: '🔨',
      robot_omega: '⚡',
      plant_druid_sage: '🦌',
      plant_solar_lotus: '🪷',
      zombie_plague_mage: '🧪',
      zombie_soul_archer: '🏹',
      human_pyro_captain: '🔥',
      human_star_sniper: '🎯',
      robot_tesla_lord: '⚡',
      robot_ion_cannon: '💥',
      robot_spark_bot: '⚡',
      worm_sand_wyrmling: '🐛',
      worm_pebble_hopper: '🧱',
      worm_spore_burrower: '🍄',
      worm_acid_spitter: '🧪',
      worm_coil_jumper: '🌀',
      worm_spine_lasher: '🦴',
      worm_dread_tunneler: '🐛',
      worm_hive_skimmer: '✨',
      worm_magma_broodling: '🌋',
    };

    function showErr(msg) {
      errToastEl.textContent = msg;
      clearTimeout(errTimer);
      errTimer = setTimeout(() => {
        if (errToastEl.textContent === msg) errToastEl.textContent = '';
      }, 2000);
    }

    function dismissRotateHint() {
      rotateOverlayEl.classList.remove('enabled');
    }

    async function enterLandscape() {
      dismissRotateHint();
      try {
        if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
          await document.documentElement.requestFullscreen();
        }
        if (screen.orientation && screen.orientation.lock) {
          await screen.orientation.lock('landscape');
        }
      } catch {
        // iOS Safari or browsers that block orientation lock will ignore silently
      }
    }

    // Hide Fullscreen button when already running as an installed PWA
    (function syncFullscreenBtnVisibility() {
      const btn = document.getElementById('btnFullscreen');
      if (!btn) return;
      const isInstalled =
        window.matchMedia?.('(display-mode: standalone)')?.matches ||
        window.navigator.standalone === true;
      if (isInstalled) btn.style.display = 'none';
    })();

    document.getElementById('btnFullscreen')?.addEventListener('click', async () => {
      if (document.fullscreenElement) {
        try { await document.exitFullscreen(); } catch {}
      } else {
        await enterLandscape();
      }
    });

    function setMode(mode) {
      if (mode === 'tower' || mode === 'walker') {
        lastSpawnMode = mode;
      }
      selectedMode = mode;
      if (mode !== 'faction_ult') activeUltFaction = null;
      document.getElementById('btnTower').classList.toggle('active', mode === 'tower');
      document.getElementById('btnWalker').classList.toggle('active', mode === 'walker');
      document.getElementById('btnSell').classList.toggle('active', mode === 'sell');
      btnUltBombEl.classList.toggle('active', mode === 'bomb');
      btnUltLegEl.classList.toggle('active', mode === 'legendary_ult');
      const isTargeting = mode === 'bomb' || mode === 'faction_ult' || mode === 'legendary_ult';
      boardWrapEl.classList.toggle('targeting-active', isTargeting);
      if (!isTargeting) clearUltHighlight();

      const hintMap = {
        tower: 'TOWER: tap sel zona tim (HP 1.3x, diam).',
        walker: 'WALKER: tap baris mana pun untuk maju (Cost 1.15x).',
        sell: 'JUAL: tap Tower atau Walker (masih di zona spawn) untuk refund 50%.',
        bomb: '☄️ BOM: pilih AREA 1×5 (130 dmg, 60% ke Tower)!',
        legendary_ult: '⚡ LEG: pilih BARIS laser emas (150 dmg, 60% ke Tower)!',
        faction_ult:
          activeUltFaction === 'plant'
            ? '🌿 HEAL: pilih AREA (3×5) kawan untuk disembuhkan!'
            : activeUltFaction === 'robot'
              ? '🤖 EMP: pilih AREA (3×5) musuh untuk di-stun!'
              : activeUltFaction === 'worm'
                ? '🌋 MAGMA: pilih AREA (3×5) musuh untuk dibakar!'
                : activeUltFaction === 'zombie'
                  ? '🧟 PLAGUE: pilih BARIS musuh yang diracuni!'
                  : '🛡️ FRENZY: pilih BARIS kawan untuk diberi semangat!',
      };
      document.getElementById('modeHint').textContent = hintMap[mode] || hintMap.tower;
      updateDeck();
      highlightCells();
    }

    window.addEventListener('keydown', (e) => {
      const k = e.key.toLowerCase();
      if (k === 't') setMode('tower');
      if (k === 'w') setMode('walker');
      if (k === 's') setMode('sell');
      if (k === 'b') toggleBombMode();
    });

    function setFilter(filter) {
      activeFilter = filter;
      document.querySelectorAll('#filterPills .filter-pill').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.filter === filter);
      });
      updateDeck();
    }

    function buildDeck() {
      deckEl.innerHTML = '';
      deckButtons.clear();
      for (const m of mobs) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `mob-card faction-${m.faction}`;
        if (m.rarity === 'legendary') btn.classList.add('legendary');
        if (m.rarity === 'rare') btn.classList.add('rare');
        const spriteSet = availableSprites[m.id];
        const spriteUrl = typeof spriteSet === 'string' ? spriteSet : spriteSet?.idle;
        const isCartoon = spriteUrl && spriteUrl.split('?')[0].toLowerCase().endsWith('.png');
        const icon = MOB_ICONS[m.id] || FACTION_FALLBACK[m.faction]?.icon || '⚔️';
        const iconHtml = spriteUrl
          ? `<img class="mob-card-icon${isCartoon ? ' cartoon-sprite' : ''}" src="${spriteUrl}" alt="${m.name}" />`
          : `<span>${icon}</span>`;
        const rangeLabel = m.range_type === 'melee'
          ? `M ${m.min_range}-${m.max_range}`
          : `${m.range_type[0].toUpperCase()} 1-${m.max_range}`;
        const critSuffix = m.crit_range && m.crit_range > m.max_range ? ` ⚡${m.crit_range}` : '';
        const laneBadge = (m.lane_spread || 0) > 0 ? `<span class="lane-tag">↕${m.lane_spread * 2 + 1}L</span>` : '';
        const starHtml = m.rarity === 'legendary' ? `<span class="leg-star">★</span>` : '';
        btn.innerHTML = `
          <div class="mob-card-top">
            ${iconHtml}
            <span class="mob-name">${m.name}</span>
            ${starHtml}
          </div>
          <div class="mob-meta">
            <span>${rangeLabel}${critSuffix} ${laneBadge}</span>
            <span class="mob-cost"></span>
          </div>
          <div class="mob-meta">
            <span style="text-transform:capitalize">${m.rarity === 'legendary' ? '★ Legend' : m.faction}</span>
            <span class="cd-tag"></span>
          </div>
        `;
        btn.addEventListener('click', () => {
          selectedMobId = m.id;
          updateDeck();
          if (typeof updateComboHintCells === 'function') updateComboHintCells();
        });
        deckEl.appendChild(btn);
        deckButtons.set(m.id, {
          el: btn,
          costEl: btn.querySelector('.mob-cost'),
          cdEl: btn.querySelector('.cd-tag'),
        });
      }
      updateDeck();
    }

    function selectMyFaction(faction) {
      if (lastGameStatus === 'playing') {
        return showErr('🔒 Faksi terkunci selama pertandingan berlangsung!');
      }
      if (!myTeam) {
        teamFactions[1] = faction;
        renderFactionBar();
        updateDeck();
        return showErr('Ambil slot P1/P2 dulu untuk mengunci faksi.');
      }
      if (typeof isClientFactionUnlocked === 'function' && !isClientFactionUnlocked(faction)) {
        return showErr(`🔒 Faksi ${String(faction).toUpperCase()} masih terkunci — buka dulu di Toko!`);
      }
      socket.emit('set_faction', { faction, userId: typeof googleUserId !== 'undefined' ? googleUserId : '' });
    }

    function setDeckModeDraft(mode) {
      draftSettings.deckMode = mode;
      socket.emit('set_deck_mode', { deckMode: mode });
      renderSettingButtons();
    }

    function factionEmblemHtml(faction, size = 'sm') {
      const fObj = (factionsMaster || []).find((x) => x.id === faction);
      if (fObj?.emblemUrl) {
        return `<img class="faction-emblem-img fs-emblem-${size}" src="${fObj.emblemUrl}" alt="${fObj.name || faction}" />`;
      }
      if (fObj?.emblemPos || ['plant', 'zombie', 'human', 'robot', 'worm'].includes(faction)) {
        const pos = fObj?.emblemPos ? ` style="background-position:${fObj.emblemPos};"` : '';
        return `<span class="faction-emblem-sprite fac-${faction} fs-emblem-${size}"${pos}></span>`;
      }
      const icon = fObj?.icon || FACTION_FALLBACK[faction]?.icon || '⚔️';
      const col = fObj?.color || '#3b82f6';
      return `<span class="faction-emblem-fallback fs-emblem-${size}" style="border-color:${col};background:${fObj?.bgTint || 'rgba(59,130,246,0.22)'};">${icon}</span>`;
    }

    function applyDynamicFactions(list) {
      if (!Array.isArray(list) || !list.length) return;
      factionsMaster = list.filter((f) => f && f.id && f.enabled !== false);

      let dynCss = '';
      for (const f of factionsMaster) {
        const col = f.color || '#3b82f6';
        const bg = f.bgTint || 'rgba(59, 130, 246, 0.25)';
        const bd = f.borderTint || col;
        FACTION_PREVIEW_INFO[f.id] = {
          name: `${f.icon || '⚔️'} ${f.name}`,
          traits: (f.traits || []).join(', '),
          counters: (f.counters || []).join(', '),
          ultTitle: `${f.icon || '✦'} ${f.ultTitle || f.name + ' Ult'}`,
          ultDesc: f.ultDesc || `Cooldown ${f.ultCooldown || 20}s.`,
        };
        FACTION_META[f.id] = { label: `${f.name} ${f.icon || '⚔️'}` };
        FACTION_FALLBACK[f.id] = { icon: f.icon || '⚔️', bg, border: bd };

        if (!['plant', 'zombie', 'human', 'robot', 'worm'].includes(f.id)) {
          dynCss += `
            .mob-card.faction-${f.id}, .faction-select-card.faction-${f.id} {
              border-color: ${bd};
              background: linear-gradient(180deg, ${bg}, rgba(22, 27, 34, 0.92));
            }
            .faction-active-badge.faction-${f.id} { border-color: ${bd}; color: #f8fafc; }
            .cell.ult-hl-${f.id} { background: ${bg} !important; box-shadow: inset 0 0 0 2px ${col}; }
          `;
        }
      }

      let styleTag = document.getElementById('dynamicFactionStyles');
      if (!styleTag) {
        styleTag = document.createElement('style');
        styleTag.id = 'dynamicFactionStyles';
        document.head.appendChild(styleTag);
      }
      styleTag.textContent = dynCss;

      // Rebuild #factionSelectGrid dynamically
      const fsGrid = document.getElementById('factionSelectGrid');
      if (fsGrid) {
        fsGrid.innerHTML = factionsMaster.map((f) => {
          const previewMobId = f.previewMobId || mobs.find((m) => m.faction === f.id && m.rarity === 'legendary')?.id || mobs.find((m) => m.faction === f.id)?.id;
          const sp = previewMobId ? availableSprites[previewMobId] : null;
          const imgUrl = typeof sp === 'string' ? sp : sp?.idle;
          const mobImg = imgUrl
            ? `<img class="fs-sprite" src="${imgUrl}" alt="${f.name}" />`
            : `<span class="fs-sprite" style="display:flex;align-items:center;justify-content:center;font-size:28px;">${f.icon || '⚔️'}</span>`;
          const traitHint = (f.traits || []).slice(0, 2).join(' • ') || f.id;
          return `<button type="button" class="faction-select-card faction-${f.id}" data-faction="${f.id}" onclick="pickPreMatchFaction('${f.id}')">
            <div class="fs-emblem-row">${factionEmblemHtml(f.id, 'md')}${mobImg}</div>
            <div class="fs-name">${f.name}</div>
            <div class="fs-hint">🏷️ ${traitHint}</div>
          </button>`;
        }).join('');
        renderPreMatchFactionCards();
      }

      // Rebuild #filterPills dynamically
      const filterPills = document.getElementById('filterPills');
      if (filterPills) {
        filterPills.innerHTML =
          `<button class="filter-pill${activeFilter === 'all' ? ' active' : ''}" data-filter="all" onclick="setFilter('all')">All</button>` +
          factionsMaster.map((f) =>
            `<button class="filter-pill${activeFilter === f.id ? ' active' : ''}" data-filter="${f.id}" title="${f.name}" onclick="setFilter('${f.id}')">${factionEmblemHtml(f.id, 'sm')}</button>`
          ).join('') +
          `<button class="filter-pill leg${activeFilter === 'legendary' ? ' active' : ''}" data-filter="legendary" onclick="setFilter('legendary')">★</button>`;
      }

      renderFactionBar();
      if (typeof renderLobbyWaitUi === 'function' && lobbyModeView === 'wait') {
        renderLobbyWaitUi();
      }
    }

    function renderFactionBar() {
      const bar = document.getElementById('factionPickerBar');
      if (!bar) return;
      const myFaction = myTeam ? (teamFactions[myTeam] || 'human') : (teamFactions[1] || 'human');
      bar.style.display = 'flex';
      if (deckMode === 'mix') {
        bar.innerHTML = `<span class="faction-active-badge mix">${plIcon('star')}<span>Mix Mode</span></span>`;
      } else {
        const fObj = (factionsMaster || []).find((x) => x.id === myFaction);
        const pretty = fObj?.name || (myFaction === 'worm' ? 'Giant Worm' : myFaction.charAt(0).toUpperCase() + myFaction.slice(1));
        bar.innerHTML = `<span class="faction-active-badge faction-${myFaction}">${factionEmblemHtml(myFaction, 'sm')}<span>${pretty}</span></span>`;
      }
      const filterPills = document.getElementById('filterPills');
      if (filterPills) {
        filterPills.style.display = deckMode === 'mix' ? '' : 'none';
      }
      const deckElRef = document.getElementById('deck');
      if (deckElRef) {
        deckElRef.classList.toggle('deck-compact-faction', deckMode === 'faction');
      }
    }

    function openGuideModal() {
      const ov = document.getElementById('guideOverlay');
      if (ov) ov.classList.add('show');
    }

    function closeGuideModal() {
      const ov = document.getElementById('guideOverlay');
      if (ov) ov.classList.remove('show');
      try { localStorage.setItem('fw_seen_guide', '1'); } catch {}
      if (deckMode === 'faction' && lastGameStatus !== 'playing') {
        openFactionSelectModal(false);
      }
    }

    let dexActiveFaction = null;
    let dexSubTab = 'mobs'; // 'mobs' | 'combos'

    function selectDexFaction(factionId) {
      dexActiveFaction = factionId;
      renderDexContent();
    }

    function setDexSubTab(sub) {
      dexSubTab = sub === 'combos' ? 'combos' : sub === 'arena' ? 'arena' : 'mobs';
      document.querySelectorAll('#dexSubTabs .dex-sub-btn').forEach((b) => {
        b.classList.toggle('active', b.dataset.sub === dexSubTab);
      });
      renderDexContent();
    }

    function renderDexContent() {
      const tabsEl = document.getElementById('dexFactionTabs');
      const sumEl = document.getElementById('dexFactionSummary');
      const list = document.getElementById('dexList');
      const comboWrap = document.getElementById('dexComboGuideWrap');
      if (!tabsEl || !list) return;

      const facs = (factionsMaster && factionsMaster.length)
        ? factionsMaster
        : [
            { id: 'plant', name: 'Plant' },
            { id: 'zombie', name: 'Zombie' },
            { id: 'human', name: 'Human' },
            { id: 'robot', name: 'Robot' },
            { id: 'worm', name: 'Giant Worm' },
            { id: 'military', name: 'Military' },
            { id: 'shinobi', name: 'Shinobi' },
          ];
      if (!dexActiveFaction || !facs.some((f) => f.id === dexActiveFaction)) {
        const myF = myTeam ? teamFactions[myTeam] : teamFactions[1];
        dexActiveFaction = facs.some((f) => f.id === myF) ? myF : facs[0].id;
      }

      if (dexSubTab === 'arena') {
        tabsEl.style.display = 'none';
        if (sumEl) sumEl.style.display = 'none';
        list.style.display = 'none';
        if (comboWrap) {
          comboWrap.style.display = 'flex';
          const curIdx = Math.max(0, Math.min(ARENA_THEMES.length - 1, Number(window._dexArenaIdx || 0)));
          window._dexArenaIdx = curIdx;
          const cur = ARENA_THEMES[curIdx];
          const parts = String(cur.label || cur.id).split(' ');
          const icon = parts[0] || '⚔️';
          const name = parts.slice(1).join(' ') || cur.id;
          const dots = ARENA_THEMES.map((t, i) => `<span class="lw-ar-dot${i === curIdx ? ' active' : ''}" onclick="window._dexArenaIdx=${i};renderDexContent()"></span>`).join('');
          const bossMap = [
            ['Human', '🛡️ Benteng (Human)'],
            ['Plant', '🌿 Hutan (Plant)'],
            ['Zombie', '🧟 Kuburan (Zombie)'],
            ['Robot', '🤖 Pabrik (Robot)'],
            ['Giant Worm', '🌋 Volcano'],
            ['Military', '🧱 Labirin'],
            ['Shinobi', '❄️ Puncak Es'],
          ].map(([f, a]) => `<span class="dex-boss-chip"><b>${f}</b> → ${a}</span>`).join('');
          const autoBoss = {
            human: 'Arthur the King (Human)',
            plant: 'Yggdrasil Devourer (Plant)',
            zombie: 'The Plague Sovereign (Zombie)',
            robot: 'Chrono Overlord (Robot)',
            volcano: 'Obsidian Magma Wyrm (Worm)',
            labyrinth: 'Titan Dreadnought (Military)',
            ice_peaks: 'Kage Phantom (Shinobi)',
          }[cur.id];
          comboWrap.innerHTML = `
            <div class="dex-section-hdr">🗺️ Efek Terrain 9 Arena (Non-Damage &amp; Hazard)</div>
            <div class="lw-arena-carousel-wrap" style="width:100%;">
              <div class="lw-arena-carousel">
                <button type="button" class="lw-carousel-btn dex-ar-btn" onclick="window._dexArenaIdx=(${curIdx}-1+${ARENA_THEMES.length})%${ARENA_THEMES.length};renderDexContent()" aria-label="Arena sebelumnya">‹</button>
                <div class="dex-arena-hero ar-${cur.id}" style="background-image:linear-gradient(180deg,rgba(15,23,42,0.18) 0%,rgba(15,23,42,0.78) 100%),url('/assets/arenas/${cur.id}.png');">
                  <div class="dex-arena-hero-top">
                    <span class="dex-arena-hero-badge">${icon} ${name}</span>
                    <span class="dex-arena-hero-count">${curIdx + 1}/${ARENA_THEMES.length}</span>
                  </div>
                  <div class="dex-arena-hero-bottom">
                    <div class="lw-ar-dots">${dots}</div>
                  </div>
                </div>
                <button type="button" class="lw-carousel-btn dex-ar-btn" onclick="window._dexArenaIdx=(${curIdx}+1)%${ARENA_THEMES.length};renderDexContent()" aria-label="Arena berikutnya">›</button>
              </div>
              <div class="lw-carousel-effect">
                <span>✨ ${cur.effect || 'Netral'}</span>
                ${autoBoss ? `<span class="lw-carousel-auto">• Arena Boss: ${autoBoss}</span>` : ''}
              </div>
            </div>
            <div class="dex-section-hdr" style="margin-top:10px;">👹 Auto-Arena Saat Co-op Raid Boss</div>
            <div class="dex-boss-map">${bossMap}</div>
            <div class="dex-section-hdr" style="margin-top:10px;">✨ Mekanik Perk Khusus Mob</div>
            <div class="dex-perk-legend">
              <div class="dex-perk-row"><span class="dex-perk-badge perk-ls">🩸 Lifesteal</span> Pulih HP sesuai % damage yang diberikan (cap total 25%).</div>
              <div class="dex-perk-row"><span class="dex-perk-badge perk-pr">➶ Piercing</span> Proyektil menembus 1 target tambahan di belakang (lane sama, 60% DMG).</div>
              <div class="dex-perk-row"><span class="dex-perk-badge perk-kb">💨 Knockback</span> Dorong musuh non-boss mundur (cooldown 2s per target, +25% di Arena Es).</div>
              <div class="dex-perk-row"><span class="dex-perk-badge perk-pr">🌀 Dodge</span> Dasar <b>4%</b> semua mob (lebih tinggi pada mob lincah). Menghindari serangan biasa (0 DMG). <i>Counter:</i> CRIT &amp; Piercing! Tower Shinobi +5%.</div>
              <div class="dex-perk-row"><span class="dex-perk-badge perk-bk">🛡️ Block</span> Dasar <b>5%</b> semua mob (lebih tinggi pada tank/shield). Mengurangi damage <b>-45%</b>.</div>
            </div>
          `;
        }
        return;
      }

      tabsEl.style.display = '';
      tabsEl.innerHTML = facs.map((f) => {
        const active = f.id === dexActiveFaction;
        return `<button type="button" class="dex-fac-tab${active ? ' active' : ''}" onclick="selectDexFaction('${f.id}')">${factionEmblemHtml(f.id, 'sm')}<span>${f.name}</span></button>`;
      }).join('');

      const info = FACTION_PREVIEW_INFO[dexActiveFaction];
      if (sumEl) {
        if (info) {
          sumEl.style.display = 'flex';
          sumEl.innerHTML = `
            ${factionEmblemHtml(dexActiveFaction, 'md')}
            <div style="flex:1;min-width:180px;">
              <div><b style="color:var(--gold);">${info.ultTitle || dexActiveFaction}</b> — ${info.ultDesc || ''}</div>
              <div style="font-size:10.5px;color:#94a3b8;margin-top:2px;">🏷️ Trait: <b>${info.traits || '-'}</b> • ⚔️ Counter: <b>${info.counters || '-'}</b></div>
            </div>
          `;
        } else {
          sumEl.style.display = 'none';
        }
      }

      if (dexSubTab === 'combos') {
        list.style.display = 'none';
        if (comboWrap) {
          comboWrap.style.display = 'flex';
          const guideUrl = `/assets/guides/combo_${dexActiveFaction}.webp?v=20261229j`;
          comboWrap.innerHTML = `
            <img src="${guideUrl}" alt="Panduan Kombinasi ${dexActiveFaction}" class="dex-combo-guide-img" onclick="window.open('${guideUrl}','_blank')" onerror="this.style.display='none';this.nextElementSibling.textContent='Panduan kombinasi visual belum tersedia untuk faksi ini.'" />
            <div class="dex-combo-hint">Ketuk gambar untuk memperbesar • T = Tower (Kol 1–4), W = Walker (Maju)</div>
          `;
        }
        return;
      }

      if (comboWrap) comboWrap.style.display = 'none';
      list.style.display = '';
      const items = mobs
        .filter((m) => m.faction === dexActiveFaction)
        .sort((a, b) => (a.rarity === 'legendary' ? 1 : 0) - (b.rarity === 'legendary' ? 1 : 0) || a.base_cost - b.base_cost);

      list.innerHTML = items.map((m) => {
        const sp = availableSprites[m.id];
        const url = typeof sp === 'string' ? sp : sp?.idle;
        const icon = url ? `<img src="${url}" alt="${m.name}" style="width:42px;height:42px;object-fit:contain;" />` : (MOB_ICONS[m.id] || '⚔️');
        const rangeTxt = m.range_type === 'melee' ? `Melee ${m.min_range}-${m.max_range}` : `${m.range_type} 1-${m.max_range}`;
        const spreadTxt = (m.lane_spread || 0) > 0 ? ` • ↕${m.lane_spread * 2 + 1}L` : '';
        const perks = [];
        if (m.lifesteal_pct > 0) perks.push(`<span class="dex-perk-badge perk-ls">🩸 Lifesteal ${Math.round(m.lifesteal_pct * 100)}%</span>`);
        if (m.piercing > 0) perks.push(`<span class="dex-perk-badge perk-pr">➶ Piercing</span>`);
        if (m.knockback > 0) perks.push(`<span class="dex-perk-badge perk-kb">💨 Knockback ${m.knockback}</span>`);
        if (m.dodge_pct > 0) perks.push(`<span class="dex-perk-badge perk-pr">🌀 Dodge ${Math.round(m.dodge_pct * 100)}%</span>`);
        if (m.block_pct > 0) perks.push(`<span class="dex-perk-badge perk-bk">🛡️ Block ${Math.round(m.block_pct * 100)}%</span>`);
        const perkHtml = perks.length ? `<div class="dex-perk-list">${perks.join('')}</div>` : '';
        return `
          <div class="dex-item faction-${m.faction}${m.rarity === 'legendary' ? ' legendary' : ''}" onclick="openMobInfo('${m.id}')" style="cursor:pointer;">
            <div class="dex-icon">${icon}</div>
            <div class="dex-info">
              <div class="dex-name">${m.name} ${m.rarity === 'legendary' ? '<span style="color:var(--gold)">★</span>' : ''}</div>
              <div class="dex-stats">💰${m.base_cost} • ❤️${m.base_hp} • ⚔️${m.base_damage} • ${rangeTxt}${spreadTxt}</div>
              ${perkHtml}
            </div>
          </div>`;
      }).join('');
    }

    function openDexModal() {
      const ov = document.getElementById('dexOverlay');
      if (!ov) return;
      renderDexContent();
      ov.classList.add('show');
    }

    function closeDexModal() {
      const ov = document.getElementById('dexOverlay');
      if (ov) ov.classList.remove('show');
    }

    function updateDeck() {
      // Always use tower/walker modifier (even while in sell/bomb/ult mode!) so cards stay filtered & priced!
      const mod = modeModifiers[selectedMode] || modeModifiers[lastSpawnMode] || modeModifiers.tower;
      if (!mod) return;
      const myPts = myTeam ? (lastPoints[myTeam] || 0) : 0;
      const myFaction = myTeam ? (teamFactions[myTeam] || 'human') : (teamFactions[1] || 'human');
      const myAliveLegs = myTeam ? (aliveLegendaries[myTeam] || 0) : 0;
      const legMult = myAliveLegs > 0 ? (1 + LEGENDARY_COST_SCALE_PER_ALIVE * myAliveLegs) : 1;

      renderFactionBar();

      for (const m of mobs) {
        const entry = deckButtons.get(m.id);
        if (!entry) continue;
        const visible =
          deckMode === 'faction'
            ? m.faction === myFaction
            : activeFilter === 'all' ||
              (activeFilter === 'legendary' ? m.rarity === 'legendary' : m.faction === activeFilter);
        entry.el.style.display = visible ? '' : 'none';

        const isLeg = m.rarity === 'legendary' || m.tier === 'legendary';
        const cost = Math.round(m.base_cost * mod.cost_multiplier * (isLeg ? legMult : 1));
        const cd = lastCooldowns[m.id] || 0;
        const cantAfford = Boolean(myTeam) && myPts < cost;

        entry.el.classList.toggle('selected', selectedMobId === m.id);
        entry.el.classList.toggle('cooldown', cd > 0);
        entry.el.classList.toggle('cant-afford', cantAfford);
        entry.costEl.textContent = isLeg && myAliveLegs > 0
          ? `💰${cost} (+${Math.round((legMult - 1) * 100)}%)`
          : `💰${cost}`;
        entry.cdEl.textContent = cd > 0 ? `${cd.toFixed(1)}s` : '';
      }
    }

    const unitStateCache = new Map(); // unitId -> { tempState, until, lastUrl, lastUnit }

