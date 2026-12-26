    // Web Audio API Sound Effects (zero external files)
    let audioCtx = null;
    let isMuted = localStorage.getItem('fw_muted') === '1';
    const btnMuteEl = document.getElementById('btnMute');
    btnMuteEl.textContent = isMuted ? '🔇' : '🔊';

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

    function playShootSfx(rangeType, isLegendary, isCrit = false) {
      const now = performance.now();
      if (now - lastShotSfxTime < 75) return; // avoid spam when many units fire
      lastShotSfxTime = now;
      if (isCrit) {
        playTone(540, 140, 0.16, 'sawtooth', 0.06, 0);
        playTone(880, 1200, 0.1, 'triangle', 0.04, 0.02);
      } else if (isLegendary) {
        playTone(320, 95, 0.14, 'sawtooth', 0.045);
      } else if (rangeType === 'melee') {
        playTone(210, 85, 0.08, 'triangle', 0.04);
      } else if (rangeType === 'long') {
        playTone(620, 220, 0.1, 'square', 0.025);
      } else {
        playTone(460, 260, 0.07, 'sine', 0.03);
      }
    }

    function playSpawnSfx(isLegendary) {
      if (isLegendary) {
        playTone(392, 392, 0.18, 'triangle', 0.065, 0);
        playTone(523, 523, 0.2, 'triangle', 0.065, 0.08);
        playTone(784, 784, 0.32, 'triangle', 0.075, 0.16);
      } else {
        playTone(340, 520, 0.08, 'sine', 0.04);
      }
    }

    function playSellSfx() {
      playTone(880, 1180, 0.08, 'sine', 0.05, 0);
      playTone(1320, 1560, 0.12, 'sine', 0.05, 0.07);
    }

    function playGameOverSfx(won) {
      if (won) {
        playTone(523, 523, 0.14, 'triangle', 0.07, 0);
        playTone(659, 659, 0.14, 'triangle', 0.07, 0.12);
        playTone(784, 784, 0.16, 'triangle', 0.07, 0.24);
        playTone(1046, 1046, 0.35, 'triangle', 0.08, 0.38);
      } else {
        playTone(392, 330, 0.2, 'sawtooth', 0.04, 0);
        playTone(311, 220, 0.35, 'sawtooth', 0.04, 0.18);
      }
    }

    window.addEventListener('pointerdown', () => ensureAudio(), { once: true });

    btnMuteEl.addEventListener('click', () => {
      isMuted = !isMuted;
      localStorage.setItem('fw_muted', isMuted ? '1' : '0');
      btnMuteEl.textContent = isMuted ? '🔇' : '🔊';
      if (!isMuted) playTone(520, 660, 0.08, 'sine', 0.04);
    });

    const btnRoomEl = document.getElementById('btnRoom');
    const roomOverlayEl = document.getElementById('roomOverlay');
    const currentRoomDisplayEl = document.getElementById('currentRoomDisplay');
    const roomInputEl = document.getElementById('roomInput');

