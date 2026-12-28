// Pocket Legions — Hope UI Admin Console Controller
const UNIVERSAL_TAGS = ['swarm', 'heavy', 'shielded', 'aerial', 'stealth', 'regen', 'arcane', 'undead'];
const FACTIONS = ['plant', 'zombie', 'human', 'robot', 'worm'];
const TIERS = ['recruit', 'scout', 'vanguard', 'commander', 'warlord', 'sovereign'];

let token = sessionStorage.getItem('pl_admin_token') || '';
let activeTab = 'overview';
let searchText = '';
let mobFactionFilter = 'all';
let mobRarityFilter = 'all';
let comboGroupFilter = 'tower';
let cachedMaster = null;
let cachedConfig = null;
let cachedAssets = null;

// Restore Dark Mode preference
if (localStorage.getItem('pl_admin_dark') === '1') {
  document.body.classList.add('dark');
  const tb = document.getElementById('themeBtn');
  if (tb) tb.textContent = '☀️';
}

function toast(msg, kind = 'ok') {
  const wrap = document.getElementById('toastWrap');
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.textContent = msg;
  wrap.appendChild(el);
  setTimeout(() => el.remove(), 3200);
}

function toggleDarkMode() {
  document.body.classList.toggle('dark');
  const isDark = document.body.classList.contains('dark');
  localStorage.setItem('pl_admin_dark', isDark ? '1' : '0');
  document.getElementById('themeBtn').textContent = isDark ? '☀️' : '🌙';
}

function toggleSidebar(force) {
  const sb = document.getElementById('sidebar');
  const bd = document.getElementById('sidebarBackdrop');
  const open = force !== undefined ? force : !sb.classList.contains('open');
  sb.classList.toggle('open', open);
  bd.classList.toggle('open', open);
}

function openModal(title, bodyHtml, footHtml) {
  document.getElementById('modalTitle').textContent = title;
  document.getElementById('modalBody').innerHTML = bodyHtml;
  document.getElementById('modalFoot').innerHTML = footHtml || '<button class="btn" onclick="closeModal()">Tutup</button>';
  document.getElementById('modalBackdrop').classList.add('open');
}

function closeModal() {
  document.getElementById('modalBackdrop').classList.remove('open');
}

async function api(url, opts = {}) {
  const headers = { ...(opts.headers || {}) };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (opts.body && !headers['Content-Type']) headers['Content-Type'] = 'application/json';
  const res = await fetch(url, { ...opts, headers });
  if (res.status === 401 && url !== '/api/admin/login') {
    doLogout();
    throw new Error('Unauthorized');
  }
  return res.json();
}

function esc(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

async function checkStatus() {
  try {
    const st = await fetch('/api/admin/status').then((r) => r.json());
    if (!st.configured) {
      const el = document.getElementById('configHint');
      el.style.display = 'block';
      el.textContent = st.hint;
    }
  } catch {}
}

async function doLogin(e) {
  e.preventDefault();
  document.getElementById('loginErr').textContent = '';
  const username = document.getElementById('uIn').value.trim();
  const password = document.getElementById('pIn').value;
  try {
    const data = await fetch('/api/admin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password }),
    }).then((r) => r.json());
    if (!data.ok) {
      document.getElementById('loginErr').textContent = data.error || 'Login gagal.';
      return;
    }
    token = data.token;
    sessionStorage.setItem('pl_admin_token', token);
    document.getElementById('adminUserLabel').textContent = data.username;
    toast(`Selamat datang, ${data.username}!`, 'ok');
    showApp();
  } catch {
    document.getElementById('loginErr').textContent = 'Gagal menghubungi server.';
  }
}

function doLogout() {
  token = '';
  sessionStorage.removeItem('pl_admin_token');
  document.getElementById('appView').classList.remove('show');
  document.getElementById('loginView').style.display = 'grid';
}

function getTabFromUrl() {
  const m = window.location.pathname.match(/^\/admin\/([a-z0-9_-]+)\/?$/i);
  if (m && TAB_TITLES[m[1]]) return m[1];
  const h = window.location.hash.replace(/^#/, '');
  if (h && TAB_TITLES[h]) return h;
  try {
    const saved = sessionStorage.getItem('pl_admin_tab');
    if (saved && TAB_TITLES[saved]) return saved;
  } catch {}
  return 'overview';
}

function showApp() {
  document.getElementById('loginView').style.display = 'none';
  document.getElementById('appView').classList.add('show');
  switchTab(getTabFromUrl(), false);
}

window.addEventListener('popstate', () => {
  if (!token) return;
  switchTab(getTabFromUrl(), false);
});

function onGlobalSearch(val) {
  searchText = String(val || '').trim().toLowerCase();
  if (['mobs', 'players', 'combos', 'shop', 'vfx', 'sprites'].includes(activeTab)) {
    refreshCurrentTab();
  }
}

const TAB_TITLES = {
  overview: ['Hello, Admin!', 'Ringkasan kesehatan server, pemain, aset, dan statistik 5 faksi Pocket Legions.'],
  players: ['Pemain & Rank', 'Kelola akun Google/Guest, RP, Placement, Season Points, Koin Trials & export CSV.'],
  mobs: ['Master Data — Mobs Stats', 'Edit lengkap statistik 45 mob, Universal Trait Tags, Crit, DPS & preview Tower/Walker.'],
  factions: ['Master Data — Faksi', 'Tambah, edit, atau nonaktifkan faksi beserta warna, emblem, Trait Tags, dan Ultimate-nya.'],
  bosses: ['Raid Bosses (Co-op Wave 10)', 'Inspeksi statistik, pool wave, spritesheet, dan VFX strip 5 Raid Boss.'],
  combos: ['Skill & Kombinasi Formasi', 'Kelola resep Tower, Walker, Hybrid & Universal Synergy + parameter cooldown.'],
  modifiers: ['Mode, Skills & Economy Balance', 'Atur multiplier Tower/Walker, damage/CD Bom & Ultimate, income, chest, dan reward koin.'],
  shop: ['Toko & Katalog Kosmetik', 'Tambah/edit/hapus item Koin Trials, QRIS Rupiah (Rp), dan showcase terkunci Rank.'],
  audio: ['Studio SFX & Musik BGM', 'Atur volume default, URL track, dan putar pratinjau seluruh 9 WAV SFX & 2 MP3 BGM.'],
  vfx: ['VFX & Projectile Config', 'Atur batas VFX mobile/desktop, kecepatan terbang proyektil, dan audit 45/45 VFX strips.'],
  sprites: ['Spritesheet, Manifest & Brand', 'Edit scale/offset/tint P2 di asset_manifest.json dan cek seluruh aset brand & faksi.'],
  rooms: ['Live Rooms Monitor', 'Pantau seluruh ruangan aktif real-time, tutup paksa room, atau kirim pengumuman.'],
  reports: ['Laporan & Anti-Cheat Ledger', 'Riwayat pertandingan, deteksi win-trading (pair_count_24h), clear flag & export CSV.'],
};

function switchTab(tab, pushUrl = true) {
  if (!TAB_TITLES[tab]) tab = 'overview';
  activeTab = tab;
  try { sessionStorage.setItem('pl_admin_tab', tab); } catch {}
  const targetPath = tab === 'overview' ? '/admin' : `/admin/${tab}`;
  if (pushUrl && window.location.pathname !== targetPath) {
    window.history.pushState({ tab }, '', targetPath);
  } else if (!pushUrl && window.location.pathname !== targetPath && /^\/admin(\/|$)/.test(window.location.pathname)) {
    window.history.replaceState({ tab }, '', targetPath);
  }
  document.querySelectorAll('.nav-item').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
  const [t, s] = TAB_TITLES[tab] || ['Admin', ''];
  document.getElementById('heroTitle').textContent = t;
  document.getElementById('heroSub').textContent = s;
  toggleSidebar(false);
  refreshCurrentTab();
}

function refreshCurrentTab() {
  const fn = {
    overview: renderOverview,
    players: renderPlayers,
    factions: renderFactions,
    mobs: renderMobs,
    bosses: renderBosses,
    combos: renderCombos,
    modifiers: renderModifiers,
    shop: renderShop,
    audio: renderAudio,
    vfx: renderVfx,
    sprites: renderSprites,
    rooms: renderRooms,
    reports: renderReports,
  }[activeTab];
  if (fn) fn();
}

async function ensureMaster() {
  if (!cachedMaster) cachedMaster = await api('/api/admin/master');
  syncNavCounts();
  return cachedMaster;
}

function syncNavCounts() {
  if (!cachedMaster) return;
  const fc = document.getElementById('navFacCount');
  const mc = document.getElementById('navMobCount');
  const bc = document.getElementById('navBossCount');
  if (fc) fc.textContent = String((cachedMaster.factions || []).length);
  if (mc) mc.textContent = String((cachedMaster.mobs || []).length);
  if (bc) bc.textContent = String((cachedMaster.bosses || []).length);
}

function renderFacEmblem(id, size = 20) {
  const f = (cachedMaster?.factions || []).find((x) => x.id === id);
  if (f?.emblemUrl) {
    return `<img src="${esc(f.emblemUrl)}" style="width:${size}px;height:${size}px;object-fit:contain;border-radius:4px;vertical-align:middle;" />`;
  }
  if (f?.emblemPos || FACTIONS.includes(id)) {
    const pos = f?.emblemPos ? `background-position:${esc(f.emblemPos)};` : '';
    return `<span class="fac-emb f-${esc(id)}" style="width:${size}px;height:${size}px;${pos}"></span>`;
  }
  return `<span style="display:inline-flex;align-items:center;justify-content:center;width:${size}px;height:${size}px;border-radius:5px;font-size:${Math.max(11, Math.round(size * 0.65))}px;background:${esc(f?.bgTint || 'rgba(58,87,232,0.2)')};border:1px solid ${esc(f?.color || '#3a57e8')};vertical-align:middle;">${esc(f?.icon || '⚔️')}</span>`;
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(new Error('Gagal membaca file'));
    r.readAsDataURL(file);
  });
}

async function uploadDirectAsset(target, id, filename, file) {
  if (!file) return;
  if (file.size > 6 * 1024 * 1024) {
    toast('Ukuran file maksimal 6 MB!', 'err');
    return;
  }
  toast(`Mengupload ${filename}...`, 'ok');
  try {
    const dataUrl = await readFileAsDataUrl(file);
    const outName = filename || file.name;
    const r = await api('/api/admin/upload-asset', {
      method: 'POST',
      body: JSON.stringify({ target, id, filename: outName, dataUrl }),
    });
    if (!r.ok) {
      toast(r.error || 'Upload gagal', 'err');
      return;
    }
    if (r.factions && cachedMaster) cachedMaster.factions = r.factions;
    cachedAssets = null;
    toast(`✅ ${r.filename} (${r.sizeKb} KB) berhasil diupload!`, 'ok');
    return r;
  } catch (err) {
    toast(err.message || 'Upload error', 'err');
  }
}

function triggerQuickUpload(target, id, filename, cb) {
  const inp = document.createElement('input');
  inp.type = 'file';
  inp.accept = '.webp,.png,.jpg,.jpeg';
  inp.onchange = async () => {
    const file = inp.files?.[0];
    if (!file) return;
    const extMatch = (file.name.match(/\.(webp|png|jpg|jpeg)$/i) || [])[0] || '.webp';
    const finalName = filename ? filename.replace(/\.ext$/i, extMatch.toLowerCase()) : file.name.toLowerCase();
    const res = await uploadDirectAsset(target, id, finalName, file);
    if (res && typeof cb === 'function') cb(res);
  };
  inp.click();
}

async function openUnitAssetModal(id, name, isBoss = false) {
  const slots = isBoss
    ? [
        { target: 'mob_sprite', file: 'idle.png', label: 'Sprite Idle (idle.png)', url: `/assets/mobs/${id}/idle.png` },
        { target: 'mob_sprite', file: 'sheet25d.webp', label: 'Spritesheet 5×4 (sheet25d.webp)', url: `/assets/mobs/${id}/sheet25d.webp` },
        { target: 'mob_vfx', file: 'attack1_strip.webp', label: 'Boss Attack 1 Strip (attack1_strip.webp)', url: `/assets/projectiles/${id}/attack1_strip.webp` },
        { target: 'mob_vfx', file: 'attack2_strip.webp', label: 'Boss Attack 2 Strip (attack2_strip.webp)', url: `/assets/projectiles/${id}/attack2_strip.webp` },
        { target: 'mob_vfx', file: 'ult_strip.webp', label: 'Boss Ult Strip (ult_strip.webp)', url: `/assets/projectiles/${id}/ult_strip.webp` },
        { target: 'mob_vfx', file: 'proj.png', label: 'Proyektil (proj.png)', url: `/assets/projectiles/${id}/proj.png` },
        { target: 'mob_vfx', file: 'impact.png', label: 'Impact (impact.png)', url: `/assets/projectiles/${id}/impact.png` },
        { target: 'mob_vfx', file: 'wave.png', label: 'Wave Aura (wave.png)', url: `/assets/projectiles/${id}/wave.png` },
      ]
    : [
        { target: 'mob_sprite', file: 'idle.png', label: 'Sprite Idle (idle.png)', url: `/assets/mobs/${id}/idle.png` },
        { target: 'mob_sprite', file: 'sheet25d.webp', label: 'Spritesheet 5×4 (sheet25d.webp)', url: `/assets/mobs/${id}/sheet25d.webp` },
        { target: 'mob_vfx', file: 'vfx_strip.webp', label: 'VFX Strip 4-Frame (vfx_strip.webp)', url: `/assets/projectiles/${id}/vfx_strip.webp` },
        { target: 'mob_vfx', file: 'proj.png', label: 'Proyektil / Slash (proj.png)', url: `/assets/projectiles/${id}/proj.png` },
        { target: 'mob_vfx', file: 'impact.png', label: 'Impact (impact.png)', url: `/assets/projectiles/${id}/impact.png` },
        { target: 'mob_vfx', file: 'crit_proj.png', label: 'Crit Proyektil (crit_proj.png)', url: `/assets/projectiles/${id}/crit_proj.png` },
        { target: 'mob_vfx', file: 'crit_impact.png', label: 'Crit Impact (crit_impact.png)', url: `/assets/projectiles/${id}/crit_impact.png` },
        { target: 'mob_vfx', file: 'wave.png', label: 'Wave Aura (wave.png)', url: `/assets/projectiles/${id}/wave.png` },
      ];
  const ts = Date.now();
  const cards = slots.map((s) => `
    <div class="media-card" style="padding:10px;gap:8px;">
      <div style="font-size:12px;font-weight:700;">${esc(s.label)}</div>
      <div style="height:64px;display:flex;align-items:center;justify-content:center;background:#111827;border-radius:8px;overflow:hidden;">
        <img src="${s.url}?t=${ts}" style="max-width:100%;max-height:60px;object-fit:contain;" onerror="this.style.display='none';this.nextElementSibling.style.display='inline'" />
        <span style="display:none;font-size:11px;color:#94a3b8;">Belum ada file</span>
      </div>
      <button type="button" class="btn btn-primary" style="font-size:11px;padding:6px 10px;" onclick="triggerQuickUpload('${s.target}','${esc(id)}','${s.file}',()=>openUnitAssetModal('${esc(id)}','${esc(name)}',${isBoss}))">📤 Upload ${esc(s.file)}</button>
    </div>`).join('');

  openModal(
    `📤 Upload Aset: ${name} (${id})`,
    `<p style="font-size:12px;color:var(--hp-muted);margin:0;">File langsung disimpan ke server &amp; otomatis aktif di semua tab pemain (tanpa restart / edit kode). Maks 6 MB per file.</p>
     <div class="media-grid" style="grid-template-columns:repeat(auto-fill,minmax(190px,1fr));">${cards}</div>`,
    `<button class="btn" onclick="closeModal();refreshCurrentTab()">Selesai</button>`
  );
}
async function ensureConfig() {
  if (!cachedConfig) cachedConfig = (await api('/api/admin/game-config')).config;
  return cachedConfig;
}
async function ensureAssets() {
  if (!cachedAssets) cachedAssets = await api('/api/admin/assets');
  return cachedAssets;
}

async function reloadServerSprites() {
  const r = await api('/api/admin/reload-sprites', { method: 'POST' });
  cachedAssets = null;
  toast(`Sprites reloaded: ${r.count} unit terdeteksi`, 'ok');
  if (activeTab === 'sprites' || activeTab === 'overview') refreshCurrentTab();
}

function openBroadcastModal() {
  openModal(
    '📣 Kirim Broadcast Live ke Semua Pemain',
    `<div class="field"><label>Pesan Pengumuman (maks 140 karakter)</label>
      <input id="bcMsg" class="hp-input" maxlength="140" placeholder="Contoh: Maintenance 5 menit lagi — silakan selesaikan match!" />
    </div>
    <p style="font-size:12px;color:var(--hp-muted);">Pesan ini akan tampil langsung sebagai banner di semua tab pemain yang sedang terhubung.</p>`,
    `<button class="btn" onclick="closeModal()">Batal</button>
     <button class="btn btn-primary" onclick="sendBroadcast()">📣 Kirim Sekarang</button>`
  );
}

async function sendBroadcast() {
  const message = document.getElementById('bcMsg').value.trim();
  const r = await api('/api/admin/broadcast', { method: 'POST', body: JSON.stringify({ message }) });
  if (r.ok) { toast('Broadcast terkirim ke semua pemain!', 'ok'); closeModal(); }
  else toast(r.error || 'Gagal broadcast', 'err');
}

// === 1. DASHBOARD OVERVIEW ===
async function renderOverview() {
  const box = document.getElementById('tabContent');
  box.innerHTML = '<div class="card"><div class="card-body">Memuat ringkasan server...</div></div>';
  const [d] = await Promise.all([api('/api/admin/overview'), ensureMaster()]);
  document.getElementById('dbBadge').textContent = `DB: ${d.dbMode.toUpperCase()}`;
  const t = d.totals;
  const a = d.assetSummary || {};
  const fw = d.aiProfile?.factionWins || {};
  const maxFw = Math.max(1, ...Object.values(fw));
  const facList = getDynamicFactions();
  const bars = (facList.length ? facList : FACTIONS).map((f) => {
    const v = fw[f] || 0;
    return `<div class="bar-row">
      <span style="width:110px;display:flex;align-items:center;gap:6px;text-transform:capitalize;font-weight:700;">${renderFacEmblem(f, 20)}${esc(f)}</span>
      <div class="bar-track"><div class="bar-fill" style="width:${(v/maxFw)*100}%"></div></div>
      <b style="width:36px;text-align:right;">${v}</b>
    </div>`;
  }).join('');
  const topMobs = (d.aiProfile?.topMobs || []).slice(0, 6).map((m) => `
    <tr>
      <td><b>${esc(m.mobId)}</b></td>
      <td><span class="pill pill-success">${Math.round(m.winRate * 100)}%</span></td>
      <td>${m.uses}×</td>
    </tr>`).join('');

  box.innerHTML = `
    <div class="kpi-grid">
      <div class="kpi-card"><div class="kpi-ring primary">🏠</div><div class="kpi-meta"><span class="kpi-label">Live Rooms / Pemain</span><span class="kpi-value">${t.activeRooms} / ${t.livePlayers}</span></div></div>
      <div class="kpi-card"><div class="kpi-ring success">👥</div><div class="kpi-meta"><span class="kpi-label">Pemain (Google-Bound)</span><span class="kpi-value">${t.players} <small style="font-size:12px;color:var(--hp-success)">(${t.googlePlayers})</small></span></div></div>
      <div class="kpi-card"><div class="kpi-ring info">⚔️</div><div class="kpi-meta"><span class="kpi-label">Total Match Tercatat</span><span class="kpi-value">${t.matches}</span></div></div>
      <div class="kpi-card"><div class="kpi-ring warning">💰</div><div class="kpi-meta"><span class="kpi-label">Koin Trials Beredar</span><span class="kpi-value">${t.totalCoins.toLocaleString('id-ID')}</span></div></div>
      <div class="kpi-card"><div class="kpi-ring ${t.flaggedAlerts ? 'danger' : 'success'}">🛡️</div><div class="kpi-meta"><span class="kpi-label">Alert Anti-Cheat</span><span class="kpi-value">${t.flaggedAlerts}</span></div></div>
      <div class="kpi-card"><div class="kpi-ring primary">✨</div><div class="kpi-meta"><span class="kpi-label">Aset Lengkap / Size</span><span class="kpi-value">${a.totalAssetMb || 0} MB</span></div></div>
    </div>

    <div class="grid-2">
      <div class="card">
        <div class="card-header"><h3>Distribusi Kemenangan 5 Faksi (Season ${esc(d.seasonId)})</h3><span class="pill pill-muted">Uptime ${Math.floor(d.uptimeSec/60)}m • RAM ${d.memoryMb} MB</span></div>
        <div class="card-body">${bars}</div>
      </div>
      <div class="card">
        <div class="card-header"><h3>Kesehatan Aset &amp; Master Data</h3><span class="pill pill-success">Siap Produksi</span></div>
        <div class="card-body">
          <div class="kpi-grid" style="grid-template-columns:repeat(2,1fr);gap:10px;">
            <div class="media-card"><span class="kpi-label">HD-2D Mobs</span><b>${a.mobSpriteCount}/${a.mobTotal} sheet25d.webp</b></div>
            <div class="media-card"><span class="kpi-label">VFX Strips</span><b>${a.vfxStripCount}/${a.mobTotal} vfx_strip.webp</b></div>
            <div class="media-card"><span class="kpi-label">Audio SFX / BGM</span><b>${a.sfxCount} WAV / ${a.musicCount} MP3</b></div>
            <div class="media-card"><span class="kpi-label">Boss / Brand</span><b>${t.bosses} Boss / ${a.brandCount} Brand</b></div>
          </div>
        </div>
      </div>
    </div>

    <div class="card">
      <div class="card-header"><h3>Top Mobs Winrate (AI Profile)</h3><button class="btn" onclick="switchTab('reports')">Lihat Semua Laporan →</button></div>
      <div class="card-body" style="padding:0;">
        <table class="hp-table"><thead><tr><th>Mob ID</th><th>Winrate</th><th>Dipakai</th></tr></thead>
        <tbody>${topMobs || '<tr><td colspan="3" style="color:var(--hp-muted);padding:16px;">Belum ada statistik match.</td></tr>'}</tbody></table>
      </div>
    </div>
  `;
}

// === 2. PLAYERS & RANK ===
async function renderPlayers() {
  const box = document.getElementById('tabContent');
  const d = await api('/api/admin/players');
  const list = (d.players || []).filter((p) => !searchText || `${p.name} ${p.userId} ${p.rank}`.toLowerCase().includes(searchText));
  const rows = list.map((p) => `
    <tr>
      <td><b>${esc(p.name)}</b><div style="font-size:11px;color:var(--hp-muted)">${esc(p.userId)}</div></td>
      <td><span class="pill ${p.authType === 'google' ? 'pill-success' : 'pill-muted'}">${p.authType === 'google' ? '✓ Google' : 'Guest'}</span></td>
      <td><span class="rk-emb t-${p.tier || 'recruit'}"></span> <b>${esc(p.rank)}</b></td>
      <td><b>${p.rp}</b> <span style="color:var(--hp-muted);font-size:11px;">(peak ${p.peakRp})</span></td>
      <td>${p.seasonPoints}</td>
      <td>${p.seasonMatches}</td>
      <td><span class="pill pill-warning">💰 ${p.trialsCoins}</span></td>
      <td style="white-space:nowrap;">
        <button class="btn btn-primary" onclick='openEditPlayerModal(${JSON.stringify(p).replace(/'/g, "&apos;")})'>Edit</button>
        <button class="btn btn-danger" title="Hapus Pemain" onclick="deletePlayer('${esc(p.userId)}','${esc(p.name)}')">🗑️</button>
      </td>
    </tr>`).join('');
  box.innerHTML = `
    <div class="card">
      <div class="card-header">
        <h3>Daftar Pemain (${list.length})</h3>
        <button class="btn" onclick="downloadCsv('players')">⬇️ Export CSV</button>
      </div>
      <div class="card-body" style="padding:0;">
        <table class="hp-table">
          <thead><tr><th>Pemain</th><th>Auth</th><th>Rank</th><th>RP</th><th>Pt S1</th><th>Match</th><th>Koin Trials</th><th>Aksi</th></tr></thead>
          <tbody>${rows || '<tr><td colspan="8" style="padding:18px;color:var(--hp-muted)">Belum ada data pemain.</td></tr>'}</tbody>
        </table>
      </div>
    </div>`;
}

function openEditPlayerModal(p) {
  openModal(
    `Edit Pemain: ${p.name}`,
    `<div class="form-grid">
      <div class="field"><label>RP</label><input id="epRp" class="hp-input" type="number" value="${p.rp}" /></div>
      <div class="field"><label>Koin Trials</label><input id="epCoins" class="hp-input" type="number" value="${p.trialsCoins}" /></div>
      <div class="field"><label>Season Points</label><input id="epSp" class="hp-input" type="number" step="0.5" value="${p.seasonPoints}" /></div>
    </div>
    <label class="chk-pill" style="width:fit-content;"><input id="epResetPl" type="checkbox" /> Reset Placement ke 0/5</label>`,
    `<button class="btn" onclick="closeModal()">Batal</button>
     <button class="btn btn-primary" onclick="savePlayerEdit('${esc(p.userId)}')">💾 Simpan Perubahan</button>`
  );
}

async function savePlayerEdit(userId) {
  const payload = {
    rp: Number(document.getElementById('epRp').value),
    trialsCoins: Number(document.getElementById('epCoins').value),
    seasonPoints: Number(document.getElementById('epSp').value),
    resetPlacement: document.getElementById('epResetPl').checked,
  };
  const r = await api(`/api/admin/players/${encodeURIComponent(userId)}`, { method: 'PUT', body: JSON.stringify(payload) });
  if (r.ok) { toast('Profil pemain diperbarui!', 'ok'); closeModal(); renderPlayers(); }
  else toast(r.error || 'Gagal menyimpan', 'err');
}

async function deletePlayer(userId, name) {
  if (!confirm(`Hapus permanen pemain "${name}" (${userId}) beserta profil & ledger-nya dari database?`)) return;
  const r = await api(`/api/admin/players/${encodeURIComponent(userId)}`, { method: 'DELETE' });
  if (r.ok) {
    toast(`Pemain "${name}" berhasil dihapus permanen!`, 'ok');
    renderPlayers();
  } else toast(r.error || 'Gagal menghapus pemain', 'err');
}

function getDynamicFactions() {
  return (cachedMaster?.factions || []).map((f) => f.id);
}

// === 2b. FACTIONS MASTER DATA CRUD ===
async function renderFactions() {
  const d = await ensureMaster();
  const list = d.factions || [];
  const cntBadge = document.getElementById('navFacCount');
  if (cntBadge) cntBadge.textContent = String(list.length);

  const cards = list.map((f) => {
    const mobCount = (d.mobs || []).filter((m) => m.faction === f.id).length;
    const embHtml = f.emblemUrl
      ? `<img src="${esc(f.emblemUrl)}" style="width:48px;height:48px;object-fit:contain;border-radius:10px;" />`
      : f.emblemPos
        ? `<span class="fac-emb" style="width:48px;height:48px;background-position:${esc(f.emblemPos)};"></span>`
        : `<span style="width:48px;height:48px;border-radius:12px;display:flex;align-items:center;justify-content:center;font-size:26px;background:${esc(f.bgTint)};border:1.5px solid ${esc(f.color)};">${esc(f.icon || '⚔️')}</span>`;
    return `<div class="media-card" style="border-top:4px solid ${esc(f.color)};opacity:${f.enabled === false ? 0.55 : 1};">
      <div style="display:flex;align-items:center;gap:12px;">
        ${embHtml}
        <div style="flex:1;min-width:0;">
          <div style="display:flex;align-items:center;gap:6px;"><b>${esc(f.name)}</b> <span class="pill ${f.enabled===false?'pill-danger':'pill-success'}">${f.enabled===false?'Nonaktif':'Aktif'}</span></div>
          <div style="font-size:11px;color:var(--hp-muted);">ID: <code>${esc(f.id)}</code> • <b>${mobCount}</b> mob</div>
        </div>
      </div>
      <div style="font-size:12px;color:var(--hp-muted);">${esc(f.desc || '-')}</div>
      <div style="font-size:11px;"><b>Ult (${esc(f.ultType)}):</b> ${esc(f.ultTitle)} • CD ${f.ultCooldown}s</div>
      <div style="display:flex;flex-wrap:wrap;gap:4px;">${(f.traits||[]).map((t)=>`<span class="pill pill-primary">${esc(t)}</span>`).join('')}</div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:auto;">
        <button class="btn btn-primary" style="flex:1;" onclick='openFactionModal(${JSON.stringify(f).replace(/'/g, "&apos;")})'>✏️ Edit</button>
        <button class="btn" title="Upload Emblem Faksi" onclick="triggerQuickUpload('faction_emblem','${esc(f.id)}','emblem_${esc(f.id)}.ext',()=>renderFactions())">🖼️ Emblem</button>
        <button class="btn" title="Upload Combo Link Beam" onclick="triggerQuickUpload('combo_link','${esc(f.id)}','link_${esc(f.id)}.ext',()=>renderFactions())">🔗 Beam</button>
        <button class="btn btn-danger" onclick="deleteFaction('${esc(f.id)}')">🗑️</button>
      </div>
    </div>`;
  }).join('');

  document.getElementById('tabContent').innerHTML = `
    <div class="card">
      <div class="card-header">
        <h3>Daftar Faksi Game (${list.length} faksi)</h3>
        <button class="btn btn-primary" onclick="openFactionModal(null)">+ Tambah Faksi Baru</button>
      </div>
      <div class="card-body">
        <div class="media-grid">${cards}</div>
      </div>
    </div>`;
}

function openFactionModal(item) {
  const f = item || {
    id: '', name: '', icon: '🔥', color: '#e11d48', bgTint: 'rgba(225,29,72,0.22)', borderTint: 'rgba(225,29,72,0.55)',
    traits: ['heavy', 'arcane'], counters: ['swarm'], ultTitle: '', ultDesc: '', ultType: 'area_burn',
    ultDamage: 95, ultHeal: 0, ultDuration: 3.0, ultCooldown: 20, emblemPos: '', emblemUrl: '', previewMobId: '', desc: '', enabled: true,
  };
  openModal(`${item ? 'Edit' : 'Tambah'} Faksi`, `
    <div class="form-grid">
      <div class="field"><label>ID Faksi (huruf kecil)</label><input id="fc_id" class="hp-input" value="${esc(f.id)}" ${item?'readonly':''} placeholder="cth: celestial" /></div>
      <div class="field"><label>Nama Faksi</label><input id="fc_name" class="hp-input" value="${esc(f.name)}" placeholder="cth: Celestial" /></div>
      <div class="field"><label>Emoji Ikon Fallback</label><input id="fc_icon" class="hp-input" value="${esc(f.icon || '⚔️')}" /></div>
      <div class="field"><label>Warna Tema (Hex)</label><input id="fc_col" class="hp-input" type="color" value="${esc(f.color || '#3a57e8')}" style="height:38px;padding:2px;" /></div>
      <div class="field"><label>Tipe Ultimate (3+ unit)</label>
        <select id="fc_utype" class="hp-select">
          ${[['heal_area','Heal Area (3×5)'],['lane_poison','Lane Damage + Poison'],['lane_frenzy','Team Frenzy Rally'],['area_stun','Area Damage + Stun'],['area_burn','Area Damage + Burn']].map(([v,l])=>`<option value="${v}"${f.ultType===v?' selected':''}>${l}</option>`).join('')}
        </select>
      </div>
      <div class="field"><label>Nama Ultimate</label><input id="fc_utitle" class="hp-input" value="${esc(f.ultTitle)}" placeholder="Meteor Storm (3+ unit)" /></div>
      <div class="field"><label>Ult Damage</label><input id="fc_udmg" class="hp-input" type="number" value="${f.ultDamage || 0}" /></div>
      <div class="field"><label>Ult Heal</label><input id="fc_uheal" class="hp-input" type="number" value="${f.ultHeal || 0}" /></div>
      <div class="field"><label>Ult Durasi Efek (s)</label><input id="fc_udur" class="hp-input" type="number" step="0.5" value="${f.ultDuration || 0}" /></div>
      <div class="field"><label>Ult Cooldown (s)</label><input id="fc_ucd" class="hp-input" type="number" value="${f.ultCooldown || 20}" /></div>
      <div class="field"><label>Preview Mob ID</label><input id="fc_pmob" class="hp-input" value="${esc(f.previewMobId || '')}" placeholder="opsional" /></div>
      <div class="field"><label>Custom Emblem URL</label><input id="fc_eurl" class="hp-input" value="${esc(f.emblemUrl || '')}" placeholder="/assets/brand/..." /></div>
    </div>
    <div class="field"><label>Deskripsi Singkat</label><input id="fc_desc" class="hp-input" value="${esc(f.desc || '')}" /></div>
    <div class="field"><label>Deskripsi Ultimate</label><input id="fc_udesc" class="hp-input" value="${esc(f.ultDesc || '')}" /></div>
    <div class="form-grid">
      <div class="field"><label>Traits (pisahkan koma)</label><input id="fc_tr" class="hp-input" value="${esc((f.traits||[]).join(', '))}" /></div>
      <div class="field"><label>Counters (pisahkan koma)</label><input id="fc_cn" class="hp-input" value="${esc((f.counters||[]).join(', '))}" /></div>
    </div>
    <label class="chk-pill" style="width:fit-content;"><input id="fc_en" type="checkbox" ${f.enabled!==false?'checked':''}/> Faksi Aktif di Game</label>
    ${f.emblemPos ? `<input type="hidden" id="fc_epos" value="${esc(f.emblemPos)}" />` : '<input type="hidden" id="fc_epos" value="" />'}`,
    `<button class="btn" onclick="closeModal()">Batal</button><button class="btn btn-primary" onclick="saveFaction()">💾 Simpan Faksi</button>`
  );
}

async function saveFaction() {
  const payload = {
    id: document.getElementById('fc_id').value.trim(),
    name: document.getElementById('fc_name').value.trim(),
    icon: document.getElementById('fc_icon').value.trim(),
    color: document.getElementById('fc_col').value,
    ultType: document.getElementById('fc_utype').value,
    ultTitle: document.getElementById('fc_utitle').value.trim(),
    ultDesc: document.getElementById('fc_udesc').value.trim(),
    ultDamage: Number(document.getElementById('fc_udmg').value),
    ultHeal: Number(document.getElementById('fc_uheal').value),
    ultDuration: Number(document.getElementById('fc_udur').value),
    ultCooldown: Number(document.getElementById('fc_ucd').value),
    previewMobId: document.getElementById('fc_pmob').value.trim(),
    emblemUrl: document.getElementById('fc_eurl').value.trim(),
    emblemPos: document.getElementById('fc_epos').value,
    desc: document.getElementById('fc_desc').value.trim(),
    traits: document.getElementById('fc_tr').value.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean),
    counters: document.getElementById('fc_cn').value.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean),
    enabled: document.getElementById('fc_en').checked,
  };
  const r = await api('/api/admin/factions', { method: 'POST', body: JSON.stringify(payload) });
  if (r.ok) {
    cachedMaster.factions = r.factions;
    const cntBadge = document.getElementById('navFacCount');
    if (cntBadge) cntBadge.textContent = String(r.factions.length);
    toast(`Faksi "${payload.name}" tersimpan!`, 'ok');
    closeModal();
    renderFactions();
  } else toast(r.error || 'Gagal menyimpan faksi', 'err');
}

async function deleteFaction(id) {
  const r = await api(`/api/admin/factions/${encodeURIComponent(id)}`, { method: 'DELETE' });
  if (r.ok) {
    cachedMaster.factions = r.factions;
    toast(`Faksi ${id} dihapus`, 'ok');
    renderFactions();
  } else toast(r.error || 'Gagal menghapus faksi', 'err');
}

// === 3. MOBS STATS EDITOR ===
async function renderMobs() {
  const d = await ensureMaster();
  const list = d.mobs.filter((m) => {
    if (mobFactionFilter !== 'all' && m.faction !== mobFactionFilter) return false;
    if (mobRarityFilter !== 'all' && m.rarity !== mobRarityFilter) return false;
    if (searchText && !`${m.id} ${m.name} ${(m.tags || []).join(' ')}`.toLowerCase().includes(searchText)) return false;
    return true;
  });
  const rows = list.map((m) => {
    const dps = (m.base_damage / Math.max(0.1, m.attack_cooldown)).toFixed(1);
    const rarPill = m.rarity === 'legendary' ? 'pill-warning' : m.rarity === 'rare' ? 'pill-info' : 'pill-muted';
    return `<tr>
      <td><div class="mob-cell"><img class="mob-thumb" src="/assets/mobs/${m.id}/idle.png" alt="" onerror="this.style.opacity=0.2" /><div><b>${esc(m.name)}</b><div style="font-size:11px;color:var(--hp-muted)">${esc(m.id)}</div></div></div></td>
      <td>${renderFacEmblem(m.faction, 18)} ${esc(m.faction)}</td>
      <td><span class="pill ${rarPill}">${m.rarity}</span></td>
      <td><b>${m.base_cost}</b></td>
      <td>${m.base_hp}</td>
      <td>${m.base_damage} <span style="font-size:11px;color:var(--hp-muted)">(${dps}/s)</span></td>
      <td>${m.range_type} ${m.min_range}-${m.max_range}${(m.lane_spread||0)>0?` ↕${m.lane_spread*2+1}L`:''}</td>
      <td>${(m.tags || []).map((t) => `<span class="pill pill-primary">${t}</span>`).join(' ')}</td>
      <td style="white-space:nowrap;">
        <button class="btn btn-primary" onclick="openMobEditor('${m.id}')">✏️</button>
        <button class="btn" title="Upload Sprite & VFX" onclick="openUnitAssetModal('${esc(m.id)}','${esc(m.name)}',false)">📤</button>
        <button class="btn btn-danger" title="Hapus Mob" onclick="deleteMob('${esc(m.id)}')">🗑️</button>
      </td>
    </tr>`;
  }).join('');

  document.getElementById('tabContent').innerHTML = `
    <div class="card">
      <div class="card-header">
        <div class="filter-bar">
          <select class="hp-select" style="width:150px;" onchange="mobFactionFilter=this.value;renderMobs()">
            <option value="all">Semua Faksi</option>
            ${(getDynamicFactions().length ? getDynamicFactions() : FACTIONS).map((f) => `<option value="${f}"${mobFactionFilter===f?' selected':''}>${f.toUpperCase()}</option>`).join('')}
          </select>
          <select class="hp-select" style="width:140px;" onchange="mobRarityFilter=this.value;renderMobs()">
            <option value="all">Semua Rarity</option>
            ${['common', 'rare', 'legendary'].map((r) => `<option value="${r}"${mobRarityFilter===r?' selected':''}>${r.toUpperCase()}</option>`).join('')}
          </select>
          <span class="pill pill-muted">${list.length} mob</span>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button class="btn btn-primary" onclick="openNewMobModal()">+ Tambah Mob Baru</button>
          <button class="btn" onclick="downloadCsv('mobs')">⬇️ Export CSV</button>
        </div>
      </div>
      <div class="card-body" style="padding:0;">
        <table class="hp-table">
          <thead><tr><th>Mob</th><th>Faksi</th><th>Rarity</th><th>Cost</th><th>HP</th><th>DMG (DPS)</th><th>Range</th><th>Trait Tags</th><th>Aksi</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    </div>`;
}

function openNewMobModal() {
  const facs = getDynamicFactions().length ? getDynamicFactions() : FACTIONS;
  const tagChecks = UNIVERSAL_TAGS.map((t) => `<label class="chk-pill"><input type="checkbox" name="nmTag" value="${t}"/> ${t}</label>`).join('');
  const vsChecks = UNIVERSAL_TAGS.map((t) => `<label class="chk-pill"><input type="checkbox" name="nmVs" value="${t}"/> ${t}</label>`).join('');
  openModal(
    '+ Tambah Mob Baru',
    `<div class="form-grid">
       <div class="field"><label>Mob ID (huruf kecil + _)</label><input id="nm_id" class="hp-input" placeholder="cth: military_rifleman" /></div>
       <div class="field"><label>Nama Mob</label><input id="nm_name" class="hp-input" placeholder="cth: Rifleman" /></div>
       <div class="field"><label>Faksi</label><select id="nm_faction" class="hp-select">${facs.map((f)=>`<option${mobFactionFilter===f?' selected':''}>${f}</option>`).join('')}</select></div>
       <div class="field"><label>Rarity</label><select id="nm_rarity" class="hp-select">${['common','rare','legendary'].map((r)=>`<option>${r}</option>`).join('')}</select></div>
       <div class="field"><label>Range Type</label><select id="nm_rtype" class="hp-select">${['melee','short','mid','long'].map((r)=>`<option>${r}</option>`).join('')}</select></div>
       <div class="field"><label>Base Cost</label><input id="nm_cost" class="hp-input" type="number" value="65" /></div>
       <div class="field"><label>Base HP</label><input id="nm_hp" class="hp-input" type="number" value="240" /></div>
       <div class="field"><label>Base Damage</label><input id="nm_dmg" class="hp-input" type="number" value="28" /></div>
       <div class="field"><label>Attack CD (s)</label><input id="nm_acd" class="hp-input" type="number" step="0.05" value="1.0" /></div>
       <div class="field"><label>Move Speed</label><input id="nm_spd" class="hp-input" type="number" step="0.05" value="0.7" /></div>
       <div class="field"><label>Spawn CD (s)</label><input id="nm_scd" class="hp-input" type="number" step="0.1" value="3.0" /></div>
       <div class="field"><label>Min Range</label><input id="nm_minr" class="hp-input" type="number" value="0" /></div>
       <div class="field"><label>Max Range</label><input id="nm_maxr" class="hp-input" type="number" value="1" /></div>
       <div class="field"><label>Lane Spread</label><input id="nm_ls" class="hp-input" type="number" value="0" /></div>
     </div>
     <div class="field"><label>Universal Trait Tags Unit</label><div class="checkbox-row">${tagChecks}</div></div>
     <div class="field"><label>Strong vs Tags</label><div class="checkbox-row">${vsChecks}</div></div>
     <p style="font-size:12px;color:var(--hp-muted);margin:0;">Setelah mob dibuat, folder sprite &amp; proyektil otomatis disiapkan — langsung klik tombol 📤 untuk upload gambar!</p>`,
    `<button class="btn" onclick="closeModal()">Batal</button>
     <button class="btn btn-primary" onclick="createMob()">✅ Buat Mob</button>`
  );
}

async function createMob() {
  const payload = {
    id: document.getElementById('nm_id').value.trim(),
    name: document.getElementById('nm_name').value.trim(),
    faction: document.getElementById('nm_faction').value,
    rarity: document.getElementById('nm_rarity').value,
    range_type: document.getElementById('nm_rtype').value,
    base_cost: document.getElementById('nm_cost').value,
    base_hp: document.getElementById('nm_hp').value,
    base_damage: document.getElementById('nm_dmg').value,
    attack_cooldown: document.getElementById('nm_acd').value,
    move_speed: document.getElementById('nm_spd').value,
    spawn_cooldown: document.getElementById('nm_scd').value,
    min_range: document.getElementById('nm_minr').value,
    max_range: document.getElementById('nm_maxr').value,
    lane_spread: document.getElementById('nm_ls').value,
    tags: Array.from(document.querySelectorAll('input[name="nmTag"]:checked')).map((i) => i.value),
    strong_vs_tags: Array.from(document.querySelectorAll('input[name="nmVs"]:checked')).map((i) => i.value),
  };
  const r = await api('/api/admin/mobs', { method: 'POST', body: JSON.stringify(payload) });
  if (r.ok) {
    cachedMaster.mobs = r.mobs;
    cachedAssets = null;
    syncNavCounts();
    toast(`Mob "${r.mob.name}" dibuat! Silakan upload asetnya.`, 'ok');
    openUnitAssetModal(r.mob.id, r.mob.name, false);
  } else toast(r.error || 'Gagal membuat mob', 'err');
}

async function deleteMob(mobId) {
  if (!confirm(`Hapus mob "${mobId}" dari data/mobs.json?`)) return;
  const r = await api(`/api/admin/mobs/${encodeURIComponent(mobId)}`, { method: 'DELETE' });
  if (r.ok) {
    cachedMaster.mobs = r.mobs;
    syncNavCounts();
    toast(`Mob ${mobId} dihapus`, 'ok');
    renderMobs();
  } else toast(r.error || 'Gagal menghapus mob', 'err');
}

function openMobEditor(mobId) {
  const m = cachedMaster.mobs.find((x) => x.id === mobId);
  if (!m) return;
  const tagChecks = UNIVERSAL_TAGS.map((t) => `<label class="chk-pill"><input type="checkbox" name="mTag" value="${t}" ${(m.tags||[]).includes(t)?'checked':''}/> ${t}</label>`).join('');
  const vsChecks = UNIVERSAL_TAGS.map((t) => `<label class="chk-pill"><input type="checkbox" name="mVs" value="${t}" ${(m.strong_vs_tags||[]).includes(t)?'checked':''}/> ${t}</label>`).join('');
  const tHp = Math.round(m.base_hp * (cachedMaster.modeModifiers?.tower?.hp_multiplier || 1.3));
  const wCost = Math.round(m.base_cost * (cachedMaster.modeModifiers?.walker?.cost_multiplier || 1.15));
  const dps = (m.base_damage / Math.max(0.1, m.attack_cooldown)).toFixed(1);

  openModal(
    `Edit Mob: ${m.name} (${m.id})`,
    `<div style="display:flex;align-items:center;gap:14px;">
       <img src="/assets/mobs/${m.id}/idle.png" style="width:68px;height:68px;object-fit:contain;background:var(--hp-surface-alt);border-radius:12px;padding:4px;" />
       <div class="computed-box" style="flex:1;">
         <span>Tower HP: <b>${tHp}</b></span>
         <span>Walker Cost: <b>${wCost}</b></span>
         <span>Base DPS: <b>${dps}/s</b></span>
         <span class="fac-emb f-${m.faction}"></span>
       </div>
     </div>
     <div class="form-grid">
       <div class="field"><label>Nama</label><input id="em_name" class="hp-input" value="${esc(m.name)}" /></div>
       <div class="field"><label>Faksi</label><select id="em_faction" class="hp-select">${(cachedMaster?.factions?.map((x)=>x.id) || FACTIONS).map((f)=>`<option${m.faction===f?' selected':''}>${f}</option>`).join('')}</select></div>
       <div class="field"><label>Rarity</label><select id="em_rarity" class="hp-select">${['common','rare','legendary'].map((r)=>`<option${m.rarity===r?' selected':''}>${r}</option>`).join('')}</select></div>
       <div class="field"><label>Range Type</label><select id="em_rtype" class="hp-select">${['melee','short','mid','long'].map((r)=>`<option${m.range_type===r?' selected':''}>${r}</option>`).join('')}</select></div>
       <div class="field"><label>Base Cost</label><input id="em_cost" class="hp-input" type="number" value="${m.base_cost}" /></div>
       <div class="field"><label>Base HP</label><input id="em_hp" class="hp-input" type="number" value="${m.base_hp}" /></div>
       <div class="field"><label>Base Damage</label><input id="em_dmg" class="hp-input" type="number" value="${m.base_damage}" /></div>
       <div class="field"><label>Attack CD (s)</label><input id="em_acd" class="hp-input" type="number" step="0.05" value="${m.attack_cooldown}" /></div>
       <div class="field"><label>Move Speed</label><input id="em_spd" class="hp-input" type="number" step="0.05" value="${m.move_speed}" /></div>
       <div class="field"><label>Spawn CD (s)</label><input id="em_scd" class="hp-input" type="number" step="0.1" value="${m.spawn_cooldown}" /></div>
       <div class="field"><label>Min Range</label><input id="em_minr" class="hp-input" type="number" value="${m.min_range}" /></div>
       <div class="field"><label>Max Range</label><input id="em_maxr" class="hp-input" type="number" value="${m.max_range}" /></div>
       <div class="field"><label>Lane Spread</label><input id="em_ls" class="hp-input" type="number" value="${m.lane_spread || 0}" /></div>
       <div class="field"><label>Crit Chance</label><input id="em_cc" class="hp-input" type="number" step="0.01" value="${m.crit_chance ?? ''}" placeholder="default" /></div>
       <div class="field"><label>Crit Mult</label><input id="em_cm" class="hp-input" type="number" step="0.05" value="${m.crit_multiplier ?? ''}" placeholder="default" /></div>
       <div class="field"><label>Tag Bonus Mult</label><input id="em_tb" class="hp-input" type="number" step="0.01" value="${m.tag_bonus_multiplier ?? 1.18}" /></div>
     </div>
     <div class="field"><label>Universal Trait Tags Unit</label><div class="checkbox-row">${tagChecks}</div></div>
     <div class="field"><label>Strong vs Tags</label><div class="checkbox-row">${vsChecks}</div></div>`,
    `<button class="btn" onclick="openUnitAssetModal('${esc(m.id)}','${esc(m.name)}',false)">📤 Upload Aset</button>
     <button class="btn" onclick="closeModal()">Batal</button>
     <button class="btn btn-primary" onclick="saveMobEdit('${m.id}')">💾 Simpan ke mobs.json</button>`
  );
}

async function saveMobEdit(mobId) {
  const tags = Array.from(document.querySelectorAll('input[name="mTag"]:checked')).map((i) => i.value);
  const strong_vs_tags = Array.from(document.querySelectorAll('input[name="mVs"]:checked')).map((i) => i.value);
  const payload = {
    name: document.getElementById('em_name').value,
    faction: document.getElementById('em_faction').value,
    rarity: document.getElementById('em_rarity').value,
    range_type: document.getElementById('em_rtype').value,
    base_cost: document.getElementById('em_cost').value,
    base_hp: document.getElementById('em_hp').value,
    base_damage: document.getElementById('em_dmg').value,
    attack_cooldown: document.getElementById('em_acd').value,
    move_speed: document.getElementById('em_spd').value,
    spawn_cooldown: document.getElementById('em_scd').value,
    min_range: document.getElementById('em_minr').value,
    max_range: document.getElementById('em_maxr').value,
    lane_spread: document.getElementById('em_ls').value,
    crit_chance: document.getElementById('em_cc').value,
    crit_multiplier: document.getElementById('em_cm').value,
    tag_bonus_multiplier: document.getElementById('em_tb').value,
    tags,
    strong_vs_tags,
  };
  const r = await api(`/api/admin/mobs/${encodeURIComponent(mobId)}`, { method: 'PUT', body: JSON.stringify(payload) });
  if (r.ok) { cachedMaster = null; toast(`Mob ${mobId} disimpan!`, 'ok'); closeModal(); renderMobs(); }
  else toast(r.error || 'Gagal menyimpan mob', 'err');
}

// === 4. RAID BOSSES CRUD ===
async function renderBosses() {
  const d = await ensureMaster();
  const a = await ensureAssets();
  const cards = d.bosses.map((b) => {
    const ba = a.bossAssets.find((x) => x.id === b.id);
    const vfxImgs = (ba?.vfx || []).map((f) => `<div style="font-size:10px;color:var(--hp-muted);">${f.name} (${f.sizeKb} KB)<img class="strip-preview" src="/assets/projectiles/${b.id}/${f.name}" /></div>`).join('');
    const hpVal = b.maxHp ?? b.hp ?? 12000;
    return `<div class="media-card">
      <div style="display:flex;align-items:center;gap:12px;">
        <img src="/assets/mobs/${b.id}/idle.png" style="width:68px;height:68px;object-fit:contain;background:#131a26;border-radius:10px;padding:4px;" onerror="this.style.opacity=0.25" />
        <div style="flex:1;min-width:0;">
          <b>${esc(b.label || b.name || b.id)}</b>
          <div style="font-size:11px;color:var(--hp-muted);">${renderFacEmblem(b.faction, 16)} ${esc(b.faction)} • <code>${esc(b.id)}</code></div>
          <div style="display:flex;gap:6px;margin-top:4px;flex-wrap:wrap;">
            <span class="pill pill-danger">❤️ ${hpVal.toLocaleString('id-ID')}</span>
            <span class="pill pill-warning">⚔️ ${b.damage}</span>
            <span class="pill pill-info">Rng ${b.range ?? 3}</span>
          </div>
        </div>
      </div>
      <div style="font-size:11px;color:var(--hp-muted);"><b>Mini-Bosses:</b> ${(b.miniBosses||[]).join(', ') || '-'}</div>
      <div style="display:flex;flex-direction:column;gap:6px;">${vfxImgs}</div>
      <div style="display:flex;gap:6px;margin-top:auto;">
        <button class="btn btn-primary" style="flex:1;" onclick='openBossModal(${JSON.stringify(b).replace(/'/g, "&apos;")})'>✏️ Edit</button>
        <button class="btn" title="Upload Boss Sprite & VFX" onclick="openUnitAssetModal('${esc(b.id)}','${esc(b.name || b.id)}',true)">📤 Aset</button>
        <button class="btn btn-danger" onclick="deleteBoss('${esc(b.id)}')">🗑️</button>
      </div>
    </div>`;
  }).join('');
  document.getElementById('tabContent').innerHTML = `
    <div class="card">
      <div class="card-header">
        <h3>Co-op Raid Bosses (${d.bosses.length})</h3>
        <button class="btn btn-primary" onclick="openBossModal(null)">+ Tambah Boss Baru</button>
      </div>
      <div class="card-body"><div class="media-grid">${cards}</div></div>
    </div>`;
}

const BOSS_WAVE_GROUPS = [
  { key: 'earlyMobs', label: 'Early Wave Mobs' },
  { key: 'midMobs', label: 'Mid Wave Mobs' },
  { key: 'lateMobs', label: 'Late Wave Mobs' },
  { key: 'miniBosses', label: 'Mini-Bosses' },
];
let bossMobSelections = { earlyMobs: new Set(), midMobs: new Set(), lateMobs: new Set(), miniBosses: new Set() };
let bossPickerShowAllFactions = false;

function buildMobFallbackOptions(selectedId, faction) {
  const allMobs = [...(cachedMaster?.mobs || [])].sort((a, b) => {
    const af = a.faction === faction ? 0 : 1;
    const bf = b.faction === faction ? 0 : 1;
    return af - bf || a.base_cost - b.base_cost;
  });
  return `<option value="">— Otomatis sesuai faksi —</option>` + allMobs.map((m) =>
    `<option value="${esc(m.id)}"${selectedId === m.id ? ' selected' : ''}>${esc(m.name)} (${esc(m.faction)} • ❤️${m.base_hp} ⚔️${m.base_damage})</option>`
  ).join('');
}

function renderBossWavePickers() {
  const wrap = document.getElementById('bossWavePickersWrap');
  if (!wrap) return;
  const fac = document.getElementById('bs_fac')?.value || '';
  const allMobs = cachedMaster?.mobs || [];
  const sameFacCount = allMobs.filter((m) => m.faction === fac).length;
  const onlyFac = !bossPickerShowAllFactions && sameFacCount > 0;

  const filterNote = sameFacCount === 0
    ? `<span class="pill pill-warning">Faksi ${esc(fac)} belum punya mob — menampilkan semua mob</span>`
    : `<label class="chk-pill" style="margin:0;">
         <input type="checkbox" ${bossPickerShowAllFactions ? 'checked' : ''} onchange="bossPickerShowAllFactions=this.checked;renderBossWavePickers()" />
         Tampilkan semua faksi (${allMobs.length} mob)
       </label>`;

  const sections = BOSS_WAVE_GROUPS.map(({ key, label }) => {
    const sel = bossMobSelections[key] || new Set();
    const list = allMobs
      .filter((m) => !onlyFac || m.faction === fac || sel.has(m.id))
      .sort((a, b) => {
        const aSel = sel.has(a.id) ? 0 : 1;
        const bSel = sel.has(b.id) ? 0 : 1;
        const aFac = a.faction === fac ? 0 : 1;
        const bFac = b.faction === fac ? 0 : 1;
        const aLeg = key === 'miniBosses' ? (a.rarity === 'legendary' ? 0 : 1) : (a.rarity === 'legendary' ? 1 : 0);
        const bLeg = key === 'miniBosses' ? (b.rarity === 'legendary' ? 0 : 1) : (b.rarity === 'legendary' ? 1 : 0);
        return aSel - bSel || aFac - bFac || aLeg - bLeg || a.base_cost - b.base_cost;
      });

    const cards = list.map((m) => {
      const checked = sel.has(m.id);
      const isLeg = m.rarity === 'legendary';
      const isRare = m.rarity === 'rare';
      const dps = (m.base_damage / Math.max(0.1, m.attack_cooldown)).toFixed(0);
      const rTxt = m.range_type === 'melee' ? `M ${m.min_range}-${m.max_range}` : `${String(m.range_type || 'r')[0].toUpperCase()} ${m.min_range}-${m.max_range}`;
      const spread = (m.lane_spread || 0) > 0 ? ` ↕${m.lane_spread * 2 + 1}L` : '';
      const rarBadge = isLeg ? `<span style="color:#d97706;">★</span>` : isRare ? `<span style="color:#0891b2;">◆</span>` : '';
      return `<label class="mob-pick-card${checked ? ' checked' : ''}${isLeg ? ' legendary' : ''}">
        <input type="checkbox" ${checked ? 'checked' : ''} onchange="toggleBossWaveMob('${key}','${esc(m.id)}',this)" />
        <img class="mob-pick-thumb" src="/assets/mobs/${esc(m.id)}/idle.png" alt="" loading="lazy" onerror="this.style.opacity=0.2" />
        <div class="mob-pick-info">
          <div class="mob-pick-name">${rarBadge}<span>${esc(m.name)}</span></div>
          <div class="mob-pick-stats">💰${m.base_cost} • ❤️${m.base_hp} • ⚔️${m.base_damage} (${dps}/s)</div>
          <div class="mob-pick-sub">${renderFacEmblem(m.faction, 13)} <span>${rTxt}${spread}</span> • <span>⏱${m.attack_cooldown}s</span></div>
        </div>
      </label>`;
    }).join('');

    return `<div class="mob-pick-section">
      <div class="mob-pick-head">
        <span>${label}</span>
        <span class="pill ${sel.size ? 'pill-primary' : 'pill-muted'}" id="bs_cnt_${key}">${sel.size} dipilih</span>
      </div>
      <div class="mob-pick-grid">${cards || '<div style="font-size:12px;color:var(--hp-muted);padding:8px;">Belum ada mob tersedia.</div>'}</div>
    </div>`;
  }).join('');

  wrap.innerHTML = `
    <div class="mob-pick-toolbar">
      <span>Pilih mob untuk tiap fase wave (klik kartu untuk centang / lepas):</span>
      ${filterNote}
    </div>
    ${sections}
  `;
}

function toggleBossWaveMob(groupKey, mobId, inputEl) {
  const sel = bossMobSelections[groupKey];
  if (!sel) return;
  if (inputEl.checked) sel.add(mobId);
  else sel.delete(mobId);
  inputEl.closest('.mob-pick-card')?.classList.toggle('checked', inputEl.checked);
  const badge = document.getElementById(`bs_cnt_${groupKey}`);
  if (badge) {
    badge.textContent = `${sel.size} dipilih`;
    badge.className = `pill ${sel.size ? 'pill-primary' : 'pill-muted'}`;
  }
}

function onBossFactionChanged() {
  const fac = document.getElementById('bs_fac')?.value || '';
  const fbEl = document.getElementById('bs_fb');
  if (fbEl) fbEl.innerHTML = buildMobFallbackOptions(fbEl.value, fac);
  renderBossWavePickers();
}

function openBossModal(item) {
  const facs = getDynamicFactions().length ? getDynamicFactions() : FACTIONS;
  const b = item || {
    id: '', name: '', label: '', faction: facs[0] || 'human', fallbackMobId: '',
    maxHp: 14000, damage: 165, range: 3, speed: 0.32,
    earlyMobs: [], midMobs: [], lateMobs: [], miniBosses: [],
  };
  bossMobSelections = {
    earlyMobs: new Set(b.earlyMobs || []),
    midMobs: new Set(b.midMobs || []),
    lateMobs: new Set(b.lateMobs || []),
    miniBosses: new Set(b.miniBosses || []),
  };
  const allMobs = cachedMaster?.mobs || [];
  const hasCrossFactionSelected = BOSS_WAVE_GROUPS.some(({ key }) =>
    [...bossMobSelections[key]].some((id) => {
      const m = allMobs.find((x) => x.id === id);
      return m && m.faction !== b.faction;
    })
  );
  bossPickerShowAllFactions = hasCrossFactionSelected;

  openModal(
    `${item ? 'Edit' : 'Tambah'} Raid Boss`,
    `<div class="form-grid">
      <div class="field"><label>Boss ID (awalan boss_)</label><input id="bs_id" class="hp-input" value="${esc(b.id)}" ${item?'readonly':''} placeholder="boss_military_tank" /></div>
      <div class="field"><label>Nama Boss</label><input id="bs_name" class="hp-input" value="${esc(b.name)}" placeholder="Iron Juggernaut" /></div>
      <div class="field"><label>Label Pendek (Lobby)</label><input id="bs_label" class="hp-input" value="${esc(b.label)}" placeholder="🛡️ Iron Tank (Military)" /></div>
      <div class="field"><label>Faksi</label><select id="bs_fac" class="hp-select" onchange="onBossFactionChanged()">${facs.map((f)=>`<option${b.faction===f?' selected':''}>${f}</option>`).join('')}</select></div>
      <div class="field"><label>Fallback Mob</label><select id="bs_fb" class="hp-select">${buildMobFallbackOptions(b.fallbackMobId || '', b.faction)}</select></div>
      <div class="field"><label>Max HP</label><input id="bs_hp" class="hp-input" type="number" value="${b.maxHp ?? 14000}" /></div>
      <div class="field"><label>Damage</label><input id="bs_dmg" class="hp-input" type="number" value="${b.damage ?? 165}" /></div>
      <div class="field"><label>Range (blok)</label><input id="bs_rng" class="hp-input" type="number" value="${b.range ?? 3}" /></div>
      <div class="field"><label>Move Speed</label><input id="bs_spd" class="hp-input" type="number" step="0.02" value="${b.speed ?? 0.32}" /></div>
    </div>
    <div id="bossWavePickersWrap" style="display:flex;flex-direction:column;gap:14px;"></div>`,
    `<button class="btn" onclick="closeModal()">Batal</button>
     <button class="btn btn-primary" onclick="saveBoss()">💾 Simpan Boss</button>`
  );
  renderBossWavePickers();
}

async function saveBoss() {
  const payload = {
    id: document.getElementById('bs_id').value.trim(),
    name: document.getElementById('bs_name').value.trim(),
    label: document.getElementById('bs_label').value.trim(),
    faction: document.getElementById('bs_fac').value,
    fallbackMobId: document.getElementById('bs_fb').value.trim(),
    maxHp: Number(document.getElementById('bs_hp').value),
    damage: Number(document.getElementById('bs_dmg').value),
    range: Number(document.getElementById('bs_rng').value),
    speed: Number(document.getElementById('bs_spd').value),
    earlyMobs: Array.from(bossMobSelections.earlyMobs),
    midMobs: Array.from(bossMobSelections.midMobs),
    lateMobs: Array.from(bossMobSelections.lateMobs),
    miniBosses: Array.from(bossMobSelections.miniBosses),
  };
  const r = await api('/api/admin/bosses', { method: 'POST', body: JSON.stringify(payload) });
  if (r.ok) {
    cachedMaster.bosses = r.bosses;
    cachedAssets = null;
    syncNavCounts();
    toast(`Boss "${r.boss.name}" tersimpan!`, 'ok');
    closeModal();
    renderBosses();
  } else toast(r.error || 'Gagal menyimpan boss', 'err');
}

async function deleteBoss(id) {
  if (!confirm(`Hapus Raid Boss "${id}"?`)) return;
  const r = await api(`/api/admin/bosses/${encodeURIComponent(id)}`, { method: 'DELETE' });
  if (r.ok) {
    cachedMaster.bosses = r.bosses;
    syncNavCounts();
    toast(`Boss ${id} dihapus`, 'ok');
    renderBosses();
  } else toast(r.error || 'Gagal menghapus boss', 'err');
}

// === 5. SKILLS & COMBINATIONS CRUD ===
async function renderCombos() {
  const d = await ensureMaster();
  const groups = ['tower', 'walker', 'hybrid', 'universal'];
  const list = (d.combinations?.[comboGroupFilter] || []).filter((c) => !searchText || `${c.id} ${c.name} ${c.faction || ''}`.toLowerCase().includes(searchText));
  const subBar = groups.map((g) => `<button class="btn ${comboGroupFilter===g?'btn-primary':''}" onclick="comboGroupFilter='${g}';renderCombos()">${g.toUpperCase()} (${(d.combinations?.[g]||[]).length})</button>`).join('');
  const rows = list.map((c) => {
    const units = Array.isArray(c.units) ? c.units.join(' + ') : (c.tower && c.walker ? `${c.tower} + ${c.walker}` : `${c.tag || c.frontTag + ' / ' + c.backTag}`);
    const bonuses = [
      c.dmgBonus ? `DMG +${Math.round(c.dmgBonus*100)}%` : '',
      c.atkSpeedBonus ? `ASPD +${Math.round(c.atkSpeedBonus*100)}%` : '',
      c.moveSpeedBonus ? `SPD +${Math.round(c.moveSpeedBonus*100)}%` : '',
      c.regenPerSec ? `Regen ${c.regenPerSec}/s` : '',
      c.healPct ? `Heal ${Math.round(c.healPct*100)}%` : '',
      c.slowChance ? `Slow ${Math.round(c.slowChance*100)}%` : '',
      c.cooldown ? `CD ${c.cooldown}s` : '',
    ].filter(Boolean).join(' • ');
    return `<tr>
      <td><b>${esc(c.name)}</b><div style="font-size:11px;color:var(--hp-muted)">${esc(c.id)}</div></td>
      <td>${c.faction ? `<span class="fac-emb f-${c.faction}"></span> ${c.faction}` : '<span class="pill pill-info">Universal</span>'}</td>
      <td>${esc(units)}</td>
      <td style="font-size:12px;">${bonuses || '-'}</td>
      <td>
        <button class="btn" onclick='openComboModal("${comboGroupFilter}", ${JSON.stringify(c).replace(/'/g, "&apos;")})'>✏️</button>
        <button class="btn btn-danger" onclick="deleteCombo('${comboGroupFilter}','${c.id}')">🗑️</button>
      </td>
    </tr>`;
  }).join('');

  document.getElementById('tabContent').innerHTML = `
    <div class="card">
      <div class="card-header">
        <div class="filter-bar">${subBar}</div>
        <button class="btn btn-primary" onclick='openComboModal("${comboGroupFilter}", null)'>+ Tambah Resep</button>
      </div>
      <div class="card-body" style="padding:0;">
        <table class="hp-table"><thead><tr><th>Nama</th><th>Faksi</th><th>Unit / Pola</th><th>Efek Bonus</th><th>Aksi</th></tr></thead>
        <tbody>${rows}</tbody></table>
      </div>
    </div>`;
}

function openComboModal(group, item) {
  const c = item || { id: '', name: '', faction: 'human', pattern: 'horizontal', units: [], dmgBonus: 0.1, atkSpeedBonus: 0, regenPerSec: 0, cooldown: 8, color: '#3a57e8' };
  openModal(
    `${item ? 'Edit' : 'Tambah'} Kombinasi (${group.toUpperCase()})`,
    `<div class="form-grid">
      <div class="field"><label>ID</label><input id="cb_id" class="hp-input" value="${esc(c.id)}" ${item?'readonly':''} placeholder="human_new_combo" /></div>
      <div class="field"><label>Nama</label><input id="cb_name" class="hp-input" value="${esc(c.name)}" /></div>
      <div class="field"><label>Faksi</label><select id="cb_fac" class="hp-select"><option value="">universal</option>${(getDynamicFactions().length ? getDynamicFactions() : FACTIONS).map((f)=>`<option value="${f}"${c.faction===f?' selected':''}>${f}</option>`).join('')}</select></div>
      <div class="field"><label>Color Hex</label><input id="cb_col" class="hp-input" value="${esc(c.color || '#3a57e8')}" /></div>
      <div class="field"><label>DMG Bonus (0.12 = 12%)</label><input id="cb_dmg" class="hp-input" type="number" step="0.01" value="${c.dmgBonus || 0}" /></div>
      <div class="field"><label>Atk Speed Bonus</label><input id="cb_aspd" class="hp-input" type="number" step="0.01" value="${c.atkSpeedBonus || 0}" /></div>
      <div class="field"><label>Regen / sec</label><input id="cb_reg" class="hp-input" type="number" value="${c.regenPerSec || 0}" /></div>
      <div class="field"><label>Cooldown (s)</label><input id="cb_cd" class="hp-input" type="number" step="0.5" value="${c.cooldown || 0}" /></div>
    </div>
    <div class="field"><label>Units (pisahkan koma, cth: human_riot, human_rifle)</label><input id="cb_units" class="hp-input" value="${esc((c.units || [c.tower, c.walker].filter(Boolean)).join(', '))}" /></div>`,
    `<button class="btn" onclick="closeModal()">Batal</button>
     <button class="btn btn-primary" onclick="saveCombo('${group}')">💾 Simpan</button>`
  );
}

async function saveCombo(group) {
  const units = document.getElementById('cb_units').value.split(',').map((s) => s.trim()).filter(Boolean);
  const payload = {
    id: document.getElementById('cb_id').value.trim(),
    name: document.getElementById('cb_name').value.trim(),
    faction: document.getElementById('cb_fac').value || undefined,
    color: document.getElementById('cb_col').value.trim(),
    dmgBonus: Number(document.getElementById('cb_dmg').value),
    atkSpeedBonus: Number(document.getElementById('cb_aspd').value),
    regenPerSec: Number(document.getElementById('cb_reg').value),
    cooldown: Number(document.getElementById('cb_cd').value),
  };
  if (group === 'hybrid') { payload.tower = units[0] || ''; payload.walker = units[1] || ''; }
  else payload.units = units;
  const r = await api(`/api/admin/combinations/${group}`, { method: 'POST', body: JSON.stringify(payload) });
  if (r.ok) { cachedMaster.combinations = r.combinations; toast('Kombinasi disimpan!', 'ok'); closeModal(); renderCombos(); }
  else toast(r.error || 'Gagal', 'err');
}

async function deleteCombo(group, id) {
  const r = await api(`/api/admin/combinations/${group}/${encodeURIComponent(id)}`, { method: 'DELETE' });
  if (r.ok) { cachedMaster.combinations = r.combinations; toast('Resep dihapus', 'ok'); renderCombos(); }
}

// === 6. MODE MODIFIERS, SKILLS & ECONOMY ===
async function renderModifiers() {
  const cfg = await ensureConfig();
  const d = await ensureMaster();
  const mm = d.modeModifiers;
  const sk = cfg.skills || {};
  const ec = cfg.economy || {};
  const rk = cfg.rank || {};
  document.getElementById('tabContent').innerHTML = `
    <div class="grid-2">
      <div class="card">
        <div class="card-header"><h3>Tower vs Walker Modifiers</h3><button class="btn btn-primary" onclick="saveModeModifiers()">💾 Simpan</button></div>
        <div class="card-body">
          ${['tower', 'walker'].map((md) => `
            <h4 style="margin:8px 0;text-transform:uppercase;color:var(--hp-primary);font-size:12px;">Mode ${md}</h4>
            <div class="form-grid">
              ${['cost_multiplier','hp_multiplier','damage_multiplier','attack_cooldown_multiplier','move_speed_multiplier','bounty_ratio'].map((k) => `
                <div class="field"><label>${k}</label><input class="hp-input" id="mm_${md}_${k}" type="number" step="0.05" value="${mm[md]?.[k] ?? 0}" /></div>`).join('')}
            </div>`).join('')}
        </div>
      </div>
      <div class="card">
        <div class="card-header"><h3>Skills, Bom, Ekonomi &amp; Rank Rewards</h3><button class="btn btn-primary" onclick="saveSkillsEcon()">💾 Simpan</button></div>
        <div class="card-body">
          <div class="form-grid">
            <div class="field"><label>Bom Damage</label><input id="sk_bd" class="hp-input" type="number" value="${sk.rowBombDamage}" /></div>
            <div class="field"><label>Bom Cooldown (s)</label><input id="sk_bc" class="hp-input" type="number" value="${sk.rowBombCooldown}" /></div>
            <div class="field"><label>Faction Ult CD (s)</label><input id="sk_fc" class="hp-input" type="number" value="${sk.factionUltCooldown}" /></div>
            <div class="field"><label>Leg Ult Damage</label><input id="sk_ld" class="hp-input" type="number" value="${sk.legendaryUltDamage}" /></div>
            <div class="field"><label>Leg Ult CD (s)</label><input id="sk_lc" class="hp-input" type="number" value="${sk.legendaryUltCooldown}" /></div>
            <div class="field"><label>Ult vs Tower Mult</label><input id="sk_tm" class="hp-input" type="number" step="0.05" value="${sk.ultTowerDamageMult}" /></div>
            <div class="field"><label>Passive Income</label><input id="ec_ia" class="hp-input" type="number" value="${ec.passiveIncomeAmount}" /></div>
            <div class="field"><label>Overdrive Time (s)</label><input id="ec_ot" class="hp-input" type="number" value="${ec.overdriveTime}" /></div>
            <div class="field"><label>Leg Scale / Alive</label><input id="ec_ls" class="hp-input" type="number" step="0.05" value="${ec.legendaryCostScalePerAlive}" /></div>
            <div class="field"><label>First Win Coins</label><input id="rk_fw" class="hp-input" type="number" value="${rk.firstWinCoins}" /></div>
            <div class="field"><label>Win / Loss Coins</label><input id="rk_wc" class="hp-input" type="number" value="${rk.winCoins}" /></div>
            <div class="field"><label>Raid Win Coins</label><input id="rk_rw" class="hp-input" type="number" value="${rk.raidWinCoins}" /></div>
          </div>
        </div>
      </div>
    </div>`;
}

async function saveModeModifiers() {
  const payload = { tower: {}, walker: {} };
  for (const md of ['tower', 'walker']) {
    for (const k of ['cost_multiplier','hp_multiplier','damage_multiplier','attack_cooldown_multiplier','move_speed_multiplier','bounty_ratio']) {
      payload[md][k] = Number(document.getElementById(`mm_${md}_${k}`).value);
    }
  }
  const r = await api('/api/admin/mode-modifiers', { method: 'PUT', body: JSON.stringify(payload) });
  if (r.ok) { cachedMaster = null; toast('Mode modifiers disimpan!', 'ok'); }
  else toast(r.error || 'Gagal', 'err');
}

async function saveSkillsEcon() {
  const payload = {
    skills: {
      rowBombDamage: Number(document.getElementById('sk_bd').value),
      rowBombCooldown: Number(document.getElementById('sk_bc').value),
      factionUltCooldown: Number(document.getElementById('sk_fc').value),
      legendaryUltDamage: Number(document.getElementById('sk_ld').value),
      legendaryUltCooldown: Number(document.getElementById('sk_lc').value),
      ultTowerDamageMult: Number(document.getElementById('sk_tm').value),
    },
    economy: {
      passiveIncomeAmount: Number(document.getElementById('ec_ia').value),
      overdriveTime: Number(document.getElementById('ec_ot').value),
      legendaryCostScalePerAlive: Number(document.getElementById('ec_ls').value),
    },
    rank: {
      firstWinCoins: Number(document.getElementById('rk_fw').value),
      winCoins: Number(document.getElementById('rk_wc').value),
      raidWinCoins: Number(document.getElementById('rk_rw').value),
    },
  };
  const r = await api('/api/admin/game-config', { method: 'PUT', body: JSON.stringify(payload) });
  if (r.ok) { cachedConfig = r.config; toast('Konfigurasi skill & ekonomi disimpan!', 'ok'); }
}

// === 7. SHOP CATALOG CRUD ===
async function renderShop() {
  const d = await ensureMaster();
  const list = d.cosmetics.filter((c) => !searchText || `${c.id} ${c.name} ${c.faction} ${c.currency}`.toLowerCase().includes(searchText));
  const rows = list.map((c) => `<tr>
    <td><b>${esc(c.name)}</b><div style="font-size:11px;color:var(--hp-muted)">${esc(c.id)}</div></td>
    <td>${c.category}</td>
    <td>${c.faction === 'all' ? 'all' : `<span class="fac-emb f-${c.faction}"></span> ${c.faction}`}</td>
    <td><span class="pill ${c.currency==='idr'?'pill-success':'pill-warning'}">${c.currency === 'idr' ? 'Rp' + c.price.toLocaleString('id-ID') : '💰 ' + c.price}</span></td>
    <td>${c.requiredTier ? `<span class="pill pill-danger">🔒 ${c.requiredTier}</span>` : '-'}</td>
    <td>🔥 ${c.popularity || 0}</td>
    <td>
      <button class="btn" onclick='openShopModal(${JSON.stringify(c).replace(/'/g, "&apos;")})'>✏️</button>
      <button class="btn btn-danger" onclick="deleteShopItem('${c.id}')">🗑️</button>
    </td>
  </tr>`).join('');
  document.getElementById('tabContent').innerHTML = `
    <div class="card">
      <div class="card-header"><h3>Katalog Toko (${list.length})</h3><button class="btn btn-primary" onclick="openShopModal(null)">+ Item Baru</button></div>
      <div class="card-body" style="padding:0;">
        <table class="hp-table"><thead><tr><th>Item</th><th>Kategori</th><th>Faksi</th><th>Harga</th><th>Lock Rank</th><th>Laris</th><th>Aksi</th></tr></thead><tbody>${rows}</tbody></table>
      </div>
    </div>`;
}

function openShopModal(item) {
  const c = item || { id: '', name: '', category: 'banner', currency: 'coin', price: 500, faction: 'all', requiredTier: '', popularity: 60 };
  openModal(`${item?'Edit':'Tambah'} Item Toko`, `
    <div class="form-grid">
      <div class="field"><label>ID</label><input id="si_id" class="hp-input" value="${esc(c.id)}" ${item?'readonly':''} /></div>
      <div class="field"><label>Nama</label><input id="si_name" class="hp-input" value="${esc(c.name)}" /></div>
      <div class="field"><label>Kategori</label><select id="si_cat" class="hp-select">${['emote','frame','banner','title','tile_border','bundle'].map((k)=>`<option${c.category===k?' selected':''}>${k}</option>`).join('')}</select></div>
      <div class="field"><label>Jenis Bayar</label><select id="si_cur" class="hp-select"><option value="coin"${c.currency==='coin'?' selected':''}>Koin Trials</option><option value="idr"${c.currency==='idr'?' selected':''}>QRIS Rupiah</option></select></div>
      <div class="field"><label>Harga</label><input id="si_pr" class="hp-input" type="number" value="${c.price}" /></div>
      <div class="field"><label>Faksi</label><select id="si_fac" class="hp-select"><option value="all">all</option>${(getDynamicFactions().length ? getDynamicFactions() : FACTIONS).map((f)=>`<option${c.faction===f?' selected':''}>${f}</option>`).join('')}</select></div>
      <div class="field"><label>Lock Rank Tier</label><select id="si_tier" class="hp-select"><option value="">Terbuka Semua</option>${TIERS.map((t)=>`<option${c.requiredTier===t?' selected':''}>${t}</option>`).join('')}</select></div>
      <div class="field"><label>Skor Laris</label><input id="si_pop" class="hp-input" type="number" value="${c.popularity || 50}" /></div>
    </div>`,
    `<button class="btn" onclick="closeModal()">Batal</button><button class="btn btn-primary" onclick="saveShopItem()">💾 Simpan Item</button>`);
}

async function saveShopItem() {
  const payload = {
    id: document.getElementById('si_id').value.trim(),
    name: document.getElementById('si_name').value.trim(),
    category: document.getElementById('si_cat').value,
    currency: document.getElementById('si_cur').value,
    price: Number(document.getElementById('si_pr').value),
    faction: document.getElementById('si_fac').value,
    requiredTier: document.getElementById('si_tier').value || null,
    popularity: Number(document.getElementById('si_pop').value),
  };
  const r = await api('/api/admin/shop', { method: 'POST', body: JSON.stringify(payload) });
  if (r.ok) { cachedMaster.cosmetics = r.cosmetics; toast('Item toko disimpan!', 'ok'); closeModal(); renderShop(); }
  else toast(r.error || 'Gagal', 'err');
}

async function deleteShopItem(id) {
  const r = await api(`/api/admin/shop/${encodeURIComponent(id)}`, { method: 'DELETE' });
  if (r.ok) { cachedMaster.cosmetics = r.cosmetics; toast('Item dihapus', 'ok'); renderShop(); }
}

// === 8. SFX & BGM STUDIO ===
async function renderAudio() {
  const cfg = await ensureConfig();
  const a = await ensureAssets();
  const au = cfg.audio || {};
  document.getElementById('tabContent').innerHTML = `
    <div class="card">
      <div class="card-header"><h3>Pengaturan Global Audio (Live Game)</h3><button class="btn btn-primary" onclick="saveAudioCfg()">💾 Simpan &amp; Broadcast</button></div>
      <div class="card-body">
        <div class="form-grid">
          <div class="field"><label>Volume BGM Default (${au.bgmVolume})</label><input id="au_bv" class="hp-input" type="number" step="0.02" min="0" max="1" value="${au.bgmVolume}" /></div>
          <div class="field"><label>Volume SFX Default (${au.sfxVolume})</label><input id="au_sv" class="hp-input" type="number" step="0.05" min="0" max="1" value="${au.sfxVolume}" /></div>
          <div class="field"><label>URL Track Idle</label><input id="au_idle" class="hp-input" value="${esc(au.bgmIdleUrl)}" /></div>
          <div class="field"><label>URL Track Battle</label><input id="au_bat" class="hp-input" value="${esc(au.bgmBattleUrl)}" /></div>
        </div>
      </div>
    </div>
    <div class="card">
      <div class="card-header"><h3>Musik Latar BGM (${a.music.length} MP3)</h3></div>
      <div class="card-body"><div class="media-grid">
        ${a.music.map((f) => `<div class="media-card"><b>🎵 ${esc(f.name)}</b><span class="kpi-label">${(f.sizeKb/1024).toFixed(2)} MB</span><audio controls preload="none" src="/assets/music/${encodeURIComponent(f.name)}"></audio></div>`).join('')}
      </div></div>
    </div>
    <div class="card">
      <div class="card-header"><h3>Pratinjau Efek Suara SFX (${a.sfx.length} WAV)</h3></div>
      <div class="card-body"><div class="media-grid">
        ${a.sfx.map((f) => `<div class="media-card"><b>🔊 ${esc(f.name)}</b><span class="kpi-label">${f.sizeKb} KB</span><audio controls preload="none" src="/assets/audio/${encodeURIComponent(f.name)}"></audio></div>`).join('')}
      </div></div>
    </div>`;
}

async function saveAudioCfg() {
  const r = await api('/api/admin/game-config', {
    method: 'PUT',
    body: JSON.stringify({ audio: {
      bgmVolume: Number(document.getElementById('au_bv').value),
      sfxVolume: Number(document.getElementById('au_sv').value),
      bgmIdleUrl: document.getElementById('au_idle').value.trim(),
      bgmBattleUrl: document.getElementById('au_bat').value.trim(),
    }}),
  });
  if (r.ok) { cachedConfig = r.config; toast('Audio config tersimpan & dikirim ke client!', 'ok'); }
}

// === 9. VFX & PROJECTILE STUDIO ===
async function renderVfx() {
  const cfg = await ensureConfig();
  const a = await ensureAssets();
  const v = cfg.vfx || {};
  const list = a.projectiles.filter((p) => !searchText || `${p.id} ${p.name} ${p.faction}`.toLowerCase().includes(searchText));
  const cards = list.map((p) => `
    <div class="media-card">
      <div style="display:flex;justify-content:space-between;align-items:center;">
        <b><span class="fac-emb f-${p.faction}"></span> ${esc(p.name)}</b>
        <span class="pill ${p.hasStrip?'pill-success':'pill-danger'}">${p.hasStrip?'VFX OK':'Miss'}</span>
      </div>
      ${p.hasStrip ? `<img class="strip-preview" src="/assets/projectiles/${p.id}/vfx_strip.webp" loading="lazy" />` : ''}
      <div style="display:flex;gap:8px;align-items:center;font-size:11px;color:var(--hp-muted);">
        ${p.hasProj ? `<img src="/assets/projectiles/${p.id}/proj.png" style="width:32px;height:32px;object-fit:contain;background:#131a26;border-radius:6px;padding:2px;" title="proj.png" />` : ''}
        ${p.hasImpact ? `<img src="/assets/projectiles/${p.id}/impact.png" style="width:32px;height:32px;object-fit:contain;background:#131a26;border-radius:6px;padding:2px;" title="impact.png" />` : ''}
        <span>${p.files.length} file (${p.files.reduce((s,f)=>s+f.sizeKb,0).toFixed(1)} KB)</span>
      </div>
    </div>`).join('');

  document.getElementById('tabContent').innerHTML = `
    <div class="card">
      <div class="card-header"><h3>Pengaturan VFX &amp; Kecepatan Proyektil</h3><button class="btn btn-primary" onclick="saveVfxCfg()">💾 Simpan &amp; Broadcast</button></div>
      <div class="card-body">
        <div class="form-grid">
          <div class="field"><label>Max VFX Mobile</label><input id="vf_mob" class="hp-input" type="number" value="${v.maxActiveVfxMobile}" /></div>
          <div class="field"><label>Max VFX Desktop</label><input id="vf_dk" class="hp-input" type="number" value="${v.maxActiveVfxDesktop}" /></div>
          <div class="field"><label>Base Flight (ms)</label><input id="vf_bf" class="hp-input" type="number" value="${v.projBaseFlightMs}" /></div>
          <div class="field"><label>ms / Block</label><input id="vf_mpb" class="hp-input" type="number" value="${v.projMsPerBlock}" /></div>
          <div class="field"><label>Min Flight (ms)</label><input id="vf_min" class="hp-input" type="number" value="${v.projMinFlightMs}" /></div>
          <div class="field"><label>Max Flight (ms)</label><input id="vf_max" class="hp-input" type="number" value="${v.projMaxFlightMs}" /></div>
        </div>
        <div class="checkbox-row" style="margin-top:10px;">
          <label class="chk-pill"><input id="vf_cw" type="checkbox" ${v.enableCritWave?'checked':''}/> Aktifkan Crit Wave</label>
          <label class="chk-pill"><input id="vf_ss" type="checkbox" ${v.enableScreenShake?'checked':''}/> Aktifkan Screen Shake</label>
        </div>
      </div>
    </div>
    <div class="card">
      <div class="card-header"><h3>Galeri Proyektil &amp; VFX Strips (${list.length})</h3><span class="pill pill-info">Combo VFX: ${a.comboVfx.length} file</span></div>
      <div class="card-body"><div class="media-grid">${cards}</div></div>
    </div>`;
}

async function saveVfxCfg() {
  const r = await api('/api/admin/game-config', {
    method: 'PUT',
    body: JSON.stringify({ vfx: {
      maxActiveVfxMobile: Number(document.getElementById('vf_mob').value),
      maxActiveVfxDesktop: Number(document.getElementById('vf_dk').value),
      projBaseFlightMs: Number(document.getElementById('vf_bf').value),
      projMsPerBlock: Number(document.getElementById('vf_mpb').value),
      projMinFlightMs: Number(document.getElementById('vf_min').value),
      projMaxFlightMs: Number(document.getElementById('vf_max').value),
      enableCritWave: document.getElementById('vf_cw').checked,
      enableScreenShake: document.getElementById('vf_ss').checked,
    }}),
  });
  if (r.ok) { cachedConfig = r.config; toast('VFX config tersimpan & dikirim ke client!', 'ok'); }
}

// === 10. SPRITES, MANIFEST & BRAND ===
async function renderSprites() {
  const a = await ensureAssets();
  const brandCards = a.brand.map((f) => `<div class="media-card"><b>${esc(f.name)}</b><span class="kpi-label">${f.sizeKb} KB</span><img class="brand-preview" src="/assets/brand/${encodeURIComponent(f.name)}" loading="lazy" /></div>`).join('');
  const list = a.mobSprites.filter((m) => !searchText || `${m.id} ${m.name} ${m.faction}`.toLowerCase().includes(searchText));
  const rows = list.map((m) => `<tr>
    <td><div class="mob-cell"><img class="mob-thumb" src="/assets/mobs/${m.id}/idle.png" loading="lazy" /><div><b>${esc(m.name)}</b><div style="font-size:11px;color:var(--hp-muted)">${m.id}</div></div></div></td>
    <td><span class="pill ${m.hasSheet25d?'pill-success':'pill-danger'}">${m.hasSheet25d?'✓ 5×4 WebP':'Miss'}</span></td>
    <td><input class="hp-input" style="width:74px;" id="sc_${m.id}" type="number" step="0.05" value="${m.scale}" /></td>
    <td><input class="hp-input" style="width:74px;" id="oy_${m.id}" type="number" value="${m.offset_y}" /></td>
    <td><input class="hp-input" style="width:150px;" id="tn_${m.id}" value="${esc(m.tint_p2)}" placeholder="hue-rotate(180deg)" /></td>
    <td><button class="btn btn-primary" onclick="saveManifest('${m.id}')">💾</button></td>
  </tr>`).join('');
  document.getElementById('tabContent').innerHTML = `
    <div class="card"><div class="card-header"><h3>Aset Brand, Splash, Rank Badges &amp; Emblems</h3></div><div class="card-body"><div class="media-grid">${brandCards}</div></div></div>
    <div class="card"><div class="card-header"><h3>Editor asset_manifest.json (${list.length})</h3></div><div class="card-body" style="padding:0;"><table class="hp-table"><thead><tr><th>Unit</th><th>Sheet</th><th>Scale</th><th>Offset Y</th><th>P2 CSS Tint</th><th>Save</th></tr></thead><tbody>${rows}</tbody></table></div></div>`;
}

async function saveManifest(mobId) {
  const r = await api(`/api/admin/asset-manifest/${encodeURIComponent(mobId)}`, {
    method: 'PUT',
    body: JSON.stringify({
      scale: Number(document.getElementById(`sc_${mobId}`).value),
      offset_y: Number(document.getElementById(`oy_${mobId}`).value),
      tint_p2: document.getElementById(`tn_${mobId}`).value,
    }),
  });
  if (r.ok) { cachedAssets = null; toast(`Manifest ${mobId} disimpan!`, 'ok'); }
}

// === 11. LIVE ROOMS ===
async function renderRooms() {
  const d = await api('/api/admin/rooms');
  const rows = (d.rooms || []).map((r) => `<tr>
    <td><b>${r.code}</b></td><td><span class="pill pill-info">${r.status}</span></td><td>${r.gameMode}</td><td>${r.arena}</td>
    <td>${esc(r.p1 || '-')}</td><td>${esc(r.p2 || '-')}</td><td>${r.elapsedSec}s</td><td>${r.unitCount}</td>
    <td><button class="btn btn-danger" onclick="closeRoom('${r.code}')">Tutup</button></td>
  </tr>`).join('');
  document.getElementById('tabContent').innerHTML = `<div class="card"><div class="card-header"><h3>Live Rooms (${d.rooms.length})</h3><button class="btn btn-primary" onclick="openBroadcastModal()">📣 Kirim Broadcast</button></div>
    <div class="card-body" style="padding:0;"><table class="hp-table"><thead><tr><th>Kode</th><th>Status</th><th>Mode</th><th>Arena</th><th>P1</th><th>P2</th><th>Durasi</th><th>Unit</th><th>Aksi</th></tr></thead><tbody>${rows || '<tr><td colspan="9" style="padding:18px;color:var(--hp-muted)">Tidak ada room aktif saat ini.</td></tr>'}</tbody></table></div></div>`;
}

async function closeRoom(code) {
  await api(`/api/admin/rooms/${encodeURIComponent(code)}`, { method: 'DELETE' });
  toast(`Room ${code} ditutup`, 'ok');
  renderRooms();
}

// === 12. REPORTS & ANTI-CHEAT ===
async function renderReports() {
  const d = await api('/api/admin/reports');
  const mRows = (d.matches || []).map((m) => `<tr>
    <td>${String(m.timestamp||'').slice(0,16).replace('T',' ')}</td><td><b>${m.roomCode}</b></td><td>${m.arena}</td>
    <td>${m.durationSec}s</td><td><b>${m.winner}</b></td><td>${m.aiLevel||'PvP'}</td>
  </tr>`).join('');
  const lRows = (d.ledger || []).map((l) => `<tr class="${l.isFlagged?'row-flagged':''}">
    <td>${esc(l.matchId)}</td><td><b>${esc(l.userId)}</b></td><td>${esc(l.opponentId||'-')}</td>
    <td>${l.pointsDelta}</td><td>${l.rpDelta}</td><td>${l.pairCount24h}</td>
    <td>${l.isFlagged ? `<button class="btn btn-danger" onclick="clearFlag('${esc(l.matchId)}','${esc(l.userId)}')">FLAG ✓ Clear</button>` : '<span class="pill pill-success">OK</span>'}</td>
  </tr>`).join('');
  document.getElementById('tabContent').innerHTML = `
    <div class="card"><div class="card-header"><h3>Riwayat Pertandingan (${d.matches.length})</h3><button class="btn" onclick="downloadCsv('matches')">⬇️ Export Matches CSV</button></div>
      <div class="card-body" style="padding:0;"><table class="hp-table"><thead><tr><th>Waktu</th><th>Room</th><th>Arena</th><th>Durasi</th><th>Winner</th><th>Mode</th></tr></thead><tbody>${mRows || '<tr><td colspan="6" style="padding:18px;color:var(--hp-muted)">Belum ada data.</td></tr>'}</tbody></table></div></div>
    <div class="card"><div class="card-header"><h3>Season Ledger &amp; Anti-Win-Trading (${d.ledger.length})</h3></div>
      <div class="card-body" style="padding:0;"><table class="hp-table"><thead><tr><th>Match ID</th><th>User</th><th>Lawan</th><th>Pt</th><th>RP</th><th>Pair 24h</th><th>Status</th></tr></thead><tbody>${lRows || '<tr><td colspan="7" style="padding:18px;color:var(--hp-muted)">Belum ada data.</td></tr>'}</tbody></table></div></div>`;
}

async function clearFlag(matchId, userId) {
  await api('/api/admin/ledger/clear-flag', { method: 'POST', body: JSON.stringify({ matchId, userId }) });
  toast('Flag dibersihkan', 'ok');
  renderReports();
}

async function downloadCsv(kind) {
  const res = await fetch(`/api/admin/export/${kind}`, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) return toast('Gagal export CSV', 'err');
  const blob = await res.blob();
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `pocket-legions-${kind}.csv`;
  a.click();
  toast(`Export ${kind}.csv berhasil!`, 'ok');
}

checkStatus();
if (token) showApp();
