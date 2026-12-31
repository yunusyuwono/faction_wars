// Force clear SW caches & HTTP disk cache on reload so mobile always gets the latest update!
async function forceHardReload() {
  try {
    if ('caches' in window) {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
    }
  } catch {}
  try {
    if ('serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((r) => r.unregister()));
    }
  } catch {}
  const url = new URL(window.location.href);
  url.searchParams.set('_v', String(Date.now()));
  window.location.replace(url.toString());
}

// Strip temporary cache-busting query param so URL stays clean after hard reload
(function cleanReloadParam() {
  try {
    const url = new URL(window.location.href);
    if (url.searchParams.has('_v')) {
      url.searchParams.delete('_v');
      window.history.replaceState({}, '', url.toString());
    }
  } catch {}
})();

// Register lightweight PWA Service Worker & capture native Install prompt!
let deferredInstallPrompt = null;
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredInstallPrompt = e;
  const btn = document.getElementById('btnInstallPwa');
  if (btn) btn.classList.add('show');
  document.querySelectorAll('.js-install-pwa').forEach((el) => el.classList.add('show'));
});
window.addEventListener('appinstalled', () => {
  deferredInstallPrompt = null;
  const btn = document.getElementById('btnInstallPwa');
  if (btn) btn.classList.remove('show');
  document.querySelectorAll('.js-install-pwa').forEach((el) => el.classList.remove('show'));
});
async function promptInstallPwa() {
  if (!deferredInstallPrompt) return;
  deferredInstallPrompt.prompt();
  await deferredInstallPrompt.userChoice;
  deferredInstallPrompt = null;
  const btn = document.getElementById('btnInstallPwa');
  if (btn) btn.classList.remove('show');
  document.querySelectorAll('.js-install-pwa').forEach((el) => el.classList.remove('show'));
}

// Animated Splash Screen auto-dismiss (or tap to skip!)
let splashDismissed = false;
function dismissSplashScreen() {
  if (splashDismissed) return;
  splashDismissed = true;
  const el = document.getElementById('splashScreen');
  if (el) {
    el.classList.add('hide');
    setTimeout(() => el.remove(), 480);
  }
  if (typeof unlockAndStartBgm === 'function') unlockAndStartBgm();
}
setTimeout(dismissSplashScreen, 2500);

function showTitleScreen() {
  const ts = document.getElementById('titleScreen');
  const ov = document.getElementById('lobbyOverlay');
  if (ov) ov.classList.remove('show');
  if (ts) ts.classList.add('show');
  if (typeof setBgmTrack === 'function') setBgmTrack('idle');
  refreshPlayerProfileUi();
}

function hideTitleScreen() {
  const ts = document.getElementById('titleScreen');
  if (ts) ts.classList.remove('show');
}

function enterPlayMenuFromTitle() {
  if (typeof unlockAndStartBgm === 'function') unlockAndStartBgm();
  hideTitleScreen();
  showLobbyMain();
}

// Unified Start Game & Waiting Room Lobby Controller
let lobbyModeView = 'main'; // 'main' | 'wait'
let lobbySelectedMode = 'pvp'; // 'pvp' | 'pve' | 'raid'
let pendingJoinRoomCode = null;
let roomPlayerNames = { 1: 'P1', 2: 'P2' };

function getPlayerName() {
  const input = document.getElementById('playerNameInput');
  const val = (input?.value || localStorage.getItem('pl_player_name') || '').trim().slice(0, 14);
  return val;
}

(function initPlayerNameInput() {
  const inputs = [
    document.getElementById('playerNameInput'),
    document.getElementById('titleNameInput'),
  ].filter(Boolean);
  if (!inputs.length) return;
  try {
    const saved = localStorage.getItem('pl_player_name') || '';
    if (saved) inputs.forEach((inp) => { inp.value = saved; });
  } catch {}
  inputs.forEach((inp) => {
    inp.addEventListener('input', () => {
      const val = inp.value.trim().slice(0, 14);
      inputs.forEach((other) => { if (other !== inp) other.value = inp.value; });
      try { localStorage.setItem('pl_player_name', val); } catch {}
    });
  });
})();

function showLobbyMain() {
  hideTitleScreen();
  lobbyModeView = 'main';
  const ov = document.getElementById('lobbyOverlay');
  const mainV = document.getElementById('lobbyMainView');
  const waitV = document.getElementById('lobbyWaitView');
  if (ov) ov.classList.add('show');
  if (mainV) mainV.style.display = 'flex';
  if (waitV) waitV.style.display = 'none';
  setLobbyErr('');
  if (typeof setBgmTrack === 'function') setBgmTrack('idle');
  if (typeof refreshPlayerProfileUi === 'function') refreshPlayerProfileUi();
}

function showLobbyWait() {
  hideTitleScreen();
  lobbyModeView = 'wait';
  setLobbyErr('');
  const ov = document.getElementById('lobbyOverlay');
  const mainV = document.getElementById('lobbyMainView');
  const waitV = document.getElementById('lobbyWaitView');
  if (ov) ov.classList.add('show');
  if (mainV) mainV.style.display = 'none';
  if (waitV) waitV.style.display = 'flex';
  renderLobbyWaitUi();
  refreshLobbyShareUi();
  if (typeof setBgmTrack === 'function') setBgmTrack('idle');
  if (typeof refreshPlayerProfileUi === 'function') refreshPlayerProfileUi();
}

function hideLobby() {
  const ov = document.getElementById('lobbyOverlay');
  if (ov) ov.classList.remove('show');
}

function setLobbyErr(msg) {
  const e1 = document.getElementById('lobbyErrText');
  const e2 = document.getElementById('lwStartErr');
  if (e1) e1.textContent = msg || '';
  if (e2) e2.textContent = msg || '';
}

function lobbyCreateRoom(mode) {
  lobbySelectedMode = mode;
  setLobbyErr('Membuat ruangan...');
  socket.emit('create_lobby', {
    mode,
    playerName: getPlayerName(),
    aiLevel: mode === 'pve' ? (draftSettings.aiLevel || 'normal') : null,
    arena: currentArenaTheme,
  });
}

function lobbyPeekRoom(explicitCode = null) {
  const input = document.getElementById('lobbyJoinInput');
  const code = ((explicitCode !== null ? explicitCode : input?.value) || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
  if (!code) {
    setLobbyErr('Masukkan kode ruangan dulu (contoh: K7PQ).');
    return;
  }
  if (input) input.value = code;
  setLobbyErr('Mengecek ruangan...');
  const prevBox = document.getElementById('lobbyRoomPreview');
  if (prevBox) prevBox.style.display = 'none';
  socket.emit('peek_room', { roomCode: code });
}

function renderRoomPreview(data) {
  const box = document.getElementById('lobbyRoomPreview');
  if (!box) return;
  if (!data || !data.ok) {
    pendingJoinRoomCode = null;
    box.style.display = 'none';
    setLobbyErr(data?.error || 'Ruangan tidak ditemukan.');
    return;
  }
  setLobbyErr('');
  pendingJoinRoomCode = data.roomCode;
  const modeLabel =
    data.gameMode === 'raid'
      ? '🐉 Co-op Boss Raid'
      : data.aiLevel
        ? `🤖 PvE (AI: ${data.aiLevel})`
        : '⚔️ PvP (2 Pemain)';
  const deckLabel = data.deckMode === 'mix' ? '🎲 Mix (36)' : '🎯 1 Faksi (9)';
  const hostName = data.playerNames?.[1] || 'P1';
  const slotP2 = data.playersConnected?.[2] ? 'Penuh (Spectator)' : 'Kosong (P2)';

  box.style.display = 'flex';
  box.innerHTML = `
    <div class="lrp-head">
      <span class="lrp-code">🔑 ${data.roomCode}</span>
      <span class="lrp-status">Host: ${hostName}</span>
    </div>
    <div class="lrp-grid">
      <div><span>Mode:</span> <b>${modeLabel}</b></div>
      <div><span>Arena:</span> <b>${(data.arena || 'general').toUpperCase()}</b></div>
      <div><span>Koin:</span> <b>💰${data.starterPoints}</b></div>
      <div><span>HP:</span> <b>❤️${data.baseMaxHp}</b></div>
      <div><span>Dek:</span> <b>${deckLabel}</b></div>
      <div><span>Slot P2:</span> <b>${slotP2}</b></div>
    </div>
    <div class="lrp-actions">
      <button type="button" class="primary-btn" style="flex:1; font-size:13px; padding:8px 12px;" onclick="lobbyConfirmJoin()">✅ Gabung ke Ruangan Ini</button>
      <button type="button" class="secondary-btn" onclick="lobbyCancelPreview()">Batal</button>
    </div>
  `;
}

function lobbyCancelPreview() {
  pendingJoinRoomCode = null;
  const box = document.getElementById('lobbyRoomPreview');
  if (box) box.style.display = 'none';
  setLobbyErr('');
}

function lobbyConfirmJoin() {
  if (!pendingJoinRoomCode) return;
  setLobbyErr('Bergabung...');
  socket.emit('join_room', {
    roomCode: pendingJoinRoomCode,
    playerName: getPlayerName(),
  });
}

function lobbyJoinByCode() {
  lobbyPeekRoom();
}

function lobbyBackToMain() {
  socket.emit('leave_room');
  pendingJoinRoomCode = null;
  const prevBox = document.getElementById('lobbyRoomPreview');
  if (prevBox) prevBox.style.display = 'none';
  const url = new URL(window.location.href);
  url.searchParams.delete('room');
  window.history.replaceState({}, '', url.toString());
  showLobbyMain();
}

function lobbyStartGame() {
  setLobbyErr('');
  const payload = {
    ...draftSettings,
    gameMode: lobbySelectedMode === 'raid' ? 'raid' : 'pvp',
    aiLevel: lobbySelectedMode === 'pve' ? (draftSettings.aiLevel || 'normal') : null,
    raidBossId: draftSettings.raidBossId || 'boss_human_king_arthur',
  };
  const chosenFaction = myTeam ? (teamFactions[myTeam] || 'human') : (teamFactions[1] || 'human');
  if (myTeam === 1) payload.p1Faction = chosenFaction;
  else if (myTeam === 2) payload.p2Faction = chosenFaction;
  socket.emit('start_game', payload);
}

async function refreshLobbyShareUi() {
  const codeEl = document.getElementById('lwRoomCode');
  const urlEl = document.getElementById('lwShareUrl');
  const qrEl = document.getElementById('lwQrImg');
  if (codeEl) codeEl.textContent = currentRoomCode;
  const shareUrl = await getShareableRoomUrl();
  if (urlEl) urlEl.textContent = shareUrl;
  if (qrEl) {
    qrEl.style.display = 'block';
    qrEl.onerror = () => { qrEl.style.display = 'none'; };
    qrEl.src = `https://api.qrserver.com/v1/create-qr-code/?size=128x128&margin=4&data=${encodeURIComponent(shareUrl)}`;
  }
}

function renderLobbyWaitUi() {
  const codeEl = document.getElementById('lwRoomCode');
  if (codeEl) codeEl.textContent = currentRoomCode;

  if (gameMode === 'raid') lobbySelectedMode = 'raid';
  else if (draftSettings.aiLevel) lobbySelectedMode = 'pve';
  else lobbySelectedMode = 'pvp';

  const myFaction = myTeam ? (teamFactions[myTeam] || 'human') : (teamFactions[1] || 'human');
  const fLabel = document.getElementById('lwFactionLabel');
  if (fLabel) {
    const fObj = (factionsMaster || []).find((x) => x.id === myFaction);
    const fName = fObj?.name || myFaction.charAt(0).toUpperCase() + myFaction.slice(1);
    fLabel.innerHTML = `${typeof factionEmblemHtml === 'function' ? factionEmblemHtml(myFaction, 'sm') : ''} ${fName}`;
  }

  const modeEl = document.getElementById('lwModeOpts');
  if (modeEl) {
    modeEl.innerHTML = '';
    for (const m of [
      { id: 'pvp', label: '⚔️ PvP' },
      { id: 'pve', label: '🤖 PvE' },
      { id: 'raid', label: '🐉 Co-op' },
    ]) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `opt-btn mode-${m.id}` + (lobbySelectedMode === m.id ? ' active' : '');
      b.textContent = m.label;
      b.onclick = () => {
        lobbySelectedMode = m.id;
        if (m.id === 'raid') {
          draftSettings.gameMode = 'raid';
          draftSettings.aiLevel = null;
          socket.emit('set_game_mode', { gameMode: 'raid' });
          socket.emit('set_ai', { aiLevel: null });
        } else if (m.id === 'pve') {
          draftSettings.gameMode = 'pvp';
          draftSettings.aiLevel = draftSettings.aiLevel || 'normal';
          socket.emit('set_game_mode', { gameMode: 'pvp' });
          socket.emit('set_ai', { aiLevel: draftSettings.aiLevel });
        } else {
          draftSettings.gameMode = 'pvp';
          draftSettings.aiLevel = null;
          socket.emit('set_game_mode', { gameMode: 'pvp' });
          socket.emit('set_ai', { aiLevel: null });
        }
        renderLobbyWaitUi();
      };
      modeEl.appendChild(b);
    }
  }

  const aiField = document.getElementById('lwAiField');
  const aiOpts = document.getElementById('lwAiOpts');
  if (aiField && aiOpts) {
    aiField.style.display = lobbySelectedMode === 'pve' ? 'block' : 'none';
    aiOpts.innerHTML = '';
    const levels = (aiLevels && aiLevels.length)
      ? aiLevels
      : [
          { id: 'beginner', label: 'Beginner' },
          { id: 'easy', label: 'Easy' },
          { id: 'normal', label: 'Normal' },
          { id: 'hard', label: 'Hard' },
          { id: 'master', label: 'Master' },
        ];
    for (const lv of levels) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `opt-btn ai-${lv.id}` + (draftSettings.aiLevel === lv.id ? ' active' : '');
      b.textContent = lv.label;
      b.onclick = () => {
        draftSettings.aiLevel = lv.id;
        socket.emit('set_ai', { aiLevel: lv.id });
        renderLobbyWaitUi();
      };
      aiOpts.appendChild(b);
    }
  }

  const bossField = document.getElementById('lwBossField');
  const bossOpts = document.getElementById('lwBossOpts');
  if (bossField && bossOpts) {
    bossField.style.display = lobbySelectedMode === 'raid' ? 'block' : 'none';
    bossOpts.innerHTML = '';
    const bossPool = (Array.isArray(raidBossList) && raidBossList.length)
      ? raidBossList
      : [
          { id: 'boss_human_king_arthur', name: 'Arthur', faction: 'human', maxHp: 12000 },
          { id: 'boss_plant_worldtree_wyrm', name: 'Yggdrasil', faction: 'plant', maxHp: 14000 },
          { id: 'boss_zombie_grave_behemoth', name: 'Plague', faction: 'zombie', maxHp: 13000 },
          { id: 'boss_robot_clockwork_leviathan', name: 'Chrono', faction: 'robot', maxHp: 16000 },
          { id: 'boss_worm_obsidian_magma_wyrm', name: 'Magma Wyrm', faction: 'worm', maxHp: 15500 },
          { id: 'boss_military_titan_dreadnought', name: 'Titan Dreadnought', faction: 'military', maxHp: 15500 },
          { id: 'boss_shinobi_kage_phantom', name: 'Kage Phantom', faction: 'shinobi', maxHp: 13800 },
        ];
    const activeBossId = draftSettings.raidBossId || bossPool[0]?.id || 'boss_human_king_arthur';
    for (const boss of bossPool) {
      const sp = availableSprites?.[boss.id];
      const imgUrl = (typeof sp === 'string' ? sp : sp?.idle) || `/assets/mobs/${boss.id}/idle.png`;
      const hpTxt = `${((boss.maxHp || 12000) / 1000).toFixed((boss.maxHp || 12000) % 1000 ? 1 : 0)}k`;
      const emb = typeof factionEmblemHtml === 'function' ? factionEmblemHtml(boss.faction || 'human', 'sm') : '';
      const tier = Number(boss.difficultyTier || (boss.maxHp >= 15500 ? 3 : boss.maxHp >= 13800 ? 2 : 1));
      const stars = '★'.repeat(Math.max(1, Math.min(3, tier)));
      const rMult = Number(boss.rewardMult || (tier === 3 ? 1.4 : tier === 2 ? 1.2 : 1.0));
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'lw-boss-card' + (activeBossId === boss.id ? ' active' : '');
      b.innerHTML = `
        <span style="font-size:9px;font-weight:800;color:#fde68a;letter-spacing:0.5px;">${stars} ${rMult.toFixed(1)}×</span>
        <img src="${imgUrl}" alt="${boss.name}" loading="lazy" />
        <span class="lw-boss-name">${boss.name}</span>
        <span class="lw-boss-hp">${emb} ❤️${hpTxt}</span>
      `;
      b.onclick = () => {
        draftSettings.raidBossId = boss.id;
        socket.emit('set_raid_boss', { raidBossId: boss.id });
        renderLobbyWaitUi();
      };
      bossOpts.appendChild(b);
    }
  }

  const resOpts = document.getElementById('lwResourceOpts');
  if (resOpts) {
    const BUNDLES = [
      { id: 'hard', title: '⚡ Veteran', coins: 350, hp: 1000, loot: '1.4× Loot', cls: 'b-hard' },
      { id: 'std',  title: '⚖️ Standar', coins: 700, hp: 1500, loot: '1.0× Loot', cls: 'b-std' },
      { id: 'safe', title: '🛡️ Santai',  coins: 1200, hp: 2500, loot: '0.7× Loot', cls: 'b-safe' },
    ];
    resOpts.innerHTML = '';
    for (const bd of BUNDLES) {
      const active = Number(draftSettings.starterPoints) === bd.coins;
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `lw-bundle-card ${bd.cls}` + (active ? ' active' : '');
      b.innerHTML = `
        <div class="lwb-top"><b>${bd.title}</b><span class="lwb-loot">${bd.loot}</span></div>
        <div class="lwb-stats">💰${bd.coins} • ❤️${bd.hp}</div>
      `;
      b.onclick = () => {
        draftSettings.starterPoints = bd.coins;
        draftSettings.baseMaxHp = bd.hp;
        renderLobbyWaitUi();
      };
      resOpts.appendChild(b);
    }
  }

  const dkOpts = document.getElementById('lwDeckOpts');
  if (dkOpts) {
    dkOpts.innerHTML = '';
    for (const opt of [
      { id: 'faction', label: '🎯 1 Faksi' },
      { id: 'mix', label: `🎲 Mix (${mobs.length || 45})` },
    ]) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'opt-btn' + (draftSettings.deckMode === opt.id ? ' active' : '');
      b.textContent = opt.label;
      b.onclick = () => setDeckModeDraft(opt.id);
      dkOpts.appendChild(b);
    }
  }

  const arOpts = document.getElementById('lwArenaOpts');
  if (arOpts && typeof ARENA_THEMES !== 'undefined' && ARENA_THEMES.length) {
    const isRaid = draftSettings.gameMode === 'raid';
    const isPveMode = !isRaid && Boolean(draftSettings.aiLevel);
    const lwBodyEl = document.getElementById('lwBody');
    const lwLeftEl = document.getElementById('lwLeftPanel');
    const lwPartnerLbl = document.getElementById('lwPartnerLabel');
    if (lwLeftEl) lwLeftEl.style.display = isPveMode ? 'none' : '';
    if (lwBodyEl) lwBodyEl.classList.toggle('pve-mode', isPveMode);
    if (lwPartnerLbl) lwPartnerLbl.textContent = isRaid ? 'Partner Co-op' : isPveMode ? 'Lawan AI' : 'Lawan (P2)';
    const BOSS_ARENA_BY_ID = {
      boss_human_king_arthur: 'human',
      boss_plant_worldtree_wyrm: 'plant',
      boss_zombie_grave_behemoth: 'zombie',
      boss_robot_clockwork_leviathan: 'robot',
      boss_worm_obsidian_magma_wyrm: 'volcano',
      boss_military_titan_dreadnought: 'labyrinth',
      boss_shinobi_kage_phantom: 'ice_peaks',
    };
    const effectiveId = isRaid ? (BOSS_ARENA_BY_ID[draftSettings.raidBossId] || currentArenaTheme) : currentArenaTheme;
    const idx = Math.max(0, ARENA_THEMES.findIndex((t) => t.id === effectiveId));
    const cur = ARENA_THEMES[idx];
    const parts = String(cur.label || cur.id).split(' ');
    const icon = parts[0] || '⚔️';
    const name = parts.slice(1).join(' ') || cur.id;
    arOpts.className = 'lw-arena-carousel-wrap';
    if (isRaid) {
      arOpts.innerHTML = `
        <div class="lw-arena-static ar-${cur.id}" style="background-image:linear-gradient(180deg,rgba(15,23,42,0.16) 0%,rgba(15,23,42,0.82) 100%),url('/assets/arenas/${cur.id}.png');">
          <div class="dex-arena-hero-top">
            <span class="dex-arena-hero-badge">${icon} ${name}</span>
            <span class="lw-raid-auto-pill">🔒 Otomatis sesuai Boss Raid</span>
          </div>
        </div>
        <div class="lw-carousel-effect">
          <span>✨ ${cur.effect || 'Netral'}</span>
        </div>
      `;
    } else {
      const dots = ARENA_THEMES.map((t, i) => `<span class="lw-ar-dot${i === idx ? ' active' : ''}" data-idx="${i}"></span>`).join('');
      arOpts.innerHTML = `
        <div class="lw-arena-carousel">
          <button type="button" class="lw-carousel-btn" id="lwArenaPrev" aria-label="Arena sebelumnya">‹</button>
          <div class="lw-carousel-card ar-${cur.id}" style="background-image:linear-gradient(180deg,rgba(15,23,42,0.16) 0%,rgba(15,23,42,0.80) 100%),url('/assets/arenas/${cur.id}.png');background-size:cover;background-position:center;">
            <div class="dex-arena-hero-top" style="width:100%;">
              <span class="dex-arena-hero-badge">${icon} ${name}</span>
              <span class="dex-arena-hero-count">${idx + 1}/${ARENA_THEMES.length}</span>
            </div>
            <div class="dex-arena-hero-bottom" style="width:100%;">
              <div class="lw-ar-dots">${dots}</div>
            </div>
          </div>
          <button type="button" class="lw-carousel-btn" id="lwArenaNext" aria-label="Arena berikutnya">›</button>
        </div>
        <div class="lw-carousel-effect">
          <span>✨ ${cur.effect || 'Netral'}</span>
        </div>
      `;
      const stepArena = (delta) => {
        const nextIdx = (idx + delta + ARENA_THEMES.length) % ARENA_THEMES.length;
        if (typeof applyArenaTheme === 'function') applyArenaTheme(ARENA_THEMES[nextIdx].id, true);
        renderLobbyWaitUi();
      };
      const prevBtn = document.getElementById('lwArenaPrev');
      const nextBtn = document.getElementById('lwArenaNext');
      if (prevBtn) prevBtn.onclick = () => stepArena(-1);
      if (nextBtn) nextBtn.onclick = () => stepArena(1);
      arOpts.querySelectorAll('.lw-ar-dot').forEach((d) => {
        d.onclick = () => {
          if (myTeam === 2) return;
          const ti = Number(d.dataset.idx);
          if (ARENA_THEMES[ti] && typeof applyArenaTheme === 'function') {
            applyArenaTheme(ARENA_THEMES[ti].id, true);
            renderLobbyWaitUi();
          }
        };
      });
    }
  }

  const isHost = myTeam !== 2;
  for (const id of ['lwModeOpts', 'lwAiOpts', 'lwBossOpts', 'lwResourceOpts', 'lwDeckOpts', 'lwArenaOpts']) {
    const el = document.getElementById(id);
    if (!el) continue;
    el.querySelectorAll('button').forEach((btn) => { btn.disabled = !isHost; });
  }
  const startBtn = document.getElementById('btnLobbyStart');
  if (startBtn) {
    startBtn.disabled = !isHost;
    startBtn.textContent = isHost ? '⚔️ MULAI!' : '⏳ Tunggu Host...';
  }
}

async function openLeaderboardModal() {
  const ov = document.getElementById('leaderboardOverlay');
  const box = document.getElementById('leaderboardBody');
  if (!ov || !box) return;
  box.innerHTML = '<div style="padding:12px; color:var(--muted); font-size:12px;">Memuat peringkat...</div>';
  ov.classList.add('show');
  try {
    const res = await fetch('/api/leaderboard');
    const data = await res.json();
    const list = data?.leaderboard || [];
    if (list.length === 0) {
      box.innerHTML = '<div style="padding:14px; color:var(--muted); font-size:12px;">Belum ada skor tersimpan. Isi <b>Nama Kamu</b> di lobby lalu mainkan 1 match!</div>';
      return;
    }
    box.innerHTML = `
      <table class="scorecard-table">
        <thead><tr><th>#</th><th>Pemain</th><th>Rank</th><th>Pt S1</th><th>RP</th></tr></thead>
        <tbody>
          ${list.map((p, idx) => `<tr>
            <td>${idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : idx + 1}</td>
            <td style="text-align:left; font-weight:800;">
              <span style="display:inline-flex; align-items:center; gap:6px;">
                <span class="rank-badge-sprite tier-${p.tier || 'recruit'}" style="width:24px; height:24px; display:inline-block;"></span>
                ${p.name}
              </span>
            </td>
            <td style="font-size:10px; color:#fde68a;">${p.rank || 'Recruit'}</td>
            <td class="p1-col" style="font-weight:800;">${p.seasonPoints ?? 0}</td>
            <td style="color:#93c5fd; font-weight:800;">${p.rp ?? 600}</td>
          </tr>`).join('')}
        </tbody>
      </table>
    `;
  } catch {
    box.innerHTML = '<div style="padding:12px; color:#ff7b72; font-size:12px;">Gagal memuat leaderboard.</div>';
  }
}

function closeLeaderboardModal() {
  const ov = document.getElementById('leaderboardOverlay');
  if (ov) ov.classList.remove('show');
}

const TITLE_LABELS = {
  title_tactician: 'Tactician',
  title_collector: 'Collector',
};

function getNextTierTarget(rp) {
  const milestones = [1000, 1500, 2000, 2500, 3000];
  for (const m of milestones) {
    if (rp < m) return { prev: m === 1000 ? 0 : m - 500, next: m };
  }
  return { prev: 3000, next: 3500 };
}

function applyAccountNameLock(locked) {
  ['playerNameInput', 'titleNameInput'].forEach((id) => {
    const inp = document.getElementById(id);
    if (!inp) return;
    inp.readOnly = Boolean(locked);
    inp.classList.toggle('locked-name', Boolean(locked));
    inp.title = locked ? 'Username terkunci pada akun Google. Klik "✓ Google" lalu Keluar untuk ganti akun.' : '';
  });
}

function syncNameInputs(name) {
  const val = String(name || '');
  ['playerNameInput', 'titleNameInput'].forEach((id) => {
    const inp = document.getElementById(id);
    if (inp) inp.value = val;
  });
  try {
    if (val) localStorage.setItem('pl_player_name', val);
    else localStorage.removeItem('pl_player_name');
  } catch {}
}

function resetProfileCardGuestUi() {
  const rankEl = document.getElementById('tsRankBadge');
  const coinsEl = document.getElementById('tsCoinsBadge');
  const titleEl = document.getElementById('tpcTitle');
  const rpEl = document.getElementById('tpcRp');
  const barEl = document.getElementById('tpcBarFill');
  const badgeEl = document.getElementById('tpcBadgeSprite');
  const mEl = document.getElementById('tpcMatches');
  const stEl = document.getElementById('tpcStreak');
  const spEl = document.getElementById('tpcSeasonPt');
  const pkEl = document.getElementById('tpcPeak');
  if (rankEl) rankEl.textContent = 'Guest';
  if (coinsEl) coinsEl.textContent = '💰0';
  if (titleEl) titleEl.textContent = 'Guest Mode';
  if (rpEl) rpEl.textContent = 'Isi nama / Login';
  if (barEl) barEl.style.width = '0%';
  if (badgeEl) badgeEl.className = 'rank-badge-sprite tier-recruit tpc-badge-lg';
  if (mEl) mEl.textContent = '0';
  if (stEl) stEl.textContent = '0';
  if (spEl) spEl.textContent = '0';
  if (pkEl) pkEl.textContent = '600';
  // Mirror to 1-line Lobby topbar stats
  const lpBadge = document.getElementById('lpBadgeSprite');
  const lpRank = document.getElementById('lpRank');
  const lpRp = document.getElementById('lpRp');
  const lpCoins = document.getElementById('lpCoins');
  const lpM = document.getElementById('lpMatches');
  const lpSt = document.getElementById('lpStreak');
  const lpSp = document.getElementById('lpSeasonPt');
  if (lpBadge) lpBadge.className = 'rank-badge-sprite tier-recruit lp-badge-xs';
  if (lpRank) lpRank.textContent = 'Guest';
  if (lpRp) lpRp.textContent = '600 RP';
  if (lpCoins) lpCoins.textContent = '💰0';
  if (lpM) lpM.textContent = '0';
  if (lpSt) lpSt.textContent = '0';
  if (lpSp) lpSp.textContent = '0';
}

function setSplashProfileVisible(visible) {
  const col = document.getElementById('tsProfileCol');
  if (col) col.style.display = visible ? '' : 'none';
}

async function refreshPlayerProfileUi() {
  const name = getPlayerName();
  const rankEl = document.getElementById('tsRankBadge');
  const coinsEl = document.getElementById('tsCoinsBadge');
  const titleEl = document.getElementById('tpcTitle');
  const rpEl = document.getElementById('tpcRp');
  const barEl = document.getElementById('tpcBarFill');
  const badgeEl = document.getElementById('tpcBadgeSprite');
  const mEl = document.getElementById('tpcMatches');
  const stEl = document.getElementById('tpcStreak');
  const spEl = document.getElementById('tpcSeasonPt');
  const pkEl = document.getElementById('tpcPeak');
  if (!googleUserId) {
    setSplashProfileVisible(false);
    applyAccountNameLock(false);
    if (!name) {
      resetProfileCardGuestUi();
      return null;
    }
  }
  try {
    const query = googleUserId
      ? `id=${encodeURIComponent(googleUserId)}`
      : `name=${encodeURIComponent(name)}`;
    const res = await fetch(`/api/profile?${query}`);
    const data = await res.json();
    const p = data?.profile;
    if (!p) {
      if (googleUserId) {
        // Stale Google UID no longer exists on server — reset cleanly to Guest
        googleUserId = '';
        try { localStorage.removeItem('pl_google_uid'); } catch {}
        setSplashProfileVisible(false);
        applyAccountNameLock(false);
        const btn = document.getElementById('btnGoogleLogin');
        if (btn) {
          btn.textContent = 'G Login';
          btn.classList.remove('linked');
        }
      }
      resetProfileCardGuestUi();
      return null;
    }
    if (p.authType === 'google' && googleUserId) {
      setSplashProfileVisible(true);
      syncNameInputs(p.name);
      applyAccountNameLock(true);
    } else {
      setSplashProfileVisible(false);
      applyAccountNameLock(false);
    }
    if (rankEl) rankEl.textContent = p.rank;
    if (coinsEl) coinsEl.textContent = `💰${p.trialsCoins}`;
    if (badgeEl) badgeEl.className = `rank-badge-sprite tier-${p.tier || 'recruit'} tpc-badge-lg`;
    const eqTitle = p.equipped?.title;
    const prettyTitle = TITLE_LABELS[eqTitle] || eqTitle || 'Grid Cadet';
    if (titleEl) titleEl.textContent = prettyTitle;
    const { prev, next } = getNextTierTarget(p.rp || 0);
    const pct = Math.max(4, Math.min(100, Math.round((((p.rp || 0) - prev) / (next - prev)) * 100)));
    if (rpEl) rpEl.textContent = `${p.rp} / ${next} RP`;
    if (barEl) barEl.style.width = `${pct}%`;
    if (mEl) mEl.textContent = String(p.seasonMatches || 0);
    if (stEl) stEl.textContent = String(p.winStreak || 0);
    if (spEl) spEl.textContent = String(p.seasonPoints || 0);
    if (pkEl) pkEl.textContent = String(p.peakRp || p.rp || 0);
    // Sync 1-line Lobby topbar stats
    const lpBadge = document.getElementById('lpBadgeSprite');
    const lpRank = document.getElementById('lpRank');
    const lpRp = document.getElementById('lpRp');
    const lpCoins = document.getElementById('lpCoins');
    const lpM = document.getElementById('lpMatches');
    const lpSt = document.getElementById('lpStreak');
    const lpSp = document.getElementById('lpSeasonPt');
    if (lpBadge) lpBadge.className = `rank-badge-sprite tier-${p.tier || 'recruit'} lp-badge-xs`;
    if (lpRank) lpRank.textContent = p.rank;
    if (lpRp) lpRp.textContent = `${p.rp}/${next} RP`;
    if (lpCoins) lpCoins.textContent = `💰${p.trialsCoins}`;
    if (lpM) lpM.textContent = String(p.seasonMatches || 0);
    if (lpSt) lpSt.textContent = String(p.winStreak || 0);
    if (lpSp) lpSp.textContent = String(p.seasonPoints || 0);
    if (p.authType === 'google' && p.usernameSet === false) {
      openUsernameSetupModal(p.name);
    }
    return p;
  } catch {
    return null;
  }
}

let selectedShopPreviewId = null;
let cachedShopCatalog = [];
let cachedShopProfile = null;
let shopSearchQuery = '';
let shopCurrencyFilter = 'all'; // 'all' | 'faction' | 'coin' | 'idr' | 'rank'
let shopFactionFilter = 'all';  // 'all' | 'plant' | 'zombie' | 'human' | 'robot' | 'worm'
let shopSortBy = 'popular';     // 'popular' | 'price_asc' | 'price_desc'
let shopActiveTab = 'store';    // 'store' | 'collection'
let lastQrisIntent = null;

const FREE_FACTIONS_CLIENT = ['human', 'plant', 'zombie', 'robot'];
function isClientFactionUnlocked(factionId) {
  const fid = String(factionId || '').trim().toLowerCase();
  if (!fid || FREE_FACTIONS_CLIENT.includes(fid)) return true;
  const list = cachedShopProfile?.unlockedFactions || FREE_FACTIONS_CLIENT;
  if (list.includes(fid)) return true;
  // If no unlock item exists in catalog for this custom faction, leave it open
  const hasGate = (cachedShopCatalog || []).some((c) => c.unlockFaction === fid);
  if (!hasGate && ['worm', 'shinobi', 'military', 'pirate'].includes(fid)) return false;
  return !hasGate;
}
function setShopActiveTab(tab) {
  shopActiveTab = tab === 'collection' ? 'collection' : 'store';
  selectedShopPreviewId = null;
  lastQrisIntent = null;
  renderShopModalContent();
}
async function openShopToFaction(factionId) {
  shopActiveTab = 'store';
  shopCurrencyFilter = 'faction';
  shopFactionFilter = 'all';
  selectedShopPreviewId = `faction_${factionId}`;
  await openShopModal();
}

const TIER_ORDER_LIST = ['recruit', 'scout', 'vanguard', 'commander', 'warlord', 'sovereign'];
function isShopTierUnlocked(playerTier, reqTier) {
  if (!reqTier) return true;
  return TIER_ORDER_LIST.indexOf(playerTier || 'recruit') >= TIER_ORDER_LIST.indexOf(reqTier);
}

function formatRupiah(n) {
  return `Rp${Number(n || 0).toLocaleString('id-ID')}`;
}

function formatShopPrice(item) {
  return item.currency === 'idr' ? formatRupiah(item.price) : `💰${item.price}`;
}

function buildCosmeticPreviewMarkup(item, prof) {
  const playerName = prof?.name || getPlayerName() || 'Pemain';
  const tier = prof?.tier || 'recruit';
  if (item.id === 'frame_wood' || item.id === 'rank_scout_compass') {
    const showTier = item.requiredTier || tier;
    return `<div class="sp-avatar-frame frame-wood"><div class="rank-badge-sprite tier-${showTier}" style="width:52px;height:52px;"></div></div><div class="sp-cap">${playerName} • ${item.name}</div>`;
  }
  if (item.id === 'frame_stone' || item.id === 'rank_vanguard_bulwark') {
    const showTier = item.requiredTier || tier;
    return `<div class="sp-avatar-frame frame-stone"><div class="rank-badge-sprite tier-${showTier}" style="width:52px;height:52px;"></div></div><div class="sp-cap">${playerName} • ${item.name}</div>`;
  }
  if (item.category === 'faction') {
    const fId = item.unlockFaction || item.faction;
    const emblem = typeof factionEmblemHtml === 'function'
      ? factionEmblemHtml(fId, 'lg')
      : `<span class="faction-emblem-sprite fac-${fId} fs-emblem-lg"></span>`;
    const sampleMob = {
      worm: '/assets/mobs/worm_dread_tunneler/idle.png',
      shinobi: '/assets/mobs/shinobi_shadow_ronin/idle.png',
      military: '/assets/mobs/military_aegis_sniper/idle.png',
      pirate: '/assets/mobs/pirate_dread_captain/idle.png',
      human: '/assets/mobs/human_knight/idle.png',
      plant: '/assets/mobs/plant_elder_titan/idle.png',
      robot: '/assets/mobs/robot_omega/idle.png',
      zombie: '/assets/mobs/zombie_dread_lord/idle.png',
    }[fId] || '';
    return `<div class="sp-banner banner-${fId}">${emblem}${sampleMob ? `<img src="${sampleMob}" alt="${item.name}" />` : ''}<div><b>${item.name}</b><span>Buka permanen semua mob, ulti &amp; kombinasi faksi ini!</span></div></div>`;
  }
  if (item.faction === 'worm' || item.id === 'banner_worm') {
    return `<div class="sp-banner banner-worm"><span class="faction-emblem-sprite fac-worm fs-emblem-lg"></span><img src="/assets/mobs/worm_dread_tunneler/idle.png" alt="Worm" /><div><b>${playerName}</b><span>${item.name}</span></div></div>`;
  }
  if (item.faction === 'human' || item.id === 'banner_human') {
    return `<div class="sp-banner banner-human"><span class="faction-emblem-sprite fac-human fs-emblem-lg"></span><img src="/assets/mobs/human_knight/idle.png" alt="Human" /><div><b>${playerName}</b><span>${item.name}</span></div></div>`;
  }
  if (item.faction === 'plant') {
    return `<div class="sp-banner banner-plant"><span class="faction-emblem-sprite fac-plant fs-emblem-lg"></span><img src="/assets/mobs/plant_elder_titan/idle.png" alt="Plant" /><div><b>${playerName}</b><span>${item.name}</span></div></div>`;
  }
  if (item.faction === 'robot') {
    return `<div class="sp-banner banner-robot"><span class="faction-emblem-sprite fac-robot fs-emblem-lg"></span><img src="/assets/mobs/robot_omega/idle.png" alt="Robot" /><div><b>${playerName}</b><span>${item.name}</span></div></div>`;
  }
  if (item.faction === 'zombie') {
    return `<div class="sp-banner banner-zombie"><span class="faction-emblem-sprite fac-zombie fs-emblem-lg"></span><img src="/assets/mobs/zombie_dread_lord/idle.png" alt="Zombie" /><div><b>${playerName}</b><span>${item.name}</span></div></div>`;
  }
  if (item.id === 'emote_wave') {
    return `<div class="sp-emote-bubble">👋</div><div class="sp-cap">Animasi sapaan di arena &amp; lobby</div>`;
  }
  if (item.id === 'emote_shock') {
    return `<div class="sp-emote-bubble">😱</div><div class="sp-cap">Ekspresi kaget saat kena crit/ulti!</div>`;
  }
  if (item.category === 'title') {
    return `<div class="sp-title-pill">★ ${item.name}</div><div class="sp-cap">Tampil di kartu profil: <b>${playerName}</b></div>`;
  }
  if (item.category === 'tile_border') {
    return `<div class="sp-tile-grid">${'<span></span>'.repeat(9)}</div><div class="sp-cap">${item.name} — grid arena 5×20</div>`;
  }
  return `<div class="sp-bundle"><span>👋</span><img src="/assets/mobs/human_valkyrie/idle.png" alt="Bundle" /><div class="sp-title-pill">★ ${item.name}</div></div><div class="sp-cap">1 Banner + 1 Emote + 1 Title Koleksi</div>`;
}

function previewShopItem(itemId) {
  selectedShopPreviewId = itemId;
  lastQrisIntent = null;
  renderShopModalContent();
}

function setShopCurrencyFilter(val) {
  shopCurrencyFilter = val;
  renderShopModalContent();
}

function setShopFactionFilter(val) {
  shopFactionFilter = val;
  renderShopModalContent();
}

function setShopSort(val) {
  shopSortBy = val;
  renderShopModalContent();
}

function setShopSearch(val) {
  shopSearchQuery = String(val || '');
  renderShopModalContent();
  const inp = document.getElementById('shopSearchInput');
  if (inp) {
    inp.focus();
    inp.setSelectionRange(inp.value.length, inp.value.length);
  }
}

function downloadQrisImage(orderId, src) {
  if (!src) return;
  const filename = `QRIS_${orderId || 'PocketLegions'}.png`;
  const a = document.createElement('a');
  a.href = src;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

function showGameAlert({ variant = 'success', icon = '🏆', title = 'Berhasil!', itemName = '', orderId = '', message = '', btnLabel = 'OKE' } = {}) {
  const prev = document.getElementById('plGameAlert');
  if (prev) prev.remove();
  const wrap = document.createElement('div');
  wrap.id = 'plGameAlert';
  wrap.className = 'pl-game-alert-backdrop';
  const itemBlock = (itemName || orderId)
    ? `<div class="pl-ga-item">
        ${itemName ? `<div class="pl-ga-item-name">✨ ${itemName}</div>` : ''}
        ${orderId ? `<div class="pl-ga-order">${orderId}</div>` : ''}
      </div>`
    : '';
  wrap.innerHTML = `
    <div class="pl-game-alert-card ${variant}" role="dialog" aria-modal="true">
      <div class="pl-ga-aura"></div>
      <div class="pl-ga-badge">${icon}</div>
      <h3 class="pl-ga-title">${title}</h3>
      ${itemBlock}
      <p class="pl-ga-msg">${message}</p>
      <button type="button" class="pl-ga-btn" id="plGameAlertClose">${btnLabel}</button>
    </div>
  `;
  const close = () => wrap.remove();
  wrap.addEventListener('click', (e) => { if (e.target === wrap) close(); });
  document.body.appendChild(wrap);
  document.getElementById('plGameAlertClose')?.addEventListener('click', close);
  if (variant === 'success' && typeof playSfx === 'function') {
    try { playSfx('win'); } catch {}
  }
}

let _qrisPollTimer = null;
async function checkQrisPaymentStatus(orderId, manual = false) {
  if (!orderId) return;
  try {
    const res = await fetch(`/api/shop/qris-status?orderId=${encodeURIComponent(orderId)}`);
    const data = await res.json();
    if (data.status === 'paid') {
      if (_qrisPollTimer) { clearInterval(_qrisPollTimer); _qrisPollTimer = null; }
      const itemLabel = data.itemName || lastQrisIntent?.itemName || 'Item Eksklusif';
      lastQrisIntent = {
        ...(lastQrisIntent || {}),
        status: 'paid',
        note: `✅ Pembayaran dikonfirmasi! ${itemLabel} sudah terbuka dan siap dipakai.`,
      };
      if (typeof showErr === 'function') showErr(`✅ Pembayaran QRIS berhasil! ${itemLabel} terbuka.`);
      await refreshPlayerProfileUi();
      renderShopModalContent();
      showGameAlert({
        variant: 'success',
        icon: '🎉',
        title: 'Item Terbuka!',
        itemName: itemLabel,
        orderId,
        message: 'Pembayaran QRIS berhasil dikonfirmasi! Item sudah aktif di akunmu dan siap langsung dipasang di Toko.',
        btnLabel: '⚔️ Mantap, Tutup',
      });
      return;
    }
    if (data.status === 'expired') {
      if (_qrisPollTimer) { clearInterval(_qrisPollTimer); _qrisPollTimer = null; }
      lastQrisIntent = {
        ...(lastQrisIntent || {}),
        status: 'expired',
        note: '⏰ QRIS sudah kedaluwarsa. Silakan buat order baru.',
      };
      renderShopModalContent();
      if (manual) {
        showGameAlert({
          variant: 'error',
          icon: '⏰',
          title: 'QRIS Kedaluwarsa',
          orderId,
          message: 'Waktu pembayaran sudah habis. Klik tombol Bayar QRIS untuk membuat kode QR baru.',
          btnLabel: 'Mengerti',
        });
      }
      return;
    }
    if (manual) {
      if (data.status === 'not_found') {
        showGameAlert({
          variant: 'error',
          icon: '⚠️',
          title: 'Order Tidak Ditemukan',
          orderId,
          message: 'Order ini belum tercatat di server. Jika sudah transfer, hubungi admin dengan menyertakan kode order di atas.',
          btnLabel: 'Tutup',
        });
      } else {
        lastQrisIntent = {
          ...(lastQrisIntent || {}),
          note: '⏳ Pembayaran belum terkonfirmasi di TemanQRIS. Jika baru saja transfer, tunggu beberapa detik lalu cek lagi.',
        };
        renderShopModalContent();
        showGameAlert({
          variant: 'pending',
          icon: '⏳',
          title: 'Menunggu Konfirmasi',
          orderId,
          message: 'Pembayaran belum terdeteksi. Pastikan nominal transfer tepat sesuai total + kode unik, lalu tunggu beberapa detik.',
          btnLabel: 'Cek Nanti',
        });
      }
    }
  } catch (err) {
    if (manual) {
      showGameAlert({
        variant: 'error',
        icon: '📡',
        title: 'Koneksi Terganggu',
        message: 'Gagal mengecek status pembayaran ke server. Coba lagi sebentar.',
        btnLabel: 'Tutup',
      });
    }
  }
}

async function startQrisCheckout(itemId) {
  const name = getPlayerName();
  if (!googleUserId && !name) return;
  try {
    const res = await fetch('/api/shop/qris-intent', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId: googleUserId || '', name, itemId }),
    });
    const data = await res.json();
    if (!data.ok) {
      if (typeof showErr === 'function') showErr(data.error || 'Gagal membuat order QRIS.');
      return;
    }
    lastQrisIntent = data;
    renderShopModalContent();
    if (data.orderId && data.status === 'awaiting_payment') {
      if (_qrisPollTimer) clearInterval(_qrisPollTimer);
      _qrisPollTimer = setInterval(() => checkQrisPaymentStatus(data.orderId), 4000);
    }
  } catch {}
}

function getFilteredShopItems() {
  const q = shopSearchQuery.trim().toLowerCase();
  const owned = new Set(cachedShopProfile?.ownedCosmetics || []);
  const list = (cachedShopCatalog || []).filter((c) => {
    const isOwned = owned.has(c.id);
    if (shopActiveTab === 'collection' && !isOwned) return false;
    if (shopActiveTab === 'store' && isOwned) return false;
    if (shopCurrencyFilter === 'faction' && c.category !== 'faction') return false;
    if (shopCurrencyFilter === 'coin' && c.currency !== 'coin') return false;
    if (shopCurrencyFilter === 'idr' && c.currency !== 'idr') return false;
    if (shopCurrencyFilter === 'rank' && !c.requiredTier) return false;
    if (shopFactionFilter !== 'all' && c.faction !== shopFactionFilter) return false;
    if (q) {
      const hay = `${c.name} ${c.category} ${c.faction} ${c.requiredTier || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
  const normPrice = (it) => (it.currency === 'idr' ? it.price : it.price * 5);
  if (shopSortBy === 'price_asc') list.sort((a, b) => normPrice(a) - normPrice(b));
  else if (shopSortBy === 'price_desc') list.sort((a, b) => normPrice(b) - normPrice(a));
  else list.sort((a, b) => (b.popularity || 0) - (a.popularity || 0));
  return list;
}

function renderShopModalContent() {
  const box = document.getElementById('shopBody');
  if (!box) return;
  const name = getPlayerName();
  const prof = cachedShopProfile;
  const playerTier = prof?.tier || 'recruit';
  const filtered = getFilteredShopItems();
  const owned = new Set(prof?.ownedCosmetics || []);
  const equipped = prof?.equipped || {};

  const tierStrip = TIER_ORDER_LIST
    .map((t) => `<div class="tier-showcase-item${playerTier === t ? ' active' : ''}">
      <div class="rank-badge-sprite tier-${t} tier-badge-md"></div>
      <span>${t.charAt(0).toUpperCase() + t.slice(1)}</span>
    </div>`).join('');

  const headerHtml = prof
    ? `<div class="shop-summary shop-summary-hero">
        <div class="rank-badge-sprite tier-${playerTier} shop-badge-xl"></div>
        <div style="flex:1; min-width:0; display:flex; flex-direction:column; gap:3px; text-align:left;">
          <div><b>${prof.name}</b> • <span style="color:var(--gold)">${prof.rank}</span> (${prof.rp} RP)</div>
          <div>Season ${prof.seasonId}: <b>${prof.seasonPoints} pt</b> • <b>💰${prof.trialsCoins}</b> Koin Trials</div>
          <div style="font-size:10px; color:var(--muted);">Equal-Footing PvP: semua item murni kosmetik (tanpa bonus stat).</div>
        </div>
      </div>
      <div class="tier-showcase-row">${tierStrip}</div>`
    : `<div class="shop-summary">Isi <b>Nama Kamu</b> di Beranda dulu untuk melihat Rank, RP, dan membeli kosmetik.</div><div class="tier-showcase-row">${tierStrip}</div>`;

  const ownedCount = (cachedShopCatalog || []).filter((c) => owned.has(c.id)).length;
  const totalCount = (cachedShopCatalog || []).length;
  const unlockedFacs = prof?.unlockedFactions || FREE_FACTIONS_CLIENT;

  const tabBarHtml = `
    <div class="shop-main-tabs">
      <button type="button" class="shop-main-tab${shopActiveTab === 'store' ? ' active' : ''}" onclick="setShopActiveTab('store')">🛒 Toko <span class="smt-count">${Math.max(0, totalCount - ownedCount)}</span></button>
      <button type="button" class="shop-main-tab${shopActiveTab === 'collection' ? ' active' : ''}" onclick="setShopActiveTab('collection')">🎒 Koleksi <span class="smt-count">${ownedCount}/${totalCount}</span></button>
    </div>
  `;

  const unlockedFactionStrip = shopActiveTab === 'collection'
    ? `<div class="col-factions-box">
        <div class="col-factions-head">🎭 Faksi Terbuka (${unlockedFacs.length})</div>
        <div class="col-factions-row">
          ${unlockedFacs.map((fid) => `<span class="col-fac-chip">${typeof factionEmblemHtml === 'function' ? factionEmblemHtml(fid, 'sm') : ''}<b>${fid.toUpperCase()}</b></span>`).join('')}
        </div>
      </div>`
    : '';

  const filterBarHtml = `
    ${tabBarHtml}
    ${unlockedFactionStrip}
    <div class="shop-toolbar">
      <input id="shopSearchInput" class="shop-search" type="text" placeholder="🔍 Cari item, faksi, rank..." value="${shopSearchQuery.replace(/"/g, '&quot;')}" oninput="setShopSearch(this.value)" />
      <select class="shop-sort" onchange="setShopSort(this.value)">
        <option value="popular"${shopSortBy === 'popular' ? ' selected' : ''}>🔥 Paling Laris</option>
        <option value="price_asc"${shopSortBy === 'price_asc' ? ' selected' : ''}>↑ Murah → Tinggi</option>
        <option value="price_desc"${shopSortBy === 'price_desc' ? ' selected' : ''}>↓ Tinggi → Murah</option>
      </select>
    </div>
    <div class="shop-filter-row">
      ${[
        ['all', 'Semua'],
        ['faction', '🎭 Faksi'],
        ['coin', '💰 Koin'],
        ['idr', '💳 QRIS (Rp)'],
        ['rank', '🔒 Rank'],
      ].map(([id, lbl]) => `<button type="button" class="shop-pill${shopCurrencyFilter === id ? ' active' : ''}" onclick="setShopCurrencyFilter('${id}')">${lbl}</button>`).join('')}
      <span class="shop-sep">|</span>
      ${[
        ['all', 'Semua Faksi'],
        ...(factionsMaster && factionsMaster.length
          ? factionsMaster.map((f) => [f.id, typeof factionEmblemHtml === 'function' ? factionEmblemHtml(f.id, 'sm') : (f.icon || f.name)])
          : [
              ['plant', '<span class="faction-emblem-sprite fac-plant fs-emblem-sm"></span>'],
              ['zombie', '<span class="faction-emblem-sprite fac-zombie fs-emblem-sm"></span>'],
              ['human', '<span class="faction-emblem-sprite fac-human fs-emblem-sm"></span>'],
              ['robot', '<span class="faction-emblem-sprite fac-robot fs-emblem-sm"></span>'],
              ['worm', '<span class="faction-emblem-sprite fac-worm fs-emblem-sm"></span>'],
            ]),
      ].map(([id, lbl]) => `<button type="button" class="shop-pill${shopFactionFilter === id ? ' active' : ''}" onclick="setShopFactionFilter('${id}')">${lbl}</button>`).join('')}
    </div>
  `;

  const previewItem = (cachedShopCatalog || []).find((c) => c.id === selectedShopPreviewId) || filtered[0] || null;
  let previewHtml = '';
  if (previewItem) {
    const isOwned = owned.has(previewItem.id);
    const isEq = equipped[previewItem.category] === previewItem.id;
    const unlocked = isShopTierUnlocked(playerTier, previewItem.requiredTier);
    const actionBtn = !name
      ? `<button type="button" class="secondary-btn" disabled style="font-size:12px; padding:6px 12px;">Isi Nama / Login Dulu</button>`
      : (isOwned && previewItem.category === 'faction')
        ? `<button type="button" class="secondary-btn" disabled style="font-size:12px; padding:6px 12px; border-color:#4ade80; color:#4ade80;">✅ Faksi Sudah Terbuka</button>`
        : isEq
          ? `<button type="button" class="secondary-btn" disabled style="font-size:12px; padding:6px 12px; border-color:var(--gold); color:var(--gold);">✓ Sedang Dipakai</button>`
          : isOwned
            ? `<button type="button" class="primary-btn" style="font-size:12px; padding:6px 14px;" onclick="equipShopItem('${previewItem.id}')">Pakai Sekarang</button>`
            : !unlocked
              ? `<button type="button" class="secondary-btn" disabled style="font-size:12px; padding:6px 12px; border-color:#f59e0b; color:#fde68a;">🔒 Butuh Rank ${previewItem.requiredTier.toUpperCase()} (Hanya Preview)</button>`
              : previewItem.currency === 'idr'
                ? `<button type="button" class="qris-btn" onclick="startQrisCheckout('${previewItem.id}')">💳 Bayar QRIS ${formatRupiah(previewItem.price)}</button>`
                : `<button type="button" class="primary-btn" style="font-size:12px; padding:6px 14px;" onclick="buyShopItem('${previewItem.id}')">Beli 💰${previewItem.price}</button>`;

    const qrisBox = lastQrisIntent && lastQrisIntent.itemId === previewItem.id
      ? `<div class="qris-checkout-box">
          <div><b>Order QRIS:</b> <code>${lastQrisIntent.orderId}</code> • <b>${formatRupiah(lastQrisIntent.amountIdr)}</b> ${lastQrisIntent.status === 'paid' ? '<span style="color:#4ade80;font-weight:800;">✅ LUNAS</span>' : ''}</div>
          ${lastQrisIntent.uniqueCode ? `<div style="font-size:10.5px;color:#fde68a;margin-top:2px;">⚠️ Bayar tepat <b>${formatRupiah(lastQrisIntent.amountIdr)}</b> (termasuk kode unik +${lastQrisIntent.uniqueCode})</div>` : ''}
          ${lastQrisIntent.qrImageUrl ? `<div style="text-align:center;margin:8px 0;"><img src="${lastQrisIntent.qrImageUrl}" alt="QRIS ${lastQrisIntent.orderId}" style="width:210px;max-width:80%;border-radius:12px;background:#fff;padding:8px;box-shadow:0 6px 18px rgba(0,0,0,0.45);" /></div>` : ''}
          <div style="display:flex;gap:6px;flex-wrap:wrap;justify-content:center;margin:6px 0;">
            ${lastQrisIntent.qrImageUrl ? `<button type="button" class="primary-btn" style="font-size:11.5px;padding:6px 12px;" onclick="downloadQrisImage('${lastQrisIntent.orderId}', lastQrisIntent.qrImageUrl)">⬇️ Download QRIS</button>` : ''}
            ${lastQrisIntent.paymentUrl ? `<a class="qris-btn" href="${lastQrisIntent.paymentUrl}" target="_blank" rel="noopener" style="text-decoration:none;display:inline-flex;align-items:center;">🔗 Buka Halaman Bayar</a>` : ''}
            ${lastQrisIntent.status !== 'paid' ? `<button type="button" class="secondary-btn" style="font-size:11.5px;padding:6px 12px;" onclick="checkQrisPaymentStatus('${lastQrisIntent.orderId}', true)">🔄 Cek Status</button>` : ''}
          </div>
          <div style="font-size:10px; color:var(--muted);">${lastQrisIntent.note}</div>
        </div>`
      : '';

    previewHtml = `
      <div class="shop-preview-card">
        <div class="sp-head">
          <span>👁️ Preview: <b>${previewItem.name}</b>${previewItem.requiredTier ? ` <span class="sp-lock-tag">🔒 ${previewItem.requiredTier}</span>` : ''}</span>
          <span class="sp-cat">${previewItem.category.replace('_', ' ')} • ${previewItem.faction}</span>
        </div>
        <div class="sp-stage">${buildCosmeticPreviewMarkup(previewItem, prof)}</div>
        <div class="sp-actions">${actionBtn}</div>
        ${qrisBox}
      </div>
    `;
  }

  const gridHtml = filtered.length
    ? filtered.map((c) => {
        const isOwned = owned.has(c.id);
        const isEq = equipped[c.category] === c.id;
        const unlocked = isShopTierUnlocked(playerTier, c.requiredTier);
        const isSel = previewItem && previewItem.id === c.id;
        const badge = isEq
          ? `<span class="si-badge eq">Dipakai</span>`
          : isOwned
            ? `<span class="si-badge own">Dimiliki</span>`
            : !unlocked
              ? `<span class="si-badge lock">🔒 ${c.requiredTier}</span>`
              : c.currency === 'idr'
                ? `<span class="si-badge qris">${formatRupiah(c.price)}</span>`
                : `<span class="si-badge price">💰${c.price}</span>`;
        return `<div class="shop-item${isSel ? ' active' : ''}${!unlocked ? ' locked' : ''}" onclick="previewShopItem('${c.id}')" style="cursor:pointer;">
          <div style="min-width:0; text-align:left;">
            <div style="font-size:12px; font-weight:800;">${c.name}</div>
            <div style="font-size:10px; color:var(--muted); text-transform:capitalize;">${c.category.replace('_', ' ')} • ${c.faction} • 🔥${c.popularity}</div>
          </div>
          ${badge}
        </div>`;
      }).join('')
    : `<div style="grid-column:1/-1; padding:16px; color:var(--muted); font-size:12px;">Tidak ada item yang cocok dengan filter / pencarian.</div>`;

  box.innerHTML = `${headerHtml}${filterBarHtml}${previewHtml}<div class="shop-grid">${gridHtml}</div>`;
}

async function openShopModal() {
  const ov = document.getElementById('shopOverlay');
  const box = document.getElementById('shopBody');
  if (!ov || !box) return;
  box.innerHTML = '<div style="padding:12px; color:var(--muted); font-size:12px;">Memuat toko kosmetik &amp; rank...</div>';
  ov.classList.add('show');
  try {
    const [catRes, prof] = await Promise.all([
      fetch('/api/catalog').then((r) => r.json()),
      refreshPlayerProfileUi(),
    ]);
    cachedShopCatalog = catRes?.cosmetics || [];
    cachedShopProfile = prof;
    if (!selectedShopPreviewId && cachedShopCatalog.length) {
      selectedShopPreviewId = cachedShopCatalog[0].id;
    }
    renderShopModalContent();
  } catch {
    box.innerHTML = '<div style="padding:12px; color:#ff7b72; font-size:12px;">Gagal memuat toko.</div>';
  }
}

async function buyShopItem(itemId) {
  const name = getPlayerName();
  if (!googleUserId && !name) return;
  try {
    const res = await fetch('/api/shop/buy', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId: googleUserId || '', name, itemId }),
    });
    const data = await res.json();
    if (!data.ok) {
      if (typeof showErr === 'function') showErr(data.error || 'Gagal membeli item.');
    } else if (data.item) {
      showGameAlert({
        variant: 'success',
        icon: data.item.category === 'faction' ? '🎭' : '🎉',
        title: data.item.category === 'faction' ? 'Faksi Terbuka!' : 'Item Terbeli!',
        itemName: data.item.name,
        message: data.item.category === 'faction'
          ? 'Faksi baru sudah permanen terbuka! Pilih langsung saat masuk Lobby.'
          : 'Item sudah masuk ke tab 🎒 Koleksi dan siap dipasang.',
        btnLabel: '⚔️ Mantap!',
      });
    }
    await openShopModal();
    if (typeof renderPreMatchFactionCards === 'function') renderPreMatchFactionCards();
  } catch {}
}

async function equipShopItem(itemId) {
  const name = getPlayerName();
  if (!googleUserId && !name) return;
  try {
    await fetch('/api/shop/equip', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId: googleUserId || '', name, itemId }),
    });
    openShopModal();
  } catch {}
}

function closeShopModal() {
  const ov = document.getElementById('shopOverlay');
  if (ov) ov.classList.remove('show');
}

// === Google-Bound Account Sign-In (GIS One Tap / Popup) ===
let googleClientId = '';
let googleUserId = localStorage.getItem('pl_google_uid') || '';
let gisInitialized = false;

(async function initGoogleAuthConfig() {
  try {
    const res = await fetch('/api/auth/config');
    const data = await res.json();
    googleClientId = data?.googleClientId || '';
    const btn = document.getElementById('btnGoogleLogin');
    if (btn && googleClientId) {
      btn.style.display = 'inline-flex';
      if (googleUserId) {
        btn.textContent = '✓ Google';
        btn.classList.add('linked');
      }
    }
  } catch {}
})();

function loadGisScript() {
  return new Promise((resolve) => {
    if (window.google?.accounts?.id) return resolve(true);
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.defer = true;
    s.onload = () => resolve(true);
    s.onerror = () => resolve(false);
    document.head.appendChild(s);
  });
}

async function handleGoogleCredentialResponse(resp) {
  if (!resp?.credential) return;
  try {
    // Only pass guestName when user was truly playing as Guest (never leak a previous Google account!)
    const prevWasGoogle = Boolean(googleUserId);
    const r = await fetch('/api/auth/google', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        idToken: resp.credential,
        guestName: prevWasGoogle ? '' : getPlayerName(),
      }),
    });
    const data = await r.json();
    if (!data?.ok || !data.profile) {
      setGoogleLoginStatus(data?.error || 'Login Google gagal.', 'err');
      if (typeof showErr === 'function') showErr(data?.error || 'Login Google gagal.');
      return;
    }
    googleUserId = data.profile.userId;
    cachedShopProfile = null;
    localStorage.setItem('pl_google_uid', googleUserId);
    syncNameInputs(data.profile.name);
    applyAccountNameLock(true);
    const btn = document.getElementById('btnGoogleLogin');
    if (btn) {
      btn.textContent = '✓ Google';
      btn.classList.add('linked');
    }
    closeGoogleLoginModal();
    await refreshPlayerProfileUi();
    if (data.needsUsername || data.isNew || data.profile.usernameSet === false) {
      openUsernameSetupModal(data.profile.name);
    } else if (typeof showErr === 'function') {
      showErr(`Login berhasil sebagai ${data.profile.name}!`);
    }
  } catch {
    setGoogleLoginStatus('Gagal menghubungkan akun Google.', 'err');
    if (typeof showErr === 'function') showErr('Gagal menghubungkan akun Google.');
  }
}

let usernameCheckTimer = null;
function setUsernameSetupStatus(text, cls = '') {
  const el = document.getElementById('usernameSetupStatus');
  if (!el) return;
  if (!text) {
    el.style.display = 'none';
    el.textContent = '';
    el.className = 'gl-status';
    return;
  }
  el.style.display = 'block';
  el.textContent = text;
  el.className = `gl-status${cls ? ' ' + cls : ''}`;
}

function openUsernameSetupModal(suggested = '') {
  const ov = document.getElementById('usernameSetupOverlay');
  const inp = document.getElementById('usernameSetupInput');
  const btn = document.getElementById('btnSaveUsername');
  if (!ov || !inp) return;
  ov.classList.add('show');
  inp.value = String(suggested || '').trim().slice(0, 14);
  if (btn) btn.disabled = true;
  if (inp.value) onUsernameSetupInput(inp.value);
  else setUsernameSetupStatus('Masukkan username unik 3–14 karakter.', '');
  setTimeout(() => inp.focus(), 60);
}

function onUsernameSetupInput(val) {
  const btn = document.getElementById('btnSaveUsername');
  const clean = String(val || '').trim();
  clearTimeout(usernameCheckTimer);
  if (btn) btn.disabled = true;
  if (clean.length < 3) {
    setUsernameSetupStatus('Minimal 3 karakter.', 'err');
    return;
  }
  setUsernameSetupStatus('Mengecek ketersediaan username...', '');
  usernameCheckTimer = setTimeout(async () => {
    try {
      const url = `/api/profile/check-username?username=${encodeURIComponent(clean)}&excludeUserId=${encodeURIComponent(googleUserId || '')}`;
      const data = await fetch(url).then((r) => r.json());
      if (document.getElementById('usernameSetupInput')?.value.trim() !== clean) return;
      if (data.available) {
        setUsernameSetupStatus(`✓ Username "${data.username}" tersedia!`, 'linked');
        if (btn) btn.disabled = false;
      } else {
        setUsernameSetupStatus(`✕ ${data.error || 'Username sudah dipakai.'}`, 'err');
        if (btn) btn.disabled = true;
      }
    } catch {
      setUsernameSetupStatus('Gagal mengecek username.', 'err');
    }
  }, 260);
}

async function submitUsernameSetup() {
  const inp = document.getElementById('usernameSetupInput');
  const btn = document.getElementById('btnSaveUsername');
  const username = String(inp?.value || '').trim();
  if (!googleUserId || !username) return;
  if (btn) btn.disabled = true;
  setUsernameSetupStatus('Menyimpan username...', '');
  try {
    const r = await fetch('/api/profile/username', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId: googleUserId, username }),
    });
    const data = await r.json();
    if (!data?.ok || !data.profile) {
      setUsernameSetupStatus(`✕ ${data?.error || 'Gagal menyimpan username.'}`, 'err');
      if (btn) btn.disabled = false;
      return;
    }
    syncNameInputs(data.profile.name);
    applyAccountNameLock(true);
    const ov = document.getElementById('usernameSetupOverlay');
    if (ov) ov.classList.remove('show');
    await refreshPlayerProfileUi();
    if (typeof showErr === 'function') showErr(`Username "${data.profile.name}" tersimpan!`);
  } catch {
    setUsernameSetupStatus('Gagal terhubung ke server.', 'err');
    if (btn) btn.disabled = false;
  }
}

function setGoogleLoginStatus(text, cls = '') {
  const st = document.getElementById('googleLoginStatus');
  if (!st) return;
  if (!text) {
    st.style.display = 'none';
    st.textContent = '';
    st.className = 'gl-status';
    return;
  }
  st.style.display = 'block';
  st.textContent = text;
  st.className = `gl-status${cls ? ' ' + cls : ''}`;
}

function closeGoogleLoginModal() {
  const ov = document.getElementById('googleLoginOverlay');
  if (ov) ov.classList.remove('show');
}

function signOutGoogleAccount() {
  googleUserId = '';
  cachedShopProfile = null;
  try {
    localStorage.removeItem('pl_google_uid');
    localStorage.removeItem('pl_player_name');
    window.google?.accounts?.id?.disableAutoSelect?.();
  } catch {}
  syncNameInputs('');
  applyAccountNameLock(false);
  resetProfileCardGuestUi();
  const btn = document.getElementById('btnGoogleLogin');
  if (btn) {
    btn.textContent = 'G Login';
    btn.classList.remove('linked');
  }
  const acts = document.getElementById('googleLinkedActions');
  if (acts) acts.style.display = 'none';
  setGoogleLoginStatus('Akun dilepas. Pilih tombol Google di bawah untuk login akun lain.', '');
}

async function triggerGoogleSignIn() {
  if (!googleClientId) return;
  const ov = document.getElementById('googleLoginOverlay');
  const wrap = document.getElementById('googleBtnContainer');
  const acts = document.getElementById('googleLinkedActions');
  if (ov) ov.classList.add('show');
  if (googleUserId) {
    const p = await refreshPlayerProfileUi();
    const info = p ? `${p.name} • ${p.rank} (${p.rp} RP)` : (getPlayerName() || 'Pemain');
    setGoogleLoginStatus(`Terhubung: ${info}. Pilih akun lain di bawah atau Keluar.`, 'linked');
    if (acts) acts.style.display = 'flex';
  } else {
    setGoogleLoginStatus('Memuat tombol login Google...', '');
    if (acts) acts.style.display = 'none';
  }
  const ok = await loadGisScript();
  if (!ok || !window.google?.accounts?.id) {
    setGoogleLoginStatus('Gagal memuat layanan Google Sign-In. Coba cek koneksi atau nonaktifkan ad-blocker.', 'err');
    return;
  }
  if (!gisInitialized) {
    window.google.accounts.id.initialize({
      client_id: googleClientId,
      callback: handleGoogleCredentialResponse,
      ux_mode: 'popup',
      context: 'signin',
    });
    gisInitialized = true;
  }
  try { window.google.accounts.id.cancel?.(); } catch {}
  if (wrap) {
    wrap.innerHTML = '';
    const slot = document.createElement('div');
    wrap.appendChild(slot);
    setTimeout(() => {
      try {
        window.google.accounts.id.renderButton(slot, {
          type: 'standard',
          theme: 'filled_blue',
          size: 'large',
          shape: 'rectangular',
          text: 'continue_with',
          locale: 'id',
          width: 300,
        });
      } catch {}
    }, 40);
  }
  if (!googleUserId) setGoogleLoginStatus('', '');
}

function openSurrenderModal() {
  if (lastGameStatus !== 'playing' && lastGameStatus !== 'countdown') {
    lobbyBackToMain();
    return;
  }
  const ov = document.getElementById('surrenderOverlay');
  if (ov) ov.classList.add('show');
}

function closeSurrenderModal() {
  const ov = document.getElementById('surrenderOverlay');
  if (ov) ov.classList.remove('show');
}

function confirmSurrender() {
  closeSurrenderModal();
  socket.emit('surrender');
}

function hideAfkCheckinBar() {
  const bar = document.getElementById('afkCheckinBar');
  if (bar) bar.style.display = 'none';
}

function confirmNotAfk() {
  hideAfkCheckinBar();
  if (typeof socket !== 'undefined' && socket.connected) {
    socket.emit('afk_confirm');
  }
}

// Throttled presence heartbeat so players saving coins/planning strategy
// (tab visible + actively interacting) are not falsely flagged as AFK.
(function initPresenceHeartbeat() {
  let lastPing = 0;
  function sendPresencePing() {
    if (document.visibilityState !== 'visible') return;
    if (typeof lastGameStatus !== 'undefined' && lastGameStatus !== 'playing') return;
    if (typeof myTeam === 'undefined' || !myTeam) return;
    const now = Date.now();
    if (now - lastPing < 8000) return;
    lastPing = now;
    if (typeof socket !== 'undefined' && socket.connected) {
      socket.emit('player_active');
    }
  }
  ['pointerdown', 'keydown', 'touchstart', 'click'].forEach((evName) => {
    window.addEventListener(evName, sendPresencePing, { passive: true });
  });
})();

document.getElementById('lobbyJoinInput')?.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') lobbyPeekRoom();
});
