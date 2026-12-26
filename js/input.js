/* ============================================================
 * input.js — 统一输入映射层
 * 支持：键盘 / 游戏手柄 / 遥控器(USB摇杆、WebSerial CRSF·SBUS·IBUS、虚拟遥控器)
 * 统一输出：throttle[0..1], yaw/pitch/roll[-1..1]
 * 特性：设备切换、按键/通道重映射、中位与行程校准、灵敏度/Expo、异常检测
 * ============================================================ */
(function (global) {
  'use strict';
  const FPV = global.FPV = global.FPV || {};
  const CHANNELS = FPV.CHANNELS;

  const RC_KEYWORDS = [
    'radiomaster', 'tx16s', 'tx12', 'opentx', 'open tx', 'edgetx', 'frsky', 'taranis',
    'spektrum', 'flysky', 'futaba', 'jumper', 'tbs ', 'crossfire', 'elrs', 'betaflight',
    'radio', 'transmitter', 'sbus', 'ibus', 'ppm', 'yuneec', 'rc joystick'
  ];
  const CONSOLE_KEYWORDS = ['xbox', 'playstation', 'dualshock', 'ds4', 'dualsense', 'xinput', 'nintendo'];

  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function isNum(v) { return typeof v === 'number' && Number.isFinite(v); }

  /* ---------- 串口协议解析：CRSF / SBUS / IBUS ---------- */
  function crc8Dvb(data, len) {
    let crc = 0;
    for (let i = 0; i < len; i++) {
      crc ^= data[i];
      for (let b = 0; b < 8; b++) crc = (crc & 0x80) ? ((crc << 1) ^ 0xD5) & 0xFF : (crc << 1) & 0xFF;
    }
    return crc;
  }

  function parseCrsf(buf) {
    if (buf.length < 4 || buf[0] !== 0xC8) return null;
    const len = buf[1];
    const total = len + 2;
    if (buf.length < total) return null;
    const frame = buf.slice(0, total);
    if (crc8Dvb(frame, total - 1) !== frame[total - 1]) return { error: 'CRSF CRC 校验失败' };
    const chunk = frame.slice(2, total - 1);
    if (chunk[0] !== 0x16 || chunk.length < 23) return null; // 0x16 = RC channels
    const ch = new Array(16);
    for (let i = 0; i < 16; i++) {
      const bit = i * 11;
      const byte = bit >> 3;
      const shift = bit & 7;
      const val = (chunk[1 + byte] | (chunk[2 + byte] << 8) | (chunk[3 + byte] << 16)) >> shift & 0x7FF;
      ch[i] = clamp((val - 172) / (1811 - 172), 0, 1);
    }
    return { channels: ch, consumed: total, protocol: 'CRSF' };
  }

  function parseSbus(buf) {
    if (buf.length < 25 || buf[0] !== 0x0F || buf[24] !== 0x00) return null;
    const ch = new Array(16);
    for (let i = 0; i < 16; i++) {
      const bit = i * 11;
      const byte = 1 + (bit >> 3);
      const shift = bit & 7;
      ch[i] = clamp(((buf[byte] | (buf[byte + 1] << 8) | (buf[byte + 2] << 16)) >> shift) / 2047, 0, 1);
    }
    return { channels: ch, consumed: 25, protocol: 'SBUS' };
  }

  function parseIbus(buf) {
    if (buf.length < 32 || buf[0] !== 0xF0 || buf[1] !== 0xDC) return null;
    const ch = [];
    for (let i = 0; i < 7; i++) {
      const v = buf[2 + i * 2] | (buf[3 + i * 2] << 8);
      ch.push(clamp((v - 1000) / 1000, 0, 1));
    }
    const sum = buf.slice(0, 30).reduce((a, b) => a + b, 0);
    const crc = buf[30] | (buf[31] << 8);
    if ((sum & 0xFFFF) !== crc) return { error: 'IBUS 校验失败' };
    return { channels: ch, consumed: 32, protocol: 'IBUS' };
  }

  function parseSerialFrame(buf, protocol) {
    if (protocol === 'crsf') return parseCrsf(buf);
    if (protocol === 'sbus') return parseSbus(buf);
    if (protocol === 'ibus') return parseIbus(buf);
    // auto：按帧头分派
    if (buf[0] === 0xC8) return parseCrsf(buf);
    if (buf[0] === 0x0F) return parseSbus(buf);
    if (buf[0] === 0xF0 && buf[1] === 0xDC) return parseIbus(buf);
    return null;
  }

  /* ---------- 输入管理器 ---------- */
  class InputManager {
    constructor(config, options) {
      this.cfg = config;
      this.opts = options || {};
      this.keys = new Set();
      this.prevFunc = {};
      this.lastTime = performance.now();
      this.lastActivity = performance.now();
      this.keyboardThrottle = 0;
      this.smoothed = { throttle: 0, yaw: 0, pitch: 0, roll: 0 };
      this.raw = { throttle: 0, yaw: 0, pitch: 0, roll: 0 };
      this.sticks = { throttle: 0, yaw: 0, pitch: 0, roll: 0 };
      this.commands = { throttle: 0, yaw: 0, pitch: 0, roll: 0 };
      this.channelValid = { throttle: true, yaw: true, pitch: true, roll: true };
      this.virtualSticks = { throttle: 0, yaw: 0, pitch: 0, roll: 0 };
      this.virtualButtons = [false, false, false, false, false];
      this.serial = {
        port: null, reader: null, reading: false,
        protocol: 'auto', baud: 420000,
        channels: null, lastFrame: 0, frameCount: 0, errorCount: 0, lastError: ''
      };
      this.connectionLost = false;
      this.signalWarning = '';
      this.devices = [];
      this.activeDeviceId = this.cfg.activeDevice || 'keyboard';
      this.manualDeviceChoice = false;
      this.knownGamepads = new Set();
      this.alertState = {};
      this._bindEvents();
      this._poll();
      this._pollTimer = setInterval(() => this._poll(), 25);
    }

    /* ---- 事件绑定 ---- */
    _bindEvents() {
      window.addEventListener('keydown', (e) => {
        // 在设置面板输入框内不拦截按键
        const tag = (e.target && e.target.tagName) || '';
        if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
        if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Tab'].includes(e.code)) {
          e.preventDefault();
        }
        this.keys.add(e.code);
        this.lastActivity = performance.now();
        // 键盘功能键用事件边沿触发，避免 25ms 轮询漏掉快速点按
        if (!e.repeat && this.activeDeviceId === 'keyboard') {
          const fns = this.cfg.profiles.keyboard.functions;
          for (const fn of ['arm', 'reset', 'mode', 'view', 'pause']) {
            if (fns[fn] === e.code && this.opts.onFunction) this.opts.onFunction(fn, 'keyboard');
          }
        }
      });
      window.addEventListener('keyup', (e) => { this.keys.delete(e.code); });
      window.addEventListener('blur', () => {
        this.keys.clear();
        this.virtualButtons.fill(false);
        this._alert('focus', 'warn', '窗口失去焦点，已释放所有按键；点击画面恢复控制');
      });
      window.addEventListener('focus', () => { this._clearAlert('focus'); });
      window.addEventListener('gamepadconnected', (e) => {
        if (!e.gamepad) return;
        this._onGamepadFound(e.gamepad);
        this._refreshDevices();
      });
      window.addEventListener('gamepaddisconnected', (e) => {
        if (e.gamepad) this.knownGamepads.delete(e.gamepad.index);
        this._alert('gp-' + e.gamepad.index, 'warn', `已断开：${e.gamepad.id.slice(0, 60)}`);
        this._refreshDevices();
      });
    }

    _alert(key, level, message) {
      const prev = this.alertState[key];
      if (prev && prev.message === message && prev.level === level) return;
      this.alertState[key] = { level, message, time: Date.now() };
      if (this.opts.onAlert) this.opts.onAlert(key, level, message);
    }
    _clearAlert(key) {
      if (!this.alertState[key]) return;
      delete this.alertState[key];
      if (this.opts.onAlert) this.opts.onAlert(key, 'clear', '');
    }

    /* ---- 设备发现与分类 ---- */
    _classifyGamepad(id) {
      const low = (id || '').toLowerCase();
      const isRc = RC_KEYWORDS.some(k => low.includes(k)) && !CONSOLE_KEYWORDS.some(k => low.includes(k));
      return isRc ? 'rc-usb' : 'gamepad';
    }

    _refreshDevices() {
      const list = [];
      list.push({
        id: 'keyboard', type: 'keyboard', profileKey: 'keyboard',
        label: '键盘', detail: 'WASD / 方向键 · 即插即用',
        connected: true, status: 'ok'
      });
      if (!navigator.getGamepads) {
        this._alert('gamepad-api', 'error',
          '当前浏览器不支持 Gamepad API（常见于微信/QQ内置浏览器或手机浏览器），请改用桌面版 Chrome / Edge / Firefox 打开');
      } else {
        this._clearAlert('gamepad-api');
      }
      const pads = navigator.getGamepads ? navigator.getGamepads() : [];
      const foundPads = [];
      for (let i = 0; i < pads.length; i++) {
        const gp = pads[i];
        if (!gp || !gp.connected) continue;
        const profileKey = this._classifyGamepad(gp.id);
        list.push({
          id: 'gamepad:' + gp.index, type: 'gamepad', profileKey, index: gp.index,
          label: (profileKey === 'rc-usb' ? '遥控器 USB · ' : '游戏手柄 · ') + gp.id.slice(0, 34),
          detail: `${gp.axes.length} 轴 / ${gp.buttons.length} 键`,
          connected: true, status: 'ok'
        });
        if (!this.knownGamepads.has(gp.index)) foundPads.push(gp);
      }
      const serialOk = !!this.serial.port;
      list.push({
        id: 'rc-serial', type: 'rc-serial', profileKey: 'rc-serial',
        label: '遥控器 · 串口接收机',
        detail: serialOk
          ? `已连接 ${this.serial.protocol.toUpperCase()} · ${this.serial.frameCount} 帧`
          : (navigator.serial ? '未连接 · 仅用于 USB-TTL 串口接收机' : '当前浏览器不支持 WebSerial（需桌面 Chrome/Edge + HTTPS 或 localhost）'),
        connected: serialOk,
        status: serialOk ? 'ok' : 'idle'
      });
      list.push({
        id: 'rc-virtual', type: 'rc-virtual', profileKey: 'rc-virtual',
        label: '虚拟遥控器 · 屏幕摇杆',
        detail: '无硬件时可用鼠标/触屏练习',
        connected: true, status: 'ok'
      });
      const prevId = this.activeDeviceId;
      const prevDev = this.devices.find(d => d.id === prevId);
      this.devices = list;
      for (const gp of foundPads) this._onGamepadFound(gp);
      if (!list.some(d => d.id === prevId)) {
        this.activeDeviceId = 'keyboard';
        this.cfg.activeDevice = 'keyboard';
        this.manualDeviceChoice = false;
        this._alert('disconnect', 'error',
          `控制设备「${prevDev ? prevDev.label.split(' · ')[0] : prevId}」已断开，已自动切换为键盘；请重新连接或手动切换`);
        if (this.opts.onDeviceChange) this.opts.onDeviceChange(this.devices[0]);
      }
      return list;
    }

    _onGamepadFound(gp) {
      this.knownGamepads.add(gp.index);
      const kind = this._classifyGamepad(gp.id) === 'rc-usb' ? '遥控器 USB' : '游戏手柄';
      this._alert('gp-' + gp.index, 'ok', `已检测到${kind}：${gp.id.slice(0, 56)}`);
      // 若用户此前未手动锁定设备，则自动切换到新接入的手柄/遥控器
      if (!this.manualDeviceChoice && this.activeDeviceId === 'keyboard') {
        this.activeDeviceId = 'gamepad:' + gp.index;
        this.cfg.activeDevice = this.activeDeviceId;
        this._clearAlert('disconnect');
        this._alert('gp-auto', 'ok', `已自动切换为${kind}，可直接操作摇杆；如需改回键盘请在「设置 → 设备」中切换`);
        if (this.opts.onDeviceChange) this.opts.onDeviceChange(this.getActiveDevice());
      }
    }

    rescanGamepads() {
      this._refreshDevices();
      const pads = this.devices.filter(d => d.type === 'gamepad');
      return {
        supported: !!navigator.getGamepads,
        secure: window.isSecureContext,
        count: pads.length,
        pads
      };
    }

    getDevices() { return this._refreshDevices(); }

    getActiveDevice() {
      return this.devices.find(d => d.id === this.activeDeviceId) || this.devices[0];
    }

    getProfileKey(deviceId) {
      const d = (deviceId || this.activeDeviceId).startsWith('gamepad:')
        ? this.devices.find(x => x.id === deviceId)
        : null;
      if (d) return d.profileKey;
      if ((deviceId || this.activeDeviceId).startsWith('gamepad:')) {
        const gp = navigator.getGamepads ? navigator.getGamepads()[Number((deviceId || this.activeDeviceId).split(':')[1])] : null;
        if (gp) return this._classifyGamepad(gp.id);
      }
      const p = this.cfg.profiles[deviceId || this.activeDeviceId];
      return p ? (deviceId || this.activeDeviceId) : 'keyboard';
    }

    selectDevice(id) {
      const dev = this.devices.find(d => d.id === id);
      if (!dev) return false;
      if (!dev.connected) {
        this._alert('sel-' + id, 'warn', `无法切换：${dev.label} 未连接`);
        return false;
      }
      this.activeDeviceId = id;
      this.cfg.activeDevice = id;
      this.manualDeviceChoice = true;
      this.connectionLost = false;
      this.prevFunc = {};
      this._clearAlert('disconnect');
      this._clearAlert('nosignal');
      if (this.opts.onDeviceChange) this.opts.onDeviceChange(dev);
      return true;
    }

    /* ---- WebSerial 遥控器 ---- */
    async connectSerial(protocol, baud) {
      if (!navigator.serial) {
        this._alert('serial', 'error', '此浏览器不支持 WebSerial，请使用 Chrome/Edge 并通过 localhost 访问');
        return false;
      }
      if (this.serial.port) await this.disconnectSerial();
      try {
        const port = await navigator.serial.requestPort();
        const rate = Number(baud) || (protocol === 'sbus' ? 100000 : protocol === 'ibus' ? 115200 : 420000);
        await port.open({ baudRate: rate });
        this.serial.port = port;
        this.serial.protocol = protocol || 'auto';
        this.serial.baud = rate;
        this.serial.frameCount = 0;
        this.serial.errorCount = 0;
        this.serial.lastError = '';
        this.serial.reading = true;
        this._clearAlert('serial');
        this._alert('serial-ok', 'ok', `串口遥控器已连接（${rate} bps）`);
        this._readSerialLoop();
        this._refreshDevices();
        this.selectDevice('rc-serial');
        return true;
      } catch (e) {
        const msg = e && e.name === 'NotFoundError'
          ? '未找到兼容的串口设备：串口连接仅适用于「ELRS/Crossfire/SBUS/IBUS 接收机 + USB-TTL 模块」（设备管理器中可见 COM 口，需装 CH340/CP210x/FTDI 驱动）。如果用游戏手柄或遥控器 USB 摇杆，请直接按一下设备按键，使用上方设备列表即可，无需串口'
          : '串口连接失败：' + (e && e.message ? e.message : e);
        this._alert('serial', 'error', msg);
        return false;
      }
    }

    async disconnectSerial() {
      this.serial.reading = false;
      if (this.serial.reader) {
        try { await this.serial.reader.cancel(); } catch (e) {}
        try { this.serial.reader.releaseLock(); } catch (e) {}
        this.serial.reader = null;
      }
      if (this.serial.port) {
        try { await this.serial.port.close(); } catch (e) {}
        this.serial.port = null;
      }
      this.serial.channels = null;
      this._refreshDevices();
      if (this.activeDeviceId === 'rc-serial') this.selectDevice('keyboard');
      this._alert('serial-close', 'warn', '串口遥控器已断开，已切换控制设备');
    }

    async _readSerialLoop() {
      const port = this.serial.port;
      if (!port || !port.readable) return;
      let buf = new Uint8Array(0);
      try {
        while (this.serial.reading && port.readable) {
          this.serial.reader = port.readable.getReader();
          while (this.serial.reading) {
            const { value, done } = await this.serial.reader.read();
            if (done) break;
            if (!value || !value.length) continue;
            const merged = new Uint8Array(buf.length + value.length);
            merged.set(buf); merged.set(value, buf.length);
            buf = merged;
            let guard = 0;
            while (buf.length > 0 && guard++ < 64) {
              let res = parseSerialFrame(buf, this.serial.protocol);
              if (!res) { buf = buf.slice(1); continue; }
              if (res.error) {
                this.serial.errorCount++;
                this.serial.lastError = res.error;
                buf = buf.slice(1);
                continue;
              }
              this.serial.channels = res.channels;
              this.serial.lastFrame = performance.now();
              this.serial.frameCount++;
              this.lastActivity = this.serial.lastFrame;
              buf = buf.slice(res.consumed);
            }
            if (buf.length > 128) buf = buf.slice(-64);
          }
          try { this.serial.reader.releaseLock(); } catch (e) {}
        }
      } catch (e) {
        this.serial.reading = false;
        this._alert('serial', 'error', '串口读取异常：' + (e && e.message ? e.message : e));
        this.serial.port = null;
        this._refreshDevices();
        if (this.activeDeviceId === 'rc-serial') this.selectDevice('keyboard');
      }
    }

    /* ---- 虚拟遥控器（屏幕摇杆） ---- */
    setVirtualStick(index, value) {
      const ch = CHANNELS[index];
      if (!ch) return;
      this.virtualSticks[ch] = clamp(value, ch === 'throttle' ? 0 : -1, 1);
      this.lastActivity = performance.now();
    }
    setVirtualButton(index, pressed) {
      this.virtualButtons[index] = !!pressed;
      this.lastActivity = performance.now();
    }

    /* ---- 原始信号读取 ---- */
    _readRaw(profileKey, mapping, dt) {
      const out = {};
      const activeDev = this.getActiveDevice();
      const pad = activeDev && activeDev.type === 'gamepad'
        ? (navigator.getGamepads ? navigator.getGamepads()[activeDev.index] : null) : null;

      for (const ch of CHANNELS) {
        let v = NaN;
        const m = mapping[ch] || {};
        if (profileKey === 'keyboard') {
          const pos = !!this.keys.has(m.pos), neg = !!this.keys.has(m.neg);
          if (ch === 'throttle') {
            const dir = (pos ? 1 : 0) - (neg ? 1 : 0);
            if (dir !== 0) this.keyboardThrottle = clamp(this.keyboardThrottle + dir * this.cfg.sensitivity.throttleRamp * dt, 0, 1);
            v = this.keyboardThrottle;
          } else {
            v = (pos ? 1 : 0) - (neg ? 1 : 0);
          }
          if (m.invert) v = -v;
        } else if (profileKey === 'rc-serial') {
          const chs = this.serial.channels;
          const idx = Number(m.index);
          v = (chs && chs[idx] !== undefined && Date.now() - this.serial.lastFrame < 1500) ? chs[idx] : NaN;
          if (m.invert && isNum(v)) v = 1 - v;
        } else if (profileKey === 'rc-virtual') {
          v = this.virtualSticks[ch];
          if (m.invert && isNum(v)) v = ch === 'throttle' ? 1 - v : -v;
        } else {
          // gamepad / rc-usb
          if (!pad) v = NaN;
          else if (m.source === 'button') {
            const b = pad.buttons[m.index];
            v = b ? (typeof b.value === 'number' && b.value > 0.05 ? b.value : (b.pressed ? 1 : 0)) : NaN;
          } else {
            v = pad.axes[m.index];
          }
          if (m.invert && isNum(v)) v = -v;
        }
        out[ch] = v;
      }
      return { values: out, pad };
    }

    _readFunction(profileKey, fn, pad) {
      const b = this.cfg.profiles[profileKey].functions[fn];
      if (!b) return false;
      if (typeof b === 'string') return this.keys.has(b);
      if (profileKey === 'rc-virtual') {
        const idx = { arm: 0, reset: 1, mode: 2, view: 3, pause: 4 }[fn];
        return idx !== undefined ? !!this.virtualButtons[idx] : false;
      }
      if (profileKey === 'rc-serial') {
        const chs = this.serial.channels;
        const idx = Number(b.index);
        if (!chs || chs[idx] === undefined || Date.now() - this.serial.lastFrame > 1500) return false;
        return chs[idx] >= (b.threshold !== undefined ? b.threshold : 0.5);
      }
      if (!pad || !b) return false;
      if (b.source === 'button') {
        const btn = pad.buttons[b.index];
        return !!(btn && (btn.pressed || btn.value > 0.5));
      }
      if (b.source === 'axis') {
        const ax = pad.axes[b.index];
        return isNum(ax) && ax > 0.6;
      }
      return false;
    }

    /* ---- 校准映射：原始值 -> 标准值 ---- */
    _applyCalibration(ch, raw, cal) {
      if (!isNum(raw)) return NaN;
      const c = cal || { min: -1, center: 0, max: 1 };
      if (ch === 'throttle') {
        // 油门为单向通道：min -> 0，max -> 1
        const span = c.max - c.min;
        return span > 1e-4 ? clamp((raw - c.min) / span, 0, 1) : 0;
      }
      const spanPos = c.max - c.center;
      const spanNeg = c.center - c.min;
      let norm;
      if (raw >= c.center) {
        norm = spanPos > 1e-4 ? (raw - c.center) / spanPos : 0;
      } else {
        norm = spanNeg > 1e-4 ? -(c.center - raw) / spanNeg : 0;
      }
      return clamp(norm, -1, 1);
    }

    /* ---- 灵敏度曲线：死区 + Expo + 平滑 + 总增益 ---- */
    _applyShaping(ch, v) {
      const s = this.cfg.sensitivity;
      if (ch === 'throttle') {
        const th = clamp(v * s.masterGain, 0, 1);
        this.smoothed.throttle += (th - this.smoothed.throttle) * (1 - s.smoothing * 0.6);
        return this.smoothed.throttle;
      }
      const dead = s.deadband;
      let x = Math.abs(v) < dead ? 0 : (Math.abs(v) - dead) / (1 - dead) * Math.sign(v);
      const expo = clamp(s.expo[ch] || 0, 0, 0.95);
      x = (1 - expo) * x + expo * x * x * x;
      x = clamp(x * s.masterGain, -1, 1);
      const k = 1 - s.smoothing * 0.75;
      this.smoothed[ch] += (x - this.smoothed[ch]) * k;
      return this.smoothed[ch];
    }

    /* ---- 主轮询 ---- */
    _poll() {
      const now = performance.now();
      const dt = clamp((now - this.lastTime) / 1000, 0.001, 0.1);
      this.lastTime = now;
      this._refreshDevices();
      const dev = this.getActiveDevice();
      const profileKey = dev ? dev.profileKey : 'keyboard';
      const profile = this.cfg.profiles[profileKey];
      const { values, pad } = this._readRaw(profileKey, profile.mapping, dt);

      // 设备连接健康检测
      let lost = !dev || !dev.connected;
      if (!lost && dev.type === 'gamepad' && !pad) lost = true;
      if (!lost && dev.type === 'rc-serial' && (!this.serial.channels || now - this.serial.lastFrame > 1200)) lost = true;
      if (lost && !this.connectionLost) {
        this.connectionLost = true;
        this._alert('disconnect', 'error', `控制设备「${dev ? dev.label : this.activeDeviceId}」未连接或信号中断，已切断输出`);
      } else if (!lost && this.connectionLost) {
        this.connectionLost = false;
        this._clearAlert('disconnect');
      }

      // 校准与信号有效性
      let anyInvalid = false;
      let changed = false;
      for (const ch of CHANNELS) {
        const raw = values[ch];
        const cal = profile.calibration[ch];
        const valid = isNum(raw) && cal && (
          ch === 'throttle'
            ? (cal.max - cal.min > 1e-3)
            : (cal.max - cal.center > 1e-3 && cal.center - cal.min > 1e-3)
        );
        this.channelValid[ch] = valid;
        this.raw[ch] = valid ? raw : (ch === 'throttle' ? 0 : 0);
        this.sticks[ch] = valid ? this._applyCalibration(ch, raw, cal) : (ch === 'throttle' ? 0 : 0);
        if (valid && Math.abs(raw - (this._prevRaw ? this._prevRaw[ch] : 0)) > 0.015) changed = true;
        if (!valid) anyInvalid = true;
      }
      this._prevRaw = Object.assign({}, this.raw);
      if (changed) this.lastActivity = now;
      if (anyInvalid && !this.connectionLost) {
        const bad = CHANNELS.filter(c => !this.channelValid[c]).map(c => FPV.CHANNEL_SHORT[c]).join('/');
        this._alert('invalid', 'warn', `通道 ${bad} 信号异常或校准区间无效，请检查映射与校准`);
      } else this._clearAlert('invalid');

      // 输出命令
      if (this.connectionLost) {
        for (const ch of CHANNELS) this.commands[ch] = this._applyShaping(ch, ch === 'throttle' ? 0 : 0);
      } else {
        for (const ch of CHANNELS) this.commands[ch] = this._applyShaping(ch, this.sticks[ch]);
      }

      // 功能键（上升沿触发；键盘由 keydown 事件直接处理）
      if (!this.connectionLost && profileKey !== 'keyboard') {
        for (const fn of ['arm', 'reset', 'mode', 'view', 'pause']) {
          const pressed = this._readFunction(profileKey, fn, pad);
          if (pressed && !this.prevFunc[fn] && this.opts.onFunction) this.opts.onFunction(fn, profileKey);
          this.prevFunc[fn] = pressed;
        }
      }

      // 长时间无输入提醒（未连接不重复提示）
      if (!this.connectionLost && now - this.lastActivity > 9000) {
        this._alert('nosignal', 'warn', '超过 9 秒未检测到任何操纵输入，请检查设备或尝试校准');
      }
      if (this.serial.errorCount > 5) {
        this._alert('serial-crc', 'warn', `串口数据校验错误 ${this.serial.errorCount} 次（${this.serial.lastError}），请确认波特率与协议`);
      }
    }

    /* ---- 校准操作 ---- */
    calibrateCenter() {
      const dev = this.getActiveDevice();
      const key = dev.profileKey;
      if (key === 'keyboard') {
        this._alert('cal', 'warn', '键盘为数字开关，无需中位校准；请调整灵敏度');
        return false;
      }
      const cal = this.cfg.profiles[key].calibration;
      for (const ch of CHANNELS) {
        const raw = this.raw[ch];
        if (!isNum(raw)) continue;
        if (ch === 'throttle') {
          cal.throttle.min = raw;
          cal.throttle.center = raw;
          if (cal.throttle.max <= raw + 0.02) cal.throttle.max = 1;
        } else {
          const spanMin = Math.min(0.15, (cal[ch].max - cal[ch].min) * 0.15);
          cal[ch].center = raw;
          cal[ch].min = Math.min(cal[ch].min, raw - spanMin);
          cal[ch].max = Math.max(cal[ch].max, raw + spanMin);
          if (cal[ch].min >= cal[ch].center) cal[ch].min = cal[ch].center - 0.2;
          if (cal[ch].max <= cal[ch].center) cal[ch].max = cal[ch].center + 0.2;
        }
      }
      this._alert('cal', 'ok', `已完成「${dev.label}」中位/油门最低点校准`);
      return true;
    }

    calibrateFull() {
      const dev = this.getActiveDevice();
      const key = dev.profileKey;
      if (key === 'keyboard') {
        this._alert('cal', 'warn', '键盘无需行程校准');
        return false;
      }
      const cal = this.cfg.profiles[key].calibration;
      for (const ch of CHANNELS) {
        cal[ch].min = Math.min(cal[ch].min, this.raw[ch]);
        cal[ch].max = Math.max(cal[ch].max, this.raw[ch]);
      }
      this._alert('cal', 'ok', '已扩展各通道行程范围（建议先推满各摇杆再点击）');
      return true;
    }

    setCalibration(profileKey, channel, field, value) {
      const cal = this.cfg.profiles[profileKey].calibration[channel];
      if (!cal) return;
      cal[field] = Number(value);
    }

    resetCalibration(profileKey) {
      const defaults = FPV.defaultConfig().profiles[profileKey];
      if (!defaults) return;
      this.cfg.profiles[profileKey].calibration = JSON.parse(JSON.stringify(defaults.calibration));
      this._alert('cal', 'ok', '已恢复默认校准值');
    }

    setMapping(profileKey, channel, patch) {
      Object.assign(this.cfg.profiles[profileKey].mapping[channel], patch);
    }
    setFunction(profileKey, fn, binding) {
      this.cfg.profiles[profileKey].functions[fn] = binding;
    }

    /* 预设映射 */
    applyPreset(profileKey, preset) {
      const def = FPV.defaultConfig().profiles[profileKey];
      const map = JSON.parse(JSON.stringify(def.mapping));
      if (preset === 'mode2' && profileKey === 'gamepad') {
        // 默认：左摇杆 油门+偏航，右摇杆 俯仰+横滚
      } else if (preset === 'mode3' && profileKey === 'gamepad') {
        map.throttle = { source: 'axis', index: 1, invert: true };
        map.yaw = { source: 'axis', index: 2, invert: false };
        map.pitch = { source: 'axis', index: 3, invert: true };
        map.roll = { source: 'axis', index: 0, invert: false };
      } else if (preset === 'mode4' && profileKey === 'gamepad') {
        map.throttle = { source: 'axis', index: 3, invert: true };
        map.yaw = { source: 'axis', index: 2, invert: false };
        map.pitch = { source: 'axis', index: 1, invert: true };
        map.roll = { source: 'axis', index: 0, invert: false };
      } else if (preset === 'aetr' && profileKey === 'rc-usb') {
        // CH1=横滚 CH2=俯仰 CH3=油门 CH4=偏航
      } else if (preset === 'etaR' && profileKey === 'rc-usb') {
        map.throttle = { source: 'axis', index: 0, invert: false, ppm: true };
        map.yaw = { source: 'axis', index: 1, invert: false, ppm: true };
        map.pitch = { source: 'axis', index: 2, invert: false, ppm: true };
        map.roll = { source: 'axis', index: 3, invert: false, ppm: true };
      } else if (preset === 'default') {
        // 恢复默认
      } else return false;
      this.cfg.profiles[profileKey].mapping = map;
      return true;
    }

    getStatusSummary() {
      const dev = this.getActiveDevice();
      return {
        device: dev,
        lost: this.connectionLost,
        sticks: this.sticks,
        commands: this.commands,
        valid: this.channelValid,
        alerts: this.alertState
      };
    }
  }

  FPV.InputManager = InputManager;
  FPV.parseSerialFrame = parseSerialFrame;
})(window);
