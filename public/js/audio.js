    // Hybrid Audio Engine: compact local WAV files for big events + layered Web Audio API for fast actions!
    let audioCtx = null;
    let isMuted = localStorage.getItem('fw_muted') === '1';
    const SFX_FILES = {
      boss_spawn: '/assets/audio/boss_spawn.wav',
      victory: '/assets/audio/victory.wav',
      defeat: '/assets/audio/defeat.wav',
      ult_cast: '/assets/audio/ult_cast.wav',
      bomb_blast: '/assets/audio/bomb_blast.wav',
      spawn_legendary: '/assets/audio/spawn_legendary.wav',
      combo_activate: '/assets/audio/combo_activate.wav',
      combo_denied: '/assets/audio/combo_denied.wav',
      rank_up: '/assets/audio/rank_up.wav',
    };
    const sfxPool = new Map();
    const btnMuteEl = document.getElementById('btnMute');
    const setMuteIcon = () => {
      if (!btnMuteEl) return;
      btnMuteEl.innerHTML = typeof plIcon === 'function' ? plIcon(isMuted ? 'soundOff' : 'sound') : (isMuted ? '🔇' : '🔊');
    };
    setMuteIcon();

    function playSfxFile(name, volume = 0.65, fallbackFn = null) {
      if (isMuted) return;
      const src = SFX_FILES[name];
      if (!src) {
        if (fallbackFn) fallbackFn();
        return;
      }
      try {
        let base = sfxPool.get(name);
        if (!base) {
          base = new Audio(src);
          base.preload = 'auto';
          sfxPool.set(name, base);
        }
        const inst = base.paused ? base : base.cloneNode();
        inst.volume = Math.max(0, Math.min(1, volume));
        inst.currentTime = 0;
        const p = inst.play();
        if (p && typeof p.catch === 'function') {
          p.catch(() => { if (fallbackFn) fallbackFn(); });
        }
      } catch {
        if (fallbackFn) fallbackFn();
      }
    }

    function ensureAudio() {
      if (isMuted) return null;
      if (!audioCtx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (AC) audioCtx = new AC();
      }
      if (audioCtx && audioCtx.state === 'suspended') {
        audioCtx.resume().catch(() => {});
      }
      return audioCtx;
    }

    function playTone(freq, endFreq, duration, type = 'sine', gain = 0.06, delay = 0) {
      const ctx = ensureAudio();
      if (!ctx) return;
      const t = ctx.currentTime + delay;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, t);
      if (endFreq !== freq) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), t + duration);
      }
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(gain, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + duration);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + duration + 0.02);
    }

    function playShootSfx(rangeType, isLegendary, isCrit = false, faction = '', mobId = '') {
      const now = performance.now();
      if (now - lastShotSfxTime < 72) return; // avoid spam when many units fire
      lastShotSfxTime = now;
      if (isCrit) {
        playTone(540, 140, 0.16, 'sawtooth', 0.065, 0);
        playTone(920, 1320, 0.11, 'triangle', 0.045, 0.02);
      } else if (isLegendary) {
        playTone(320, 95, 0.15, 'sawtooth', 0.05);
        playTone(640, 260, 0.09, 'triangle', 0.028, 0.02);
      } else if (rangeType === 'melee' || rangeType === 'short') {
        playTone(230, 82, 0.09, 'triangle', 0.045);
        if (faction === 'worm') playTone(145, 65, 0.08, 'sawtooth', 0.022, 0.01);
      } else if (faction === 'robot' || rangeType === 'long') {
        playTone(720, 260, 0.09, 'square', 0.024);
      } else if (faction === 'plant' || faction === 'zombie') {
        playTone(380, 190, 0.09, 'sine', 0.036);
        playTone(520, 310, 0.06, 'triangle', 0.018, 0.02);
      } else if (faction === 'worm') {
        playTone(290, 125, 0.11, 'sawtooth', 0.026);
      } else {
        playTone(460, 260, 0.075, 'sine', 0.032);
      }
    }

    function playSpawnSfx(isLegendary) {
      if (isLegendary) {
        playSfxFile('spawn_legendary', 0.58, () => {
          playTone(392, 392, 0.18, 'triangle', 0.065, 0);
          playTone(523, 523, 0.2, 'triangle', 0.065, 0.08);
          playTone(784, 784, 0.32, 'triangle', 0.075, 0.16);
        });
      } else {
        playTone(340, 540, 0.08, 'sine', 0.042);
      }
    }

    function playBossSpawnSfx() {
      playSfxFile('boss_spawn', 0.72, () => {
        playTone(110, 72, 0.6, 'sawtooth', 0.08, 0);
        playTone(293, 220, 0.45, 'triangle', 0.05, 0.12);
      });
    }

    function playUltSfx() {
      playSfxFile('ult_cast', 0.68, () => {
        playTone(220, 880, 0.25, 'triangle', 0.06, 0);
        playTone(660, 220, 0.28, 'sawtooth', 0.05, 0.18);
      });
    }

    function playBombSfx() {
      playSfxFile('bomb_blast', 0.72, () => {
        playTone(150, 42, 0.35, 'sawtooth', 0.08, 0);
      });
    }

    function playComboActivateSfx() {
      playSfxFile('combo_activate', 0.55, () => {
        playTone(659, 880, 0.12, 'triangle', 0.05, 0);
        playTone(988, 1318, 0.16, 'sine', 0.045, 0.08);
      });
    }

    function playComboDeniedSfx() {
      playSfxFile('combo_denied', 0.6, () => {
        playTone(320, 110, 0.2, 'square', 0.045, 0);
      });
    }

    function playRankUpSfx() {
      playSfxFile('rank_up', 0.82, () => {
        playTone(523, 523, 0.16, 'triangle', 0.07, 0);
        playTone(659, 659, 0.16, 'triangle', 0.07, 0.12);
        playTone(784, 784, 0.18, 'triangle', 0.07, 0.24);
        playTone(1046, 1046, 0.42, 'triangle', 0.08, 0.36);
      });
    }

    function playSellSfx() {
      playTone(880, 1180, 0.08, 'sine', 0.05, 0);
      playTone(1320, 1560, 0.12, 'sine', 0.05, 0.07);
    }

    function playGameOverSfx(won) {
      playSfxFile(won ? 'victory' : 'defeat', 0.7, () => {
        if (won) {
          playTone(523, 523, 0.14, 'triangle', 0.07, 0);
          playTone(659, 659, 0.14, 'triangle', 0.07, 0.12);
          playTone(784, 784, 0.16, 'triangle', 0.07, 0.24);
          playTone(1046, 1046, 0.35, 'triangle', 0.08, 0.38);
        } else {
          playTone(392, 330, 0.2, 'sawtooth', 0.04, 0);
          playTone(311, 220, 0.35, 'sawtooth', 0.04, 0.18);
        }
      });
    }

    function playReactionSfx() {
      playTone(660, 1180, 0.12, 'triangle', 0.07, 0);
      playTone(320, 90, 0.22, 'sawtooth', 0.06, 0.04);
    }

    function playCountdownSfx(count) {
      if (count > 0) {
        playTone(440, 440, 0.12, 'square', 0.055);
      } else {
        playTone(587, 880, 0.24, 'sawtooth', 0.075);
      }
    }

    // Dual-Track BGM Engine (bgm_idle.mp3 for non-battle, bgm_battle.mp3 for battle)
    // Lazy-loaded with preload="none" & excluded from SW precache to keep mobile loads fast!
    let bgmEnabled = localStorage.getItem('fw_bgm') !== '0';
    let BGM_VOLUME = 0.12;
    let SFX_MASTER_VOL = 0.72;
    const BGM_SRC = {
      idle: '/assets/music/bgm_idle.mp3',
      battle: '/assets/music/bgm_battle.mp3',
    };
    window.applyRuntimeGameConfig = function applyRuntimeGameConfig(cfg) {
      if (cfg?.audio) {
        if (Number.isFinite(Number(cfg.audio.bgmVolume))) {
          BGM_VOLUME = Math.max(0, Math.min(1, Number(cfg.audio.bgmVolume)));
          Object.values(bgmTracks).forEach((a) => { if (!a.paused) a.volume = BGM_VOLUME; });
        }
        if (Number.isFinite(Number(cfg.audio.sfxVolume))) {
          SFX_MASTER_VOL = Math.max(0, Math.min(1, Number(cfg.audio.sfxVolume)));
        }
        if (cfg.audio.bgmIdleUrl) BGM_SRC.idle = cfg.audio.bgmIdleUrl;
        if (cfg.audio.bgmBattleUrl) BGM_SRC.battle = cfg.audio.bgmBattleUrl;
      }
      if (cfg?.vfx && typeof window.applyRuntimeVfxConfig === 'function') {
        window.applyRuntimeVfxConfig(cfg.vfx);
      }
    };
    fetch('/api/game-config').then((r) => r.json()).then((c) => window.applyRuntimeGameConfig(c)).catch(() => {});
    const bgmTracks = {};
    let bgmCurrentTrack = 'idle';
    let bgmUnlocked = false;
    let bgmFadeTimers = {};
    let bgmFallbackTimer = null;
    let bgmStep = 0;
    const BGM_MELODY = [262, 330, 392, 523, 392, 330, 294, 349, 440, 587, 440, 349, 330, 392, 494, 659];
    const BGM_BASS   = [131, 131, 131, 131, 147, 147, 147, 147, 165, 165, 165, 165, 196, 196, 196, 196];
    const btnBgmEl = document.getElementById('btnBgm');
    const setBgmIcon = () => {
      const iconHtml = typeof plIcon === 'function' ? plIcon(bgmEnabled ? 'music' : 'musicOff') : (bgmEnabled ? '🎵' : '🔇');
      if (btnBgmEl) btnBgmEl.innerHTML = iconHtml;
      document.querySelectorAll('.js-bgm-toggle').forEach((el) => {
        el.innerHTML = iconHtml;
      });
    };
    const syncMuteIcons = () => {
      const iconHtml = typeof plIcon === 'function' ? plIcon(isMuted ? 'soundOff' : 'sound') : (isMuted ? '🔇' : '🔊');
      if (btnMuteEl) btnMuteEl.innerHTML = iconHtml;
      document.querySelectorAll('.js-sfx-toggle').forEach((el) => {
        el.innerHTML = iconHtml;
      });
    };
    setBgmIcon();
    syncMuteIcons();

    function getBgmAudio(name) {
      if (bgmTracks[name]) return bgmTracks[name];
      const src = BGM_SRC[name];
      if (!src) return null;
      const a = new Audio();
      a.src = src;
      a.loop = true;
      a.preload = 'none';
      a.volume = 0;
      bgmTracks[name] = a;
      return a;
    }

    function fadeAudioTo(name, targetVol, durationMs = 650, pauseAtZero = false) {
      const a = bgmTracks[name];
      if (!a) return;
      if (bgmFadeTimers[name]) {
        clearInterval(bgmFadeTimers[name]);
        delete bgmFadeTimers[name];
      }
      const steps = Math.max(1, Math.round(durationMs / 45));
      const startVol = a.volume;
      let step = 0;
      bgmFadeTimers[name] = setInterval(() => {
        step++;
        const t = Math.min(1, step / steps);
        a.volume = Math.max(0, Math.min(1, startVol + (targetVol - startVol) * t));
        if (t >= 1) {
          clearInterval(bgmFadeTimers[name]);
          delete bgmFadeTimers[name];
          if (pauseAtZero && targetVol <= 0.001) {
            try { a.pause(); } catch {}
          }
        }
      }, 45);
    }

    function stopChiptuneFallback() {
      if (bgmFallbackTimer) {
        clearInterval(bgmFallbackTimer);
        bgmFallbackTimer = null;
      }
    }

    function startChiptuneFallback() {
      if (bgmFallbackTimer || !bgmEnabled) return;
      bgmFallbackTimer = setInterval(() => {
        if (!bgmEnabled || isMuted) return;
        const ctx = ensureAudio();
        if (!ctx) return;
        const i = bgmStep % BGM_MELODY.length;
        playTone(BGM_MELODY[i], BGM_MELODY[i], 0.16, 'triangle', 0.008, 0);
        if (i % 2 === 0) playTone(BGM_BASS[i], BGM_BASS[i], 0.22, 'sine', 0.010, 0);
        bgmStep++;
      }, 260);
    }

    function applyBgmPlayback() {
      if (!bgmUnlocked) return;
      if (!bgmEnabled) {
        stopChiptuneFallback();
        Object.keys(bgmTracks).forEach((k) => fadeAudioTo(k, 0, 350, true));
        return;
      }
      const activeName = bgmCurrentTrack === 'battle' ? 'battle' : 'idle';
      const otherName = activeName === 'battle' ? 'idle' : 'battle';
      if (bgmTracks[otherName]) {
        fadeAudioTo(otherName, 0, 650, true);
      }
      const a = getBgmAudio(activeName);
      if (!a) return;
      const p = a.play();
      if (p && typeof p.then === 'function') {
        p.then(() => {
          stopChiptuneFallback();
          fadeAudioTo(activeName, BGM_VOLUME, 650, false);
        }).catch(() => {
          startChiptuneFallback();
        });
      } else {
        stopChiptuneFallback();
        fadeAudioTo(activeName, BGM_VOLUME, 650, false);
      }
    }

    function setBgmTrack(trackName) {
      const next = trackName === 'battle' ? 'battle' : 'idle';
      if (next === bgmCurrentTrack && bgmTracks[next] && !bgmTracks[next].paused) return;
      bgmCurrentTrack = next;
      applyBgmPlayback();
    }

    function unlockAndStartBgm() {
      bgmUnlocked = true;
      ensureAudio();
      applyBgmPlayback();
    }

    function startBgmLoop() {
      unlockAndStartBgm();
    }

    function toggleBgm() {
      bgmEnabled = !bgmEnabled;
      localStorage.setItem('fw_bgm', bgmEnabled ? '1' : '0');
      bgmUnlocked = true;
      setBgmIcon();
      if (bgmEnabled) ensureAudio();
      applyBgmPlayback();
    }

    function toggleMute() {
      isMuted = !isMuted;
      localStorage.setItem('fw_muted', isMuted ? '1' : '0');
      syncMuteIcons();
      if (!isMuted) playTone(520, 660, 0.08, 'sine', 0.04);
    }

    if (btnBgmEl) btnBgmEl.addEventListener('click', toggleBgm);
    window.addEventListener('pointerdown', unlockAndStartBgm, { once: true });
    window.addEventListener('keydown', unlockAndStartBgm, { once: true });

    btnMuteEl.addEventListener('click', toggleMute);

    const btnRoomEl = document.getElementById('btnRoom');
    const roomOverlayEl = document.getElementById('roomOverlay');
    const currentRoomDisplayEl = document.getElementById('currentRoomDisplay');
    const roomInputEl = document.getElementById('roomInput');

