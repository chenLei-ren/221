/* ============================================================
 * ui.js — HUD 实时显示、设置抽屉、映射/校准编辑器、虚拟遥控器
 * ============================================================ */
(function (global) {
  'use strict';
  const FPV = global.FPV = global.FPV || {};
  const CHANNELS = FPV.CHANNELS;
  const $ = (id) => document.getElementById(id);

  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }

  class UI {
    constructor(ctx) {
      this.cfg = ctx.cfg;
      this.input = ctx.input;
      this.physics = ctx.physics;
      this.race = ctx.race;
      this.world = ctx.world;
      this.models = ctx.models;
      this.actions = ctx.actions;
      this.activeTab = 'device';
      this.alertEls = new Map();
      this.captureHandler = null;
      this.toastTimer = null;
      this.menuScene = this.cfg.sceneKey || 'training';
      this.menuMode = this.cfg.gameMode || 'practice';
      this._buildMainMenu();
      this._buildChBars();
      this._buildGateDots();
      this._bindStatic();
      this._initVirtualRC();
      this.renderSettings();
    }

    /* ---------- 主菜单 ---------- */
    _buildMainMenu() {
      const root = $('main-menu');
      root.innerHTML = '';
      const card = el('div', 'menu-card');
      const head = el('div', 'menu-head');
      head.appendChild(el('div', 'menu-logo', '◈'));
      head.appendChild(el('h1', '', 'FPV 穿越机模拟器'));
      head.appendChild(el('p', '', '选择地图与飞行模式，开始你的穿越训练'));
      card.appendChild(head);

      card.appendChild(el('div', 'menu-section-title', '① 选择地图'));
      const maps = el('div', 'menu-maps');
      maps.id = 'menu-maps';
      card.appendChild(maps);

      card.appendChild(el('div', 'menu-section-title', '② 选择模式'));
      const modes = el('div', 'menu-modes');
      modes.id = 'menu-modes';
      card.appendChild(modes);

      const controls = el('div', 'menu-controls');
      controls.innerHTML = '<b>默认操控</b>：Space 解锁 · W/S 油门 · ↑↓ 俯仰 · ←→ 横滚 · A/D 偏航 · M 自稳/手动 · V 视角 · R 重置（可在设置中切换手柄/遥控器并自定义映射）';
      card.appendChild(controls);

      const actions = el('div', 'menu-actions');
      const btnContinue = this._btn('继续当前飞行', '', () => this.actions.continueGame());
      btnContinue.id = 'menu-continue';
      btnContinue.classList.add('hidden');
      const btnStart = this._btn('开始飞行', 'btn-accent btn-lg', () => this.actions.startGame(this.menuScene, this.menuMode));
      btnStart.id = 'menu-start';
      actions.appendChild(btnContinue);
      actions.appendChild(btnStart);
      card.appendChild(actions);
      root.appendChild(card);
      this._renderMenuOptions();
    }

    _renderMenuOptions() {
      const defs = FPV.SCENES || {};
      const maps = $('menu-maps');
      maps.innerHTML = '';
      Object.keys(defs).forEach((key, i) => {
        const d = defs[key];
        const item = el('div', 'menu-map' + (this.menuScene === key ? ' selected' : ''));
        item.appendChild(el('span', 'menu-map-num', String(i + 1).padStart(2, '0')));
        const info = el('div', 'menu-map-info');
        info.appendChild(el('b', '', d.name));
        info.appendChild(el('small', '', d.desc));
        item.appendChild(info);
        if (this.menuScene === key) item.appendChild(el('span', 'menu-check', '✓'));
        item.addEventListener('click', () => { this.menuScene = key; this._renderMenuOptions(); });
        maps.appendChild(item);
      });

      const modeDefs = [
        { key: 'practice', title: '练习模式', tag: 'RACE / TIMED', desc: '按 G1→G6→FINISH 顺序计时计圈，记录最快单圈与碰撞统计，适合刷成绩。' },
        { key: 'free', title: '自由模式', tag: 'FREE FLY', desc: '不计时、不限制门序，仅记录飞行时长与碰撞；随意探索地图与练习手感。' }
      ];
      const modes = $('menu-modes');
      modes.innerHTML = '';
      modeDefs.forEach(m => {
        const item = el('div', 'menu-mode' + (this.menuMode === m.key ? ' selected' : ''));
        const info = el('div', 'menu-map-info');
        const t = el('b', '', m.title);
        t.appendChild(el('em', '', m.tag));
        info.appendChild(t);
        info.appendChild(el('small', '', m.desc));
        item.appendChild(info);
        if (this.menuMode === m.key) item.appendChild(el('span', 'menu-check', '✓'));
        item.addEventListener('click', () => { this.menuMode = m.key; this._renderMenuOptions(); });
        modes.appendChild(item);
      });
    }

    showMainMenu(hasSession) {
      this.menuScene = this.world.sceneKey || this.cfg.sceneKey || 'training';
      this.menuMode = this.race.getState().mode || 'practice';
      this._renderMenuOptions();
      $('menu-continue').classList.toggle('hidden', !hasSession);
      $('main-menu').classList.remove('hidden');
    }

    hideMainMenu() { $('main-menu').classList.add('hidden'); }
    isMainMenuOpen() { return !$('main-menu').classList.contains('hidden'); }

    _buildChBars() {
      const box = $('ch-bars');
      box.innerHTML = '';
      this.chRows = {};
      for (const ch of CHANNELS) {
        const row = el('div', 'ch-row');
        row.appendChild(el('span', 'ch-name', FPV.CHANNEL_SHORT[ch]));
        const track = el('div', 'ch-track');
        const fill = el('div', 'ch-fill' + (ch === 'throttle' ? ' throttle' : ''));
        track.appendChild(fill);
        row.appendChild(track);
        const val = el('span', 'ch-val', '0.00');
        row.appendChild(val);
        box.appendChild(row);
        this.chRows[ch] = { row, fill, val };
      }
    }

    _buildGateDots() {
      const box = $('gate-dots');
      box.innerHTML = '';
      this.gateDots = [];
      const n = this.world.gates.length;
      for (let i = 0; i < n; i++) {
        const d = el('i');
        d.title = this.world.gates[i].name;
        box.appendChild(d);
        this.gateDots.push(d);
      }
    }

    _bindStatic() {
      $('btn-arm').addEventListener('click', () => this.actions.arm());
      $('btn-reset').addEventListener('click', () => this.actions.reset());
      $('btn-settings').addEventListener('click', () => this.toggleSettings());
      $('btn-menu').addEventListener('click', () => this.actions.openMenu());
      $('btn-close-settings').addEventListener('click', () => this.closeSettings());
      $('btn-quick-cal').addEventListener('click', () => {
        if (this.input.calibrateCenter()) this.saveConfig();
        this.renderSettings();
      });
      $('settings-tabs').addEventListener('click', (e) => {
        const b = e.target.closest('button[data-tab]');
        if (!b) return;
        this.activeTab = b.dataset.tab;
        Array.from($('settings-tabs').children).forEach(x => x.classList.toggle('active', x === b));
        this.renderSettings();
      });
      // 捕获设置面板中的按键
      window.addEventListener('keydown', (e) => {
        if (!this.captureHandler) return;
        e.preventDefault(); e.stopPropagation();
        const fn = this.captureHandler;
        this.captureHandler = null;
        fn(e.code);
        this.renderSettings();
      }, true);
    }

    toggleSettings() {
      const s = $('settings');
      s.classList.toggle('hidden');
      if (!s.classList.contains('hidden')) this.renderSettings();
    }
    openSettings(tab) {
      if (tab) this.activeTab = tab;
      $('settings').classList.remove('hidden');
      Array.from($('settings-tabs').children).forEach(x => x.classList.toggle('active', x.dataset.tab === this.activeTab));
      this.renderSettings();
    }
    closeSettings() { $('settings').classList.add('hidden'); }
    isSettingsOpen() { return !$('settings').classList.contains('hidden'); }

    saveConfig() { FPV.saveConfig(this.cfg); }

    showAlert(key, level, message) {
      const box = $('alerts');
      if (level === 'clear') {
        const old = this.alertEls.get(key);
        if (old) { old.remove(); this.alertEls.delete(key); }
        return;
      }
      let node = this.alertEls.get(key);
      if (!node) {
        node = el('div', 'alert ' + level);
        box.appendChild(node);
        this.alertEls.set(key, node);
      }
      node.className = 'alert ' + level;
      node.textContent = message;
      while (box.children.length > 4) box.removeChild(box.firstChild);
    }

    showEvent(text, kind) {
      const t = $('event-toast');
      t.textContent = text;
      t.className = 'event-toast show ' + (kind || '');
      clearTimeout(this.toastTimer);
      this.toastTimer = setTimeout(() => { t.className = 'event-toast'; }, 2200);
    }

    /* ---------- 每帧 HUD 更新 ---------- */
    update(telemetry, raceState, fps) {
      const t = telemetry, r = raceState;
      $('m-speed').textContent = t.speedKmh.toFixed(1);
      $('m-alt').textContent = t.altitude.toFixed(1);
      $('m-vspeed').textContent = (t.verticalSpeed >= 0 ? '+' : '') + t.verticalSpeed.toFixed(1);
      $('m-heading').textContent = Math.round(t.heading);
      $('m-pitch').textContent = t.pitch.toFixed(1);
      $('m-roll').textContent = t.roll.toFixed(1);
      $('m-throttle').textContent = Math.round(t.throttle * 100);
      $('m-collisions').textContent = r.collisions;
      const isFree = r.mode === 'free';
      $('m-timer').textContent = this.race.format(r.elapsed);
      $('m-lap').textContent = isFree ? '—' : r.lap;
      $('m-best').textContent = isFree ? '—' : this.race.format(r.bestLap);
      $('m-next-gate').textContent = isFree ? '自由' : r.nextGateName;
      $('race-title').textContent = isFree ? '自由飞行' : '赛道计时';
      $('race-tag').textContent = isFree ? 'FREE' : 'RACE';
      $('race-hint').innerHTML = isFree
        ? '自由模式：不计时、不限门序，可任意穿越赛道门'
        : '依次穿过绿色高亮门，回到 <b>FINISH</b> 门完成一圈';
      $('chip-game-mode').textContent = isFree ? '自由模式' : '练习模式';
      $('chip-game-mode').className = 'chip ' + (isFree ? 'chip-warn' : 'chip-ok');
      $('chip-fps').textContent = Math.round(fps) + ' FPS';

      const gEl = $('m-ground');
      if (t.crashed) { gEl.textContent = '⚠ 已坠毁 · 按 R 重置'; gEl.className = 'crash'; }
      else if (t.onGround) { gEl.textContent = '地面待机'; gEl.className = ''; }
      else { gEl.textContent = '飞行中'; gEl.className = 'air'; }

      // 姿态仪
      const rot = $('horizon-rot');
      rot.setAttribute('transform', `translate(80 45) rotate(${-t.roll.toFixed(1)}) translate(0 ${(t.pitch * 0.65).toFixed(1)}) translate(-80 -45)`);

      // 顶栏状态
      const dev = this.input.getActiveDevice();
      const chipDev = $('chip-device');
      chipDev.textContent = '设备：' + (dev ? dev.label.split(' · ')[0] : '无');
      chipDev.className = 'chip ' + (this.input.connectionLost ? 'chip-error' : 'chip-ok');
      const chipArm = $('chip-arm');
      chipArm.textContent = t.crashed ? '已坠毁' : (t.armed ? '已解锁' : '未解锁');
      chipArm.className = 'chip ' + (t.crashed ? 'chip-error' : (t.armed ? 'chip-on' : 'chip-off'));
      $('chip-mode').textContent = t.mode === 'acro' ? '手动 Acro' : '自稳 Angle';
      $('chip-scene').textContent = '场景：' + (this.world.sceneDef ? this.world.sceneDef.name : '训练场');
      const btnArm = $('btn-arm');
      btnArm.textContent = t.armed ? '上锁电机' : '解锁电机';
      btnArm.className = 'btn btn-accent' + (t.armed ? ' armed' : '');

      // 门进度点
      for (let i = 0; i < this.gateDots.length; i++) {
        this.gateDots[i].className = isFree
          ? (i === 0 ? 'done' : '')
          : (i === r.nextGate ? 'next' : (i === 0 || i < r.nextGate ? 'done' : ''));
      }

      // 通道条
      const sticks = this.input.sticks;
      for (const ch of CHANNELS) {
        const row = this.chRows[ch];
        const v = sticks[ch];
        if (ch === 'throttle') {
          row.fill.style.left = '0%';
          row.fill.style.width = (v * 100).toFixed(1) + '%';
        } else {
          const w = Math.abs(v) * 50;
          row.fill.style.left = (v >= 0 ? 50 : 50 - w).toFixed(1) + '%';
          row.fill.style.width = w.toFixed(1) + '%';
        }
        row.val.textContent = this.input.channelValid[ch] ? v.toFixed(2) : 'ERR';
        row.row.classList.toggle('invalid', !this.input.channelValid[ch]);
      }
      const profKey = dev ? dev.profileKey : 'keyboard';
      $('input-profile').textContent = this.cfg.profiles[profKey] ? this.cfg.profiles[profKey].label : profKey;
      const st = $('input-status');
      if (this.input.connectionLost) { st.textContent = '设备未连接 / 信号中断'; st.className = 'error'; }
      else if (CHANNELS.some(c => !this.input.channelValid[c])) { st.textContent = '通道信号异常'; st.className = 'error'; }
      else if (Object.keys(this.input.alertState).some(k => this.input.alertState[k].level === 'warn')) { st.textContent = '存在输入警告'; st.className = 'warn'; }
      else { st.textContent = '信号正常'; st.className = 'ok'; }

      // 特效
      $('collision-vignette').style.opacity = r.flash.toFixed(2);
      $('gate-flash').style.opacity = (r.gateFlash * 0.6).toFixed(2);
      $('crosshair').style.display = this.cfg.cameraMode === 'fpv' ? 'block' : 'none';
      $('virtual-rc').classList.toggle('hidden', this.input.activeDeviceId !== 'rc-virtual');

      // 功能键提示
      const prof = this.cfg.profiles[profKey];
      $('hint-arm').textContent = profKey === 'keyboard' ? FPV.keyName(prof.functions.arm) : '设备键';
      $('hint-reset').textContent = profKey === 'keyboard' ? FPV.keyName(prof.functions.reset) : '设备键';
      $('hint-mode').textContent = profKey === 'keyboard' ? FPV.keyName(prof.functions.mode) : '设备键';
      $('hint-view').textContent = profKey === 'keyboard' ? FPV.keyName(prof.functions.view) : '设备键';
      $('hint-pause').textContent = profKey === 'keyboard' ? FPV.keyName(prof.functions.pause) : '设备键';

      // 设置面板打开时刷新实时数值
      if (this.isSettingsOpen()) this._refreshLiveFields();
    }

    /* ---------- 设置面板渲染 ---------- */
    renderSettings() {
      const body = $('settings-body');
      body.innerHTML = '';
      if (this.activeTab === 'device') this._renderDeviceTab(body);
      else if (this.activeTab === 'mapping') this._renderMappingTab(body);
      else if (this.activeTab === 'calibration') this._renderCalibrationTab(body);
      else if (this.activeTab === 'sensitivity') this._renderSensitivityTab(body);
      else if (this.activeTab === 'scene') this._renderSceneTab(body);
      else if (this.activeTab === 'models') this._renderModelTab(body);
    }

    _sec(body, title) {
      const h = el('div', 'sec-title', title);
      body.appendChild(h);
      return h;
    }

    _note(body, text) {
      body.appendChild(el('div', 'note', text));
    }

    _btn(text, cls, onClick) {
      const b = el('button', 'btn ' + (cls || ''), text);
      b.addEventListener('click', onClick);
      return b;
    }

    _slider(body, label, obj, key, min, max, step, suffix, onChange) {
      const row = el('div', 'form-row');
      row.appendChild(el('label', '', label));
      const input = document.createElement('input');
      input.type = 'range'; input.min = min; input.max = max; input.step = step; input.value = obj[key];
      const val = el('span', 'range-val', Number(obj[key]).toFixed(step < 1 ? 2 : 0) + (suffix || ''));
      input.addEventListener('input', () => {
        obj[key] = Number(input.value);
        val.textContent = Number(obj[key]).toFixed(step < 1 ? 2 : 0) + (suffix || '');
        this.saveConfig();
        if (onChange) onChange();
      });
      row.appendChild(input); row.appendChild(val);
      body.appendChild(row);
    }

    _renderDeviceTab(body) {
      this._sec(body, '可用控制设备');
      if (!navigator.getGamepads) {
        this._note(body, '⚠ 当前浏览器不支持 Gamepad API（微信/QQ内置浏览器、部分手机浏览器常见）。请改用桌面版 Chrome / Edge / Firefox 打开本页面。');
      } else {
        this._note(body, '手柄连接步骤（浏览器隐私策略要求）：① 用桌面 Chrome / Edge / Firefox 打开页面并点击画面；② 插上或打开手柄电源；③ 按一下手柄上的任意按键（仅推动摇杆不会触发识别）；④ 识别后会自动切换，也可在下方手动选择。');
      }
      const br0 = el('div', 'btn-row');
      br0.appendChild(this._btn('重新检测手柄', 'btn-accent', () => {
        const res = this.input.rescanGamepads();
        if (!res.supported) {
          this.input._alert('gamepad-api', 'error', '当前浏览器不支持 Gamepad API，请改用桌面版 Chrome / Edge / Firefox');
        } else if (res.count === 0) {
          this.input._alert('gp-scan', 'warn',
            '仍未检测到手柄：请先点击页面使其获得焦点，然后按一下手柄的 A / X / Start 键（仅移动摇杆无效）；若仍无反应，请更换桌面 Chrome/Edge 或改用 USB 有线连接');
        } else {
          this.input._clearAlert('gp-scan');
          this.input._alert('gp-scan', 'ok', `已检测到 ${res.count} 个手柄/遥控器设备`);
        }
        this.renderSettings();
      }));
      body.appendChild(br0);
      const devices = this.input.getDevices();
      for (const d of devices) {
        const card = el('div', 'dev-card' + (this.input.activeDeviceId === d.id ? ' active' : ''));
        const dot = el('span', 'dev-dot ' + (d.connected ? '' : 'idle'));
        card.appendChild(dot);
        const info = el('div', 'dev-info');
        info.appendChild(el('b', '', d.label));
        info.appendChild(el('small', '', d.detail));
        card.appendChild(info);
        const btn = this._btn(d.id === this.input.activeDeviceId ? '使用中' : '切换',
          d.id === this.input.activeDeviceId ? 'btn-accent' : '',
          () => {
            if (this.input.selectDevice(d.id)) { this.saveConfig(); this.renderSettings(); }
          });
        if (d.id === this.input.activeDeviceId) btn.disabled = true;
        card.appendChild(btn);
        body.appendChild(card);
      }

      this._sec(body, '遥控器串口接收机（WebSerial）');
      this._note(body, '⚠ 这里只接「串口接收机」：ELRS / Crossfire / SBUS / IBUS 接收机经 USB-TTL 模块连电脑，且 Windows 设备管理器里能看到 COM 口（需安装 CH340 / CP210x / FTDI 驱动）。如果你的手柄或遥控器是用 USB 线直接插电脑的，请按一下设备按键后使用上方设备列表，不要点此处的串口连接。');
      this._note(body, '协议与波特率：CRSF 420000、SBUS 100000（需硬件反相）、IBUS 115200，不确定可选「自动识别」。需桌面版 Chrome/Edge + HTTPS（GitHub Pages 可用）或 localhost；其他软件占用 COM 口时请先关闭。');
      if (!navigator.serial) {
        this._note(body, '⚠ 当前环境不支持 WebSerial（非 localhost 或非 Chromium 浏览器）。可先用「遥控器 USB 摇杆」或「虚拟遥控器」体验。');
      }
      const row1 = el('div', 'form-row');
      row1.appendChild(el('label', '', '解析协议'));
      const selProto = document.createElement('select');
      [['auto', '自动识别'], ['crsf', 'CRSF (420k)'], ['sbus', 'SBUS (100k)'], ['ibus', 'IBUS (115200)']]
        .forEach(([v, t]) => { const o = el('option', '', t); o.value = v; selProto.appendChild(o); });
      selProto.value = this.input.serial.protocol;
      row1.appendChild(selProto);
      body.appendChild(row1);
      const row2 = el('div', 'form-row');
      row2.appendChild(el('label', '', '波特率'));
      const selBaud = document.createElement('select');
      [420000, 115200, 100000, 921600, 57600].forEach(v => {
        const o = el('option', '', String(v)); o.value = v; selBaud.appendChild(o);
      });
      selBaud.value = String(this.input.serial.baud);
      row2.appendChild(selBaud);
      body.appendChild(row2);
      const br = el('div', 'btn-row');
      br.appendChild(this._btn(this.input.serial.port ? '断开串口' : '连接串口接收机（USB-TTL）',
        this.input.serial.port ? 'btn-danger' : 'btn-accent', async () => {
          if (this.input.serial.port) await this.input.disconnectSerial();
          else await this.input.connectSerial(selProto.value, Number(selBaud.value));
          this.renderSettings();
        }));
      br.appendChild(this._btn('启用虚拟遥控器', '', () => {
        if (this.input.selectDevice('rc-virtual')) { this.saveConfig(); this.renderSettings(); }
      }));
      body.appendChild(br);

      this._sec(body, '输入信号诊断');
      const table = el('table', 'diag-table');
      table.innerHTML = '<tr><th>通道</th><th>原始值</th><th>校准后</th><th>状态</th></tr>';
      for (const ch of CHANNELS) {
        const tr = el('tr');
        tr.appendChild(el('td', '', FPV.CHANNEL_SHORT[ch]));
        tr.appendChild(el('td', '', Number(this.input.raw[ch]).toFixed(3)));
        tr.appendChild(el('td', '', Number(this.input.sticks[ch]).toFixed(3)));
        tr.appendChild(el('td', this.input.channelValid[ch] ? 'ok' : 'bad', this.input.channelValid[ch] ? '正常' : '异常'));
        table.appendChild(tr);
      }
      body.appendChild(table);
      this._note(body, `串口帧计数：${this.input.serial.frameCount} · 校验错误：${this.input.serial.errorCount}`);
    }

    _captureBtn(label, onCaptured) {
      const b = el('button', 'btn', label);
      b.addEventListener('click', () => {
        if (this.captureHandler) {
          const prev = this.captureHandler;
          this.captureHandler = null;
          prev(null);
        }
        b.classList.add('capturing');
        b.textContent = '请按键…';
        this.captureHandler = (code) => {
          b.classList.remove('capturing');
          if (code) onCaptured(code);
          else b.textContent = label;
        };
      });
      return b;
    }

    _renderMappingTab(body) {
      const dev = this.input.getActiveDevice();
      const key = dev ? dev.profileKey : 'keyboard';
      const prof = this.cfg.profiles[key];
      this._sec(body, '通道映射 · ' + prof.label);
      const presetRow = el('div', 'preset-row');
      presetRow.appendChild(el('label', '', '快速预设'));
      const presets = document.createElement('select');
      const options = key === 'gamepad' ? [
        ['', '选择预设…'],
        ['mode2', 'Mode 2（左油门+偏航，右俯仰+横滚）'],
        ['mode3', 'Mode 3（左油门+横滚，右俯仰+偏航）'],
        ['mode4', 'Mode 4（右油门+偏航，左俯仰+横滚）']
      ]
        : key === 'rc-usb' ? [['', '选择预设…'], ['aetr', 'AETR（CH1横滚 CH2俯仰 CH3油门 CH4偏航）'], ['etaR', 'ETA R（CH1油门 CH2偏航 CH3俯仰 CH4横滚）']]
          : [['', '选择预设…'], ['default', '恢复当前设备默认映射']];
      options.forEach(([v, t]) => { const o = el('option', '', t); o.value = v; presets.appendChild(o); });
      presets.addEventListener('change', () => {
        if (presets.value && this.input.applyPreset(key, presets.value)) {
          this.saveConfig(); this.renderSettings();
        }
      });
      presetRow.appendChild(presets);
      body.appendChild(presetRow);

      for (const ch of CHANNELS) {
        const row = el('div', 'map-row');
        row.appendChild(el('span', 'ch-label', FPV.CHANNEL_SHORT[ch]));
        const ctrl = el('div', 'map-controls');
        const m = prof.mapping[ch];
        if (key === 'keyboard') {
          ctrl.appendChild(this._captureBtn('增 ' + FPV.keyName(m.pos), (code) => { this.input.setMapping(key, ch, { pos: code }); this.saveConfig(); }));
          ctrl.appendChild(this._captureBtn('减 ' + FPV.keyName(m.neg), (code) => { this.input.setMapping(key, ch, { neg: code }); this.saveConfig(); }));
        } else if (key === 'rc-virtual') {
          ctrl.appendChild(el('span', 'note', '使用下方屏幕双摇杆直接控制'));
        } else {
          const src = document.createElement('select');
          [['axis', '轴 Axis'], ['button', '按键 Button']].forEach(([v, t]) => { const o = el('option', '', t); o.value = v; src.appendChild(o); });
          if (key === 'rc-serial') {
            src.innerHTML = '';
            const o = el('option', '', 'PPM 通道 CH'); o.value = 'channel'; src.appendChild(o);
          }
          src.value = m.source || 'axis';
          src.addEventListener('change', () => { this.input.setMapping(key, ch, { source: src.value }); this.saveConfig(); this.renderSettings(); });
          ctrl.appendChild(src);
          const idx = document.createElement('select');
          const max = key === 'rc-serial' ? 16 : (src.value === 'button' ? 16 : 15);
          for (let i = 0; i < max; i++) {
            const o = el('option', '', key === 'rc-serial' ? 'CH' + (i + 1) : (src.value === 'button' ? 'B' + i : 'AX' + i));
            o.value = i; idx.appendChild(o);
          }
          idx.value = String(m.index || 0);
          idx.addEventListener('change', () => { this.input.setMapping(key, ch, { index: Number(idx.value) }); this.saveConfig(); });
          ctrl.appendChild(idx);
        }
        const inv = el('label', 'note', '反向');
        inv.style.margin = '0'; inv.style.display = 'flex'; inv.style.alignItems = 'center'; inv.style.gap = '3px';
        const cb = document.createElement('input');
        cb.type = 'checkbox'; cb.checked = !!m.invert;
        cb.addEventListener('change', () => { this.input.setMapping(key, ch, { invert: cb.checked }); this.saveConfig(); });
        inv.appendChild(cb);
        row.appendChild(ctrl);
        row.appendChild(inv);
        body.appendChild(row);
      }

      this._sec(body, '功能按键映射');
      const fnNames = { arm: '解锁/上锁', reset: '重置', mode: '手动/自稳', view: '切换视角', pause: '暂停' };
      for (const fn of ['arm', 'reset', 'mode', 'view', 'pause']) {
        const row = el('div', 'map-row');
        row.appendChild(el('span', 'ch-label', fnNames[fn]));
        const ctrl = el('div', 'map-controls');
        const b = prof.functions[fn];
        if (key === 'keyboard') {
          ctrl.appendChild(this._captureBtn(FPV.keyName(b), (code) => { this.input.setFunction(key, fn, code); this.saveConfig(); }));
        } else if (key === 'rc-virtual') {
          ctrl.appendChild(el('span', 'note', '虚拟遥控器面板按钮'));
        } else {
          const src = document.createElement('select');
          const opts = key === 'rc-serial' ? [['channel', 'PPM 通道']] : [['button', '按键 Button'], ['axis', '轴 Axis']];
          opts.forEach(([v, t]) => { const o = el('option', '', t); o.value = v; src.appendChild(o); });
          src.value = (typeof b === 'object' && b.source) || 'button';
          src.addEventListener('change', () => { this.input.setFunction(key, fn, { source: src.value, index: 0 }); this.saveConfig(); this.renderSettings(); });
          ctrl.appendChild(src);
          const idx = document.createElement('select');
          const max = src.value === 'channel' ? 16 : 16;
          for (let i = 0; i < max; i++) {
            const o = el('option', '', src.value === 'channel' ? 'CH' + (i + 1) : (src.value === 'button' ? 'B' + i : 'AX' + i));
            o.value = i; idx.appendChild(o);
          }
          idx.value = String((typeof b === 'object' && b.index) || 0);
          idx.addEventListener('change', () => { this.input.setFunction(key, fn, { source: src.value, index: Number(idx.value), threshold: 0.5 }); this.saveConfig(); });
          ctrl.appendChild(idx);
        }
        row.appendChild(ctrl);
        row.appendChild(el('span', ''));
        body.appendChild(row);
      }
      this._note(body, '提示：修改映射后如出现通道异常，请到「校准」页核对中位与行程范围。');
    }

    _renderCalibrationTab(body) {
      const dev = this.input.getActiveDevice();
      const key = dev ? dev.profileKey : 'keyboard';
      const prof = this.cfg.profiles[key];
      this._sec(body, '中位与行程校准 · ' + prof.label);
      if (key === 'keyboard') {
        this._note(body, '键盘为数字量输入（按下/松开），无需中位或行程校准。如需调整手感，请前往「灵敏度」页。');
        return;
      }
      this._note(body, '操作步骤：① 将所有摇杆回中、油门拉到最低 → 点击「一键中位校准」；② 依次把摇杆推到各方向极限 → 点击「记录行程端点」；③ 若需微调可直接编辑下列数值。');
      const br = el('div', 'btn-row');
      br.appendChild(this._btn('一键中位校准', 'btn-accent', () => {
        if (this.input.calibrateCenter()) { this.saveConfig(); this.renderSettings(); }
      }));
      br.appendChild(this._btn('记录行程端点', '', () => {
        if (this.input.calibrateFull()) { this.saveConfig(); this.renderSettings(); }
      }));
      br.appendChild(this._btn('恢复默认', 'btn-danger', () => {
        this.input.resetCalibration(key); this.saveConfig(); this.renderSettings();
      }));
      body.appendChild(br);
      const head = el('div', 'cal-row');
      head.appendChild(el('span', 'ch-label', '通道'));
      head.appendChild(el('span', 'cal-inputs', '最小 / 中位 / 最大（原始值）'));
      head.appendChild(el('span', 'cal-raw', '实时'));
      body.appendChild(head);
      for (const ch of CHANNELS) {
        const cal = prof.calibration[ch];
        const row = el('div', 'cal-row');
        row.appendChild(el('span', 'ch-label', FPV.CHANNEL_SHORT[ch]));
        const inputs = el('div', 'cal-inputs');
        for (const field of ['min', 'center', 'max']) {
          const inp = document.createElement('input');
          inp.type = 'number'; inp.step = '0.01'; inp.value = Number(cal[field]).toFixed(2);
          inp.addEventListener('change', () => {
            this.input.setCalibration(key, ch, field, Number(inp.value));
            this.saveConfig();
          });
          inputs.appendChild(inp);
        }
        row.appendChild(inputs);
        row.appendChild(el('span', 'cal-raw', Number(this.input.raw[ch]).toFixed(2)));
        body.appendChild(row);
      }
      this._note(body, '校准后通道条应显示：油门 0.00 为最低，其余三轴回中显示 0.00。');
    }

    _renderSensitivityTab(body) {
      const s = this.cfg.sensitivity;
      this._sec(body, '全局手感');
      this._slider(body, '总增益 Master', s, 'masterGain', 0.2, 2.0, 0.05, '×');
      this._slider(body, '摇杆死区 Deadband', s, 'deadband', 0, 0.2, 0.01, '');
      this._slider(body, '输入平滑 Smoothing', s, 'smoothing', 0, 0.85, 0.05, '');
      this._slider(body, '键盘油门变化速度', s, 'throttleRamp', 0.2, 2.0, 0.05, '/s');
      this._slider(body, '键盘姿态响应速度', s, 'keyboardRamp', 2, 15, 0.5, '');
      this._slider(body, '自稳最大倾角', s, 'angleMaxTilt', 15, 60, 1, '°');

      this._sec(body, '角速度 Rate（手动模式）');
      for (const ch of ['roll', 'pitch', 'yaw']) {
        this._slider(body, FPV.CHANNEL_LABELS[ch] + ' 速率', s.rates, ch, 80, 900, 10, '°/s');
      }
      this._sec(body, '指数曲线 Expo（中心柔和度）');
      for (const ch of ['roll', 'pitch', 'yaw']) {
        this._slider(body, FPV.CHANNEL_LABELS[ch] + ' Expo', s.expo, ch, 0, 0.9, 0.05, '');
      }

      this._sec(body, '相机与辅助');
      this._slider(body, 'FPV 相机上仰角', this.cfg, 'cameraTilt', 0, 45, 1, '°', () => this.world.updateCameraSettings());
      this._slider(body, 'FPV 视角 FOV', this.cfg, 'cameraFov', 70, 130, 2, '°', () => this.world.updateCameraSettings());
      const mkCheck = (label, obj, key, cb) => {
        const row = el('div', 'form-row');
        row.appendChild(el('label', '', label));
        const inp = document.createElement('input');
        inp.type = 'checkbox'; inp.checked = !!obj[key];
        inp.addEventListener('change', () => { obj[key] = inp.checked; this.saveConfig(); if (cb) cb(inp.checked); });
        row.appendChild(inp);
        body.appendChild(row);
      };
      mkCheck('显示赛道引导线', this.cfg, 'showGuides', () => this.world.updateCameraSettings());
      mkCheck('启用音效', this.cfg, 'soundEnabled', (v) => this.race.sound.setEnabled(v));
      mkCheck('坠毁后自动复位', this.cfg, 'autoRecover');
    }

    _renderSceneTab(body) {
      this._sec(body, '选择场景');
      const defs = FPV.SCENES || {};
      for (const key of Object.keys(defs)) {
        const d = defs[key];
        const active = this.world.sceneKey === key;
        const card = el('div', 'dev-card' + (active ? ' active' : ''));
        card.appendChild(el('span', 'dev-dot ' + (active ? '' : 'idle')));
        const info = el('div', 'dev-info');
        info.appendChild(el('b', '', d.name));
        info.appendChild(el('small', '', d.desc));
        card.appendChild(info);
        const btn = this._btn(active ? '使用中' : '切换', active ? 'btn-accent' : '', () => {
          if (this.actions.switchScene(key)) this.renderSettings();
        });
        if (active) btn.disabled = true;
        card.appendChild(btn);
        body.appendChild(card);
      }
      this._note(body, '切换场景会重置无人机与当前计时（最快单圈保留），导入的自定义模型也会被清除。');
      if (this.world.sceneDef && this.world.sceneDef.credit) {
        this._note(body, '素材署名：' + this.world.sceneDef.credit);
      }
      this._note(body, '建议先用「自稳 Angle」熟悉手感，按 M 可切「手动 Acro」；悬停油门约 45%。依次穿过绿色高亮门，最后穿过金色 FINISH 门完成一圈。');
      const r = this.race.getState();
      this._sec(body, '当前成绩');
      const table = el('table', 'diag-table');
      table.innerHTML = `
        <tr><th>项目</th><th>数值</th></tr>
        <tr><td>完成圈数</td><td>${r.lap}</td></tr>
        <tr><td>最快单圈</td><td>${this.race.format(r.bestLap)}</td></tr>
        <tr><td>碰撞次数</td><td>${r.collisions}</td></tr>
        <tr><td>严重坠毁</td><td>${r.crashCount}</td></tr>`;
      body.appendChild(table);
      const br = el('div', 'btn-row');
      br.appendChild(this._btn('重置飞行', 'btn-accent', () => this.actions.reset()));
      br.appendChild(this._btn('清空成绩', '', () => { this.race.reset(true); this.actions.reset(); this.renderSettings(); }));
      body.appendChild(br);
      this._sec(body, '配置管理');
      const br2 = el('div', 'btn-row');
      br2.appendChild(this._btn('恢复全部默认配置', 'btn-danger', () => {
        this.cfg = FPV.resetConfig();
        location.reload();
      }));
      body.appendChild(br2);
      this._note(body, '所有映射、校准与灵敏度设置均自动保存在本地浏览器。');
    }

    _renderModelTab(body) {
      const m = this.models;
      this._sec(body, '自定义 3D 模型（GLB / GLTF）');
      this._note(body, '支持单文件 .glb（含 Draco 压缩）或 .gltf；可直接把文件拖进画面。Sketchfab 下载：打开模型页 → Download → 选择 glTF/GLB → 登录免费账号下载。模型仅在当前会话生效，不写入本地存储。');
      const makeFileBtn = (label, target, cls) => {
        const b = this._btn(label, cls, () => {
          const inp = document.createElement('input');
          inp.type = 'file'; inp.accept = '.glb,.gltf';
          inp.addEventListener('change', () => {
            const f = inp.files && inp.files[0];
            if (f && m) m.importFile(f, target);
          });
          inp.click();
        });
        return b;
      };
      const br = el('div', 'btn-row');
      br.appendChild(makeFileBtn('导入为无人机外观', 'drone', 'btn-accent'));
      br.appendChild(makeFileBtn('导入为场景摆件', 'prop', ''));
      body.appendChild(br);

      this._sec(body, '无人机外观');
      this._note(body, m && m.state.droneName
        ? '当前模型：' + m.state.droneName + '（FPV 视角自动隐藏，切到追尾视角 V 可查看）'
        : '当前使用内置穿越机模型；导入后可在追尾视角查看外观。');
      if (m && m.state.drone) {
        this._slider(body, '外观缩放', m.state, 'droneScale', 0.3, 3, 0.1, '×', () => m.setDroneTransform(m.state.droneScale, m.state.droneYaw));
        this._slider(body, '机头朝向补偿', m.state, 'droneYaw', -180, 180, 5, '°', () => m.setDroneTransform(m.state.droneScale, m.state.droneYaw));
        const b = el('div', 'btn-row');
        b.appendChild(this._btn('移除外观模型', 'btn-danger', () => m.remove('drone')));
        body.appendChild(b);
      }

      this._sec(body, '场景摆件');
      this._note(body, m && m.state.propName ? '当前摆件：' + m.state.propName : '未导入摆件；建议在追尾视角下调整位置。');
      if (m && m.state.prop) {
        this._slider(body, '摆件缩放', m.state, 'propScale', 0.2, 4, 0.1, '×', () => m.setPropTransform(m.state.propScale, m.state.propX, m.state.propZ, m.state.propCollide));
        this._slider(body, '位置 X', m.state, 'propX', -30, 30, 1, 'm', () => m.setPropTransform(m.state.propScale, m.state.propX, m.state.propZ, m.state.propCollide));
        this._slider(body, '位置 Z', m.state, 'propZ', -30, 30, 1, 'm', () => m.setPropTransform(m.state.propScale, m.state.propX, m.state.propZ, m.state.propCollide));
        const row = el('div', 'form-row');
        row.appendChild(el('label', '', '参与碰撞检测'));
        const cb = document.createElement('input');
        cb.type = 'checkbox'; cb.checked = m.state.propCollide;
        cb.addEventListener('change', () => m.setPropTransform(m.state.propScale, m.state.propX, m.state.propZ, cb.checked));
        row.appendChild(cb); body.appendChild(row);
        const b = el('div', 'btn-row');
        b.appendChild(this._btn('移除摆件', 'btn-danger', () => m.remove('prop')));
        body.appendChild(b);
      }

      this._sec(body, '参考模型与署名（CC BY 4.0）');
      this._note(body, '以下模型均为 CC Attribution 4.0（可商用，须保留作者署名）。面数约 23–33 万，建议按需导入单个模型以保持帧率：');
      const credits = [
        ['Stonehenge DJI Mavic', 'jaymie.james', 'https://sketchfab.com/3d-models/stonehenge-dji-mavic-jaymie-james-0947e454c8ad491593ce867f3d29169e'],
        ['Dji mini 5 pro', 'mmiguelsantos013', 'https://sketchfab.com/3d-models/dji-mini-5-pro-a4e6514b077f42548e4bf226b4b65281'],
        ['Dji Avata 1', 'mmiguelsantos013', 'https://sketchfab.com/3d-models/dji-avata-1-bf61273ea9ab47b6840b3930697fb42a']
      ];
      for (const [title, author, url] of credits) {
        const row = el('div', 'form-row');
        const a = document.createElement('a');
        a.href = url; a.target = '_blank'; a.rel = 'noopener noreferrer';
        a.textContent = title + ' — ' + author;
        a.style.color = 'var(--cyan)'; a.style.textDecoration = 'none';
        row.appendChild(a);
        body.appendChild(row);
      }
    }

    _refreshLiveFields() {
      if (this.activeTab !== 'calibration') return;
      const key = this.input.getActiveDevice().profileKey;
      if (key === 'keyboard') return;
      const rows = $('settings-body').querySelectorAll('.cal-row');
      for (let i = 0; i < CHANNELS.length; i++) {
        const cell = rows[i + 1] && rows[i + 1].querySelector('.cal-raw');
        if (cell) cell.textContent = Number(this.input.raw[CHANNELS[i]]).toFixed(2);
      }
    }

    /* ---------- 虚拟遥控器 ---------- */
    _initVirtualRC() {
      const setup = (padId, knobId, side) => {
        const pad = $(padId), knob = $(knobId);
        const update = (e) => {
          const rect = pad.getBoundingClientRect();
          const radius = rect.width / 2 - 12;
          const cx = rect.left + rect.width / 2, cy = rect.top + rect.height / 2;
          let dx = (e.clientX - cx) / radius, dy = (cy - e.clientY) / radius;
          const len = Math.hypot(dx, dy);
          if (len > 1) { dx /= len; dy /= len; }
          const maxOffset = radius - 10;
          knob.style.transform = `translate(${dx * maxOffset}px, ${-dy * maxOffset}px)`;
          if (side === 'left') {
            this.input.setVirtualStick(0, Math.max(0, dy));   // 油门：上推增大
            this.input.setVirtualStick(1, dx);                // 偏航
          } else {
            this.input.setVirtualStick(2, dy);                // 俯仰：上推前倾
            this.input.setVirtualStick(3, dx);                // 横滚
          }
        };
        const release = () => {
          knob.style.transform = 'translate(0px, 0px)';
          if (side === 'left') {
            this.input.setVirtualStick(0, 0); this.input.setVirtualStick(1, 0);
          } else {
            this.input.setVirtualStick(2, 0); this.input.setVirtualStick(3, 0);
          }
        };
        pad.addEventListener('pointerdown', (e) => { pad.setPointerCapture(e.pointerId); update(e); });
        pad.addEventListener('pointermove', (e) => { if (pad.hasPointerCapture(e.pointerId)) update(e); });
        pad.addEventListener('pointerup', release);
        pad.addEventListener('pointercancel', release);
      };
      setup('vrc-left', 'vrc-knob-left', 'left');
      setup('vrc-right', 'vrc-knob-right', 'right');
      document.querySelectorAll('.vrc-buttons button').forEach(b => {
        const idx = Number(b.dataset.vbtn);
        b.addEventListener('pointerdown', () => this.input.setVirtualButton(idx, true));
        b.addEventListener('pointerup', () => this.input.setVirtualButton(idx, false));
        b.addEventListener('pointerleave', () => this.input.setVirtualButton(idx, false));
      });
    }
  }

  FPV.UI = UI;
})(window);
