// Procedural Web Audio API sound effects + Automatic OneShot OST background playlist

export interface MusicTrack {
  id: string;
  title: string;
  sources: string[];
}

const ONESHOT_PLAYLIST: MusicTrack[] = [
  {
    id: 'distant',
    title: 'OneShot OST - Distant',
    sources: [
      './audio/OneShot OST - Distant.mp3',
      './audio/distant.mp3',
      './audio/distant.ogg',
      './audio/Distant.mp3',
    ],
  },
];

// Fallback atmospheric progression when local MP3/OGG file is not available
const FALLBACK_PROGRESSIONS: {
  bass: number;
  pad: number[];
  melody: number[];
  stepMs: number;
  wave: OscillatorType;
}[] = [
  // Distant: nostalgic slow chime
  {
    bass: 87.31,
    pad: [174.61, 220.0, 261.63, 329.63],
    melody: [523.25, 659.25, 587.33, 440.0, 523.25, 783.99],
    stepMs: 520,
    wave: 'sine',
  },
];

class SoundEngine {
  private ctx: AudioContext | null = null;
  private sfxMuted = false;
  private musicPlaying = false;
  private musicTimer: number | null = null;
  private fallbackStep = 0;
  private trackIndex = 0;
  private sourceIndex = 0;
  private loadToken = 0;
  private audioEl: HTMLAudioElement | null = null;
  private fadeTimer: number | null = null;
  private listeners = new Set<() => void>();
  private missingTracksCount = 0;
  private usingFallbackSynth = false;

  constructor() {
    try {
      this.sfxMuted = localStorage.getItem('fc_sfx_muted') === '1';
    } catch {
      this.sfxMuted = false;
    }
  }

  private emitMusicChange() {
    for (const fn of this.listeners) fn();
  }

  subscribeMusic(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  getCurrentTrackTitle(): string {
    return ONESHOT_PLAYLIST[this.trackIndex]?.title || ONESHOT_PLAYLIST[0].title;
  }

  private ensureCtx(fromUserGesture = true): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx && fromUserGesture) {
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (Ctx) {
        try {
          this.ctx = new Ctx();
        } catch {
          return null;
        }
      }
    }
    if (!this.ctx) return null;
    if (this.ctx.state === 'suspended' && fromUserGesture) {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private withRunningCtx(fromUserGesture: boolean, fn: (ctx: AudioContext) => void) {
    const ctx = this.ensureCtx(fromUserGesture);
    if (!ctx) return;
    if (ctx.state === 'running') {
      fn(ctx);
      return;
    }
    if (fromUserGesture && ctx.state === 'suspended') {
      ctx
        .resume()
        .then(() => {
          if (this.ctx && this.ctx.state === 'running' && !this.sfxMuted) {
            fn(this.ctx);
          }
        })
        .catch(() => {});
    }
  }

  isSfxMuted(): boolean {
    return this.sfxMuted;
  }

  isMusicPlaying(): boolean {
    return this.musicPlaying;
  }

  toggleSfx(): boolean {
    this.sfxMuted = !this.sfxMuted;
    try {
      localStorage.setItem('fc_sfx_muted', this.sfxMuted ? '1' : '0');
    } catch {}
    if (!this.sfxMuted) this.playClick();
    return this.sfxMuted;
  }

  toggleMusic(): boolean {
    if (this.musicPlaying) {
      this.stopMusic();
    } else {
      this.startMusic();
    }
    return this.musicPlaying;
  }

  private ensureAudioEl(): HTMLAudioElement | null {
    if (typeof window === 'undefined' || typeof Audio === 'undefined') return null;
    if (!this.audioEl) {
      const audio = new Audio();
      audio.preload = 'auto';
      audio.loop = true;
      audio.volume = 0;
      audio.addEventListener('pause', () => {
        if (this.musicPlaying && !this.usingFallbackSynth && !audio.ended) {
          this.musicPlaying = false;
          if (this.fadeTimer !== null) {
            window.clearInterval(this.fadeTimer);
            this.fadeTimer = null;
          }
          this.emitMusicChange();
        }
      });
      this.audioEl = audio;
    }
    return this.audioEl;
  }

  private fadeInAudio(audio: HTMLAudioElement, targetVol = 0.025) {
    if (this.fadeTimer !== null) {
      window.clearInterval(this.fadeTimer);
      this.fadeTimer = null;
    }
    let currentVol = 0.002;
    audio.volume = currentVol;
    this.fadeTimer = window.setInterval(() => {
      if (!this.musicPlaying || !this.audioEl) {
        if (this.fadeTimer !== null) window.clearInterval(this.fadeTimer);
        this.fadeTimer = null;
        return;
      }
      currentVol = Math.min(targetVol, currentVol + 0.003);
      audio.volume = currentVol;
      if (currentVol >= targetVol && this.fadeTimer !== null) {
        window.clearInterval(this.fadeTimer);
        this.fadeTimer = null;
      }
    }, 60);
  }

  private playCurrentTrack() {
    if (!this.musicPlaying) return;
    const audio = this.ensureAudioEl();
    if (!audio) {
      this.startFallbackSynth();
      return;
    }

    const track = ONESHOT_PLAYLIST[this.trackIndex];
    const src = track.sources[this.sourceIndex];
    if (!src) {
      this.handleSourceError(this.loadToken);
      return;
    }

    const token = ++this.loadToken;
    this.usingFallbackSynth = false;
    this.stopFallbackSynth();

    audio.onerror = () => {
      if (token !== this.loadToken || !this.musicPlaying) return;
      this.handleSourceError(token);
    };

    audio.src = src;
    audio.load();
    audio
      .play()
      .then(() => {
        if (token !== this.loadToken || !this.musicPlaying) return;
        this.missingTracksCount = 0;
        this.fadeInAudio(audio);
        this.emitMusicChange();
      })
      .catch((err: unknown) => {
        if (token !== this.loadToken || !this.musicPlaying) return;
        const errName = (err as { name?: string } | null)?.name;
        if (errName === 'AbortError') return;
        if (errName === 'NotAllowedError') {
          this.stopMusic();
          return;
        }
        this.handleSourceError(token);
      });
  }

  private handleSourceError(token: number) {
    if (token !== this.loadToken || !this.musicPlaying) return;
    const track = ONESHOT_PLAYLIST[this.trackIndex];
    if (this.sourceIndex + 1 < track.sources.length) {
      this.sourceIndex += 1;
      this.playCurrentTrack();
      return;
    }

    this.missingTracksCount += 1;
    if (this.missingTracksCount >= ONESHOT_PLAYLIST.length) {
      // None of the local audio files exist yet - seamlessly play OneShot-inspired ambient synth
      this.startFallbackSynth();
      return;
    }

    this.advanceTrack();
  }

  private advanceTrack() {
    this.trackIndex = (this.trackIndex + 1) % ONESHOT_PLAYLIST.length;
    this.sourceIndex = 0;
    this.emitMusicChange();
    this.playCurrentTrack();
  }

  private startMusic() {
    this.musicPlaying = true;
    this.missingTracksCount = 0;
    this.sourceIndex = 0;
    this.emitMusicChange();
    this.playCurrentTrack();
  }

  private startFallbackSynth() {
    if (!this.musicPlaying || this.usingFallbackSynth) return;
    const ctx = this.ensureCtx();
    if (!ctx) return;
    this.loadToken += 1;
    if (this.audioEl) this.audioEl.onerror = null;
    this.usingFallbackSynth = true;
    this.fallbackStep = 0;

    const scheduleNext = () => {
      if (!this.musicPlaying || !this.usingFallbackSynth || !this.ctx) return;
      const prog = FALLBACK_PROGRESSIONS[this.trackIndex % FALLBACK_PROGRESSIONS.length];
      if (this.ctx.state !== 'running') {
        this.ctx.resume().catch(() => {});
        this.musicTimer = window.setTimeout(scheduleNext, prog.stepMs);
        return;
      }
      const now = this.ctx.currentTime;

      // Play pad & bass every 6 melody steps
      if (this.fallbackStep % 6 === 0) {
        const padDur = (prog.stepMs * 6) / 1000;
        const sub = this.ctx.createOscillator();
        const subGain = this.ctx.createGain();
        const subFilter = this.ctx.createBiquadFilter();
        sub.type = 'sine';
        sub.frequency.setValueAtTime(prog.bass, now);
        subFilter.type = 'lowpass';
        subFilter.frequency.setValueAtTime(220, now);
        subGain.gain.setValueAtTime(0.0001, now);
        subGain.gain.linearRampToValueAtTime(0.02, now + 0.25);
        subGain.gain.exponentialRampToValueAtTime(0.0008, now + padDur);
        sub.connect(subFilter);
        subFilter.connect(subGain);
        subGain.connect(this.ctx.destination);
        sub.start(now);
        sub.stop(now + padDur + 0.05);

        prog.pad.forEach((freq, idx) => {
          if (!this.ctx) return;
          const osc = this.ctx.createOscillator();
          const gain = this.ctx.createGain();
          const filter = this.ctx.createBiquadFilter();
          osc.type = idx % 2 === 0 ? 'triangle' : 'sine';
          osc.frequency.setValueAtTime(freq, now);
          osc.detune.setValueAtTime((idx - 1.5) * 4, now);
          filter.type = 'lowpass';
          filter.frequency.setValueAtTime(600, now);
          gain.gain.setValueAtTime(0.0001, now);
          gain.gain.linearRampToValueAtTime(0.013, now + 0.35);
          gain.gain.exponentialRampToValueAtTime(0.0006, now + padDur);
          osc.connect(filter);
          filter.connect(gain);
          gain.connect(this.ctx.destination);
          osc.start(now + idx * 0.05);
          osc.stop(now + padDur + 0.06);
        });
      }

      // Melodic note for the current track
      const noteFreq = prog.melody[this.fallbackStep % prog.melody.length];
      {
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        const filter = this.ctx.createBiquadFilter();
        osc.type = prog.wave;
        osc.frequency.setValueAtTime(noteFreq, now);
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(prog.wave === 'square' ? 900 : 1800, now);
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.linearRampToValueAtTime(prog.wave === 'square' ? 0.009 : 0.016, now + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + Math.max(0.28, prog.stepMs / 1000));
        osc.connect(filter);
        filter.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start(now);
        osc.stop(now + Math.max(0.32, prog.stepMs / 1000 + 0.05));
      }

      this.fallbackStep += 1;
      // Switch to next track in playlist every 24 notes (~10-14s)
      if (this.fallbackStep >= 24) {
        this.fallbackStep = 0;
        this.trackIndex = (this.trackIndex + 1) % ONESHOT_PLAYLIST.length;
        this.emitMusicChange();
      }

      this.musicTimer = window.setTimeout(scheduleNext, prog.stepMs);
    };

    scheduleNext();
    this.emitMusicChange();
  }

  private stopFallbackSynth() {
    this.usingFallbackSynth = false;
    if (this.musicTimer !== null) {
      window.clearTimeout(this.musicTimer);
      this.musicTimer = null;
    }
  }

  private stopMusic() {
    this.musicPlaying = false;
    this.loadToken += 1;
    this.stopFallbackSynth();
    if (this.fadeTimer !== null) {
      window.clearInterval(this.fadeTimer);
      this.fadeTimer = null;
    }
    if (this.audioEl) {
      this.audioEl.onerror = null;
      this.audioEl.pause();
      this.audioEl.volume = 0;
    }
    this.emitMusicChange();
  }

  playHover() {
    if (this.sfxMuted) return;
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(523.25, now); // C5 in F major
    osc.frequency.exponentialRampToValueAtTime(587.33, now + 0.045);
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(950, now);
    gain.gain.setValueAtTime(0.009, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.055);
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.06);
  }

  playClick() {
    if (this.sfxMuted) return;
    this.withRunningCtx(true, (ctx) => {
      const now = ctx.currentTime;
      // Soft warm felt-piano / kalimba tap in F major (F4 + gentle F3 body)
      const osc = ctx.createOscillator();
      const body = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(349.23, now); // F4
      osc.frequency.exponentialRampToValueAtTime(440.0, now + 0.04); // A4

      body.type = 'triangle';
      body.frequency.setValueAtTime(174.61, now); // F3 warm thump

      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(860, now);

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.036, now + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.11);

      osc.connect(filter);
      body.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);

      osc.start(now);
      body.start(now);
      osc.stop(now + 0.12);
      body.stop(now + 0.12);
    });
  }

  playPop() {
    if (this.sfxMuted) return;
    this.withRunningCtx(true, (ctx) => {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(523.25, now); // C5
      osc.frequency.exponentialRampToValueAtTime(698.46, now + 0.06); // F5
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(1100, now);
      gain.gain.setValueAtTime(0.028, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.095);
      osc.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.1);
    });
  }

  playPurr() {
    if (this.sfxMuted) return;
    this.withRunningCtx(true, (ctx) => {
      const notes = [392.0, 493.88, 587.33, 783.99];
      notes.forEach((freq, i) => {
        const now = ctx.currentTime + i * 0.045;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now);
        osc.frequency.exponentialRampToValueAtTime(freq * 1.04, now + 0.11);
        gain.gain.setValueAtTime(0.032, now);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.15);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.16);
      });
    });
  }

  playMunch() {
    if (this.sfxMuted) return;
    this.withRunningCtx(false, (ctx) => {
      [0, 0.08, 0.16].forEach((offset, i) => {
        const now = ctx.currentTime + offset;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'square';
        osc.frequency.setValueAtTime(220 + i * 90, now);
        osc.frequency.exponentialRampToValueAtTime(120, now + 0.055);
        gain.gain.setValueAtTime(0.03, now);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.06);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.065);
      });
    });
  }

  playSuccess() {
    if (this.sfxMuted) return;
    this.withRunningCtx(false, (ctx) => {
      // Soft nostalgic Fmaj7 chime matching OneShot - Distant
      const notes = [349.23, 440.0, 523.25, 659.25];
      notes.forEach((freq, i) => {
        const now = ctx.currentTime + i * 0.075;
        const osc = ctx.createOscillator();
        const filter = ctx.createBiquadFilter();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now);
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(1150, now);
        gain.gain.setValueAtTime(0.03, now);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);
        osc.connect(filter);
        filter.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.3);
      });
    });
  }

  playStar(step: number) {
    if (this.sfxMuted) return;
    this.withRunningCtx(true, (ctx) => {
      const scale = [
        523.25, 587.33, 659.25, 698.46, 783.99, 880.0, 987.77, 1046.5, 1174.66, 1318.51,
      ];
      const idx = Math.max(0, Math.min(scale.length - 1, Math.round(step) - 1));
      const freq = scale[idx];
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now);
      gain.gain.setValueAtTime(0.032, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.18);
    });
  }

  playPulse() {
    if (this.sfxMuted) return;
    this.withRunningCtx(true, (ctx) => {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(165, now);
      osc.frequency.exponentialRampToValueAtTime(46, now + 0.24);
      gain.gain.setValueAtTime(0.055, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.27);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.29);
    });
  }

  playGlitch() {
    if (this.sfxMuted) return;
    this.withRunningCtx(false, (ctx) => {
      [0, 0.035, 0.07].forEach((offset) => {
        const now = ctx.currentTime + offset;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(280 + Math.random() * 680, now);
        gain.gain.setValueAtTime(0.02, now);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.032);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.036);
      });
    });
  }

  playKey() {
    if (this.sfxMuted) return;
    this.withRunningCtx(false, (ctx) => {
      const pentatonic = [349.23, 392.0, 440.0, 523.25];
      const freq = pentatonic[Math.floor(Math.random() * pentatonic.length)];
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now);
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(820, now);
      gain.gain.setValueAtTime(0.015, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.045);
      osc.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.05);
    });
  }
}

export const sound = new SoundEngine();
