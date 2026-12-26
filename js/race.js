/* ============================================================
 * race.js — 计时 / 计圈 / 过门判定 / 碰撞反馈 / 音效
 * ============================================================ */
(function (global) {
  'use strict';
  const FPV = global.FPV = global.FPV || {};

  class SoundEngine {
    constructor() { this.ctx = null; this.motor = null; this.motorGain = null; this.enabled = true; }
    ensure() {
      if (!this.enabled) return false;
      if (!this.ctx) {
        const AC = global.AudioContext || global.webkitAudioContext;
        if (!AC) return false;
        try {
          this.ctx = new AC();
          this.motor = this.ctx.createOscillator();
          this.motor.type = 'sawtooth';
          this.motor.frequency.value = 90;
          const filter = this.ctx.createBiquadFilter();
          filter.type = 'lowpass'; filter.frequency.value = 380;
          this.motorGain = this.ctx.createGain();
          this.motorGain.gain.value = 0;
          this.motor.connect(filter); filter.connect(this.motorGain); this.motorGain.connect(this.ctx.destination);
          this.motor.start();
        } catch (e) { return false; }
      }
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return true;
    }
    setEnabled(v) {
      this.enabled = v;
      if (this.motorGain && this.ctx) this.motorGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05);
    }
    updateMotor(throttle, armed) {
      if (!this.ctx || !this.motorGain) return;
      const g = this.enabled && armed ? 0.012 + throttle * 0.022 : 0;
      this.motorGain.gain.setTargetAtTime(g, this.ctx.currentTime, 0.06);
      this.motor.frequency.setTargetAtTime(80 + throttle * 160, this.ctx.currentTime, 0.06);
    }
    tone(freq, dur, type, vol, slideTo) {
      if (!this.ensure()) return;
      const t = this.ctx.currentTime;
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = type || 'sine';
      o.frequency.setValueAtTime(freq, t);
      if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(vol || 0.07, t + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(this.ctx.destination);
      o.start(t); o.stop(t + dur + 0.02);
    }
    gate() { this.tone(760, 0.12, 'sine', 0.06, 1180); }
    lap() { [660, 880, 1320].forEach((f, i) => setTimeout(() => this.tone(f, 0.16, 'triangle', 0.07), i * 110)); }
    arm(on) { this.tone(on ? 520 : 380, 0.09, 'square', 0.035, on ? 780 : 260); }
    crash(intensity) {
      if (!this.ensure()) return;
      const t = this.ctx.currentTime;
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = 'triangle';
      o.frequency.setValueAtTime(120 + Math.min(intensity, 10) * 12, t);
      o.frequency.exponentialRampToValueAtTime(36, t + 0.22);
      g.gain.setValueAtTime(Math.min(0.16, 0.04 + intensity * 0.012), t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.26);
      o.connect(g); g.connect(this.ctx.destination);
      o.start(t); o.stop(t + 0.28);
    }
  }

  class RaceManager {
    constructor(world, physics, config, callbacks) {
      this.world = world;
      this.physics = physics;
      this.cfg = config;
      this.cb = callbacks || {};
      this.sound = new SoundEngine();
      this.sound.setEnabled(config.soundEnabled);
      this.mode = config.gameMode === 'free' ? 'free' : 'practice';
      this.freeTime = 0;
      this.reset(true);
    }

    setMode(mode) {
      this.mode = mode === 'free' ? 'free' : 'practice';
      this.cfg.gameMode = this.mode;
      this.reset(false);
    }

    reset(clearBest) {
      this.running = false;
      this.startTime = 0;
      this.elapsed = 0;
      this.freeTime = 0;
      this.lap = 0;
      this.nextGate = 1;        // 从 G1 开始，回到 G0（起终点）完成一圈
      this.lastGate = 0;
      this.splits = [];
      this.collisions = 0;
      this.crashCount = 0;
      this.flash = 0;
      this.gateFlash = 0;
      this.lastEvent = '';
      this.lastEventTime = 0;
      this.lastCollisionLabel = '';
      if (clearBest) this.bestLap = null;
      this.world.setNextGate(this.mode === 'free' ? -1 : this.nextGate);
    }

    startTimer() {
      if (this.running) return;
      this.running = true;
      this.startTime = performance.now();
      this.elapsed = 0;
      this.splits = [];
    }

    stopTimer() { this.running = false; }

    format(ms) {
      if (ms === null || ms === undefined) return '--:--.---';
      const total = Math.max(0, Math.floor(ms));
      const m = Math.floor(total / 60000);
      const s = Math.floor((total % 60000) / 1000);
      const msec = total % 1000;
      return String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0') + '.' + String(msec).padStart(3, '0');
    }

    notify(text, kind) {
      this.lastEvent = text;
      this.lastEventTime = performance.now();
      if (this.cb.onEvent) this.cb.onEvent(text, kind || 'info');
    }

    onCollision(label, intensity) {
      this.collisions++;
      this.flash = Math.min(1, 0.35 + intensity * 0.09);
      this.world.shake = Math.min(1.2, 0.25 + intensity * 0.12);
      this.sound.crash(intensity);
      if (this.physics.crashed) this.crashCount++;
      const msg = this.physics.crashed
        ? `严重碰撞 · ${label}（按 R 重置）`
        : `碰撞 · ${label}（${intensity.toFixed(1)} m/s）`;
      this.notify(msg, 'danger');
    }

    onArm(on) {
      this.sound.arm(on);
      if (on) this.notify('电机已解锁 · 轻推油门起飞', 'ok');
      else { this.notify('电机已上锁', 'info'); this.stopTimer(); }
    }

    update(dt, prevPos, telemetry) {
      this.flash = Math.max(0, this.flash - dt * 2.0);
      this.gateFlash = Math.max(0, this.gateFlash - dt * 2.4);
      this.sound.updateMotor(telemetry.throttle, telemetry.armed);

      // 自由模式：只累计飞行时长，任意门均可自由穿越，不计时不计圈
      if (this.mode === 'free') {
        if (telemetry.armed && !telemetry.onGround) this.freeTime += dt * 1000;
        this.elapsed = this.freeTime;
        for (const g of this.world.gates) {
          if (this.world.checkGateCrossing(prevPos, this.physics.pos, g)) {
            this.gateFlash = 0.6;
            this.sound.gate();
            this.notify(`自由穿越 ${g.name}`, 'info');
            break;
          }
        }
        return;
      }

      if (this.running) this.elapsed = performance.now() - this.startTime;

      // 计时启动：解锁后第一次给油门
      if (!this.running && telemetry.armed && telemetry.throttle > 0.08) this.startTimer();

      // 过门判定
      const gate = this.world.gates[this.nextGate];
      if (gate && this.world.checkGateCrossing(prevPos, this.physics.pos, gate)) {
        this.lastGate = this.nextGate;
        this.splits.push({ gate: gate.id, time: this.elapsed });
        this.gateFlash = 1;
        if (this.nextGate === 0) {
          this.lap++;
          const lapTime = this.elapsed;
          if (this.bestLap === null || lapTime < this.bestLap) {
            this.bestLap = lapTime;
            this.sound.lap();
            this.notify(`第 ${this.lap} 圈完成 · ${this.format(lapTime)}  ★ 新纪录！`, 'success');
          } else {
            this.sound.gate();
            this.notify(`第 ${this.lap} 圈完成 · ${this.format(lapTime)}`, 'success');
          }
          this.startTime = performance.now();
          this.elapsed = 0;
          this.splits = [];
          this.nextGate = 1;
        } else {
          this.sound.gate();
          this.nextGate = (this.nextGate + 1) % this.world.gates.length;
          this.notify(`通过 ${gate.name} · ${this.format(this.elapsed)}`, 'ok');
        }
        this.world.setNextGate(this.nextGate);
      }
    }

    getState() {
      return {
        mode: this.mode,
        running: this.running,
        elapsed: this.elapsed,
        lap: this.lap,
        bestLap: this.bestLap,
        nextGate: this.nextGate,
        nextGateName: this.world.gates[this.nextGate] ? this.world.gates[this.nextGate].name : '—',
        gateCount: this.world.gates.length - 1,
        collisions: this.collisions,
        crashCount: this.crashCount,
        flash: this.flash,
        gateFlash: this.gateFlash,
        lastEvent: this.lastEvent,
        lastEventTime: this.lastEventTime,
        lastCollisionLabel: this.lastCollisionLabel
      };
    }
  }

  FPV.SoundEngine = SoundEngine;
  FPV.RaceManager = RaceManager;
})(window);
