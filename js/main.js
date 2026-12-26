/* ============================================================
 * main.js — 启动入口、固定步长仿真循环、碰撞与功能动作调度
 * ============================================================ */
(function (global) {
  'use strict';
  const FPV = global.FPV = global.FPV || {};

  function boot() {
    if (!global.THREE || !FPV.InputManager || !FPV.World || !FPV.UI) {
      document.body.innerHTML =
        '<div style="padding:40px;font:15px/1.8 sans-serif;color:#e8f1f8;background:#0b121c;height:100%">' +
        '<h2 style="color:#ff5d6c">资源加载失败</h2>' +
        '<p>没有找到 <code>vendor/three.min.js</code> 或 <code>js/*.js</code>。' +
        '请确认部署到 GitHub Pages 时把整个项目目录（index.html、css、js、vendor）一起上传，且文件名大小写一致。</p></div>';
      return;
    }
    const cfg = FPV.loadConfig();
    const canvas = document.getElementById('viewport');
    let ui = null;
    let paused = false;
    let hasSession = false;
    const pendingAlerts = [];

    const initialScene = (FPV.SCENES && (FPV.SCENES[cfg.sceneKey] || FPV.SCENES.training)) || null;
    const physics = new FPV.DronePhysics(initialScene ? initialScene.spawn : null);
    const world = new FPV.World(canvas, cfg);
    const input = new FPV.InputManager(cfg, {
      onAlert: (key, level, message) => {
        if (ui) ui.showAlert(key, level, message);
        else pendingAlerts.push([key, level, message]);
      },
      onFunction: (fn) => {
        if (ui && (ui.captureHandler || ui.isMainMenuOpen())) return; // 录制按键或主菜单时屏蔽飞行动作
        if (actions[fn]) actions[fn]();
      },
      onDeviceChange: (dev) => {
        if (ui) {
          ui.showEvent('已切换控制设备：' + dev.label.split(' · ')[0], 'success');
          ui.renderSettings();
        }
      }
    });
    const race = new FPV.RaceManager(world, physics, cfg, {
      onEvent: (text, kind) => { if (ui) ui.showEvent(text, kind); }
    });

    const actions = {
      arm() {
        race.sound.ensure();
        if (ui && ui.captureHandler) return;
        const on = physics.arm();
        race.onArm(on);
      },
      reset() { resetFlight(); },
      mode() {
        physics.setMode(physics.mode === 'acro' ? 'angle' : 'acro');
        ui.showEvent('飞行模式：' + (physics.mode === 'acro' ? '手动 Acro' : '自稳 Angle'), 'info');
      },
      view() {
        world.setCameraMode(world.cfg.cameraMode === 'fpv' ? 'chase' : 'fpv');
        FPV.saveConfig(cfg);
        ui.showEvent('视角：' + (world.cfg.cameraMode === 'fpv' ? '第一人称 FPV' : '追尾视角'), 'info');
      },
      pause() {
        paused = !paused;
        ui.showEvent(paused ? '仿真已暂停' : '仿真已继续', 'info');
      },
      switchScene(key) {
        const def = FPV.SCENES && FPV.SCENES[key];
        if (!def) return false;
        cfg.sceneKey = key;
        world.loadScene(key);
        physics.defaultSpawn = def.spawn;
        resetFlight();
        FPV.saveConfig(cfg);
        ui.showEvent('已切换场景：' + def.name, 'success');
        if (ui.isSettingsOpen()) ui.renderSettings();
        return true;
      },
      openMenu() {
        ui.showMainMenu(hasSession);
        ui.closeSettings();
      },
      continueGame() {
        ui.hideMainMenu();
      },
      startGame(sceneKey, mode) {
        const def = (FPV.SCENES && FPV.SCENES[sceneKey]) || FPV.SCENES.training;
        cfg.sceneKey = def.key;
        cfg.gameMode = mode === 'free' ? 'free' : 'practice';
        if (world.sceneKey !== def.key) world.loadScene(def.key);
        physics.defaultSpawn = def.spawn;
        race.setMode(cfg.gameMode);
        resetFlight();
        FPV.saveConfig(cfg);
        ui.hideMainMenu();
        ui.closeSettings();
        hasSession = true;
        race.sound.ensure();
        ui.showEvent(`开始飞行：${def.name} · ${cfg.gameMode === 'free' ? '自由模式' : '练习模式'}`, 'success');
      }
    };

    const models = FPV.ModelManager ? new FPV.ModelManager(world, {
      ui: null,
      alert: (key, level, message) => ui ? ui.showAlert(key, level, message) : pendingAlerts.push([key, level, message]),
      notify: (text, kind) => { if (ui) ui.showEvent(text, kind); }
    }) : null;

    ui = new FPV.UI({ cfg, input, physics, race, world, models, actions });
    if (models) models.ui = ui;
    pendingAlerts.forEach(a => ui.showAlert(a[0], a[1], a[2]));
    pendingAlerts.length = 0;
    ui.showMainMenu(false);

    function resetFlight() {
      physics.reset();
      input.keyboardThrottle = 0;
      race.reset(false);
      ui.showEvent('已重置到起降点 · 按解锁键重新起飞', 'info');
    }

    window.addEventListener('keydown', (e) => {
      if (ui.captureHandler) return;
      if (e.code === 'Escape') {
        e.preventDefault();
        ui.toggleSettings();
      }
    });

    // 首次用户交互初始化音频
    window.addEventListener('pointerdown', () => race.sound.ensure(), { once: true });

    let last = performance.now();
    let acc = 0;
    let fps = 60;
    let lastCollisionTime = 0;
    let autoRecoverAt = 0;
    const FIXED = 1 / 120;

    function frame(now) {
      requestAnimationFrame(frame);
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;
      fps += (1 / Math.max(dt, 0.001) - fps) * 0.08;

      if (!paused && !ui.isMainMenuOpen()) {
        acc += dt;
        const cmd = input.commands;
        let iterations = 0;
        while (acc >= FIXED && iterations++ < 8) {
          const prev = physics.pos.clone();
          const stepRes = physics.step(FIXED, cmd, cfg.sensitivity);
          let impact = stepRes.groundImpact;

          const hit = world.checkCollision(physics.pos, FPV.PHYSICS.radius);
          if (hit) {
            physics.pos.addScaledVector(hit.normal, hit.penetration + 0.002);
            const approach = -physics.vel.dot(hit.normal);
            const isTop = hit.normal.y > 0.7;
            if (approach > 0) physics.applyCollision(hit.normal, isTop ? 0.02 : 0.22, approach);
            if (isTop && approach < 3) physics.onGround = true;
            if (approach > impact) impact = approach;
          }
          if (impact > 1.1 && now - lastCollisionTime > 320) {
            lastCollisionTime = now;
            race.onCollision(hit ? hit.label : '地面', impact);
          }
          race.update(FIXED, prev, physics.getTelemetry());
          acc -= FIXED;
        }
        if (acc > FIXED * 8) acc = 0;

        if (physics.crashed && cfg.autoRecover) {
          if (!autoRecoverAt) autoRecoverAt = now + 1300;
          if (now > autoRecoverAt) { autoRecoverAt = 0; resetFlight(); }
        } else autoRecoverAt = 0;
      }

      world.render(physics, dt);
      ui.update(physics.getTelemetry(), race.getState(), fps);
    }
    requestAnimationFrame(frame);

    // 暴露给控制台便于调试
    FPV.app = { cfg, input, physics, world, race, ui, models, actions, resetFlight };
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})(window);
