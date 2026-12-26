/* ============================================================
 * config.js — 默认配置、通道定义与本地持久化
 * ============================================================ */
(function (global) {
  'use strict';
  const FPV = global.FPV = global.FPV || {};

  const CHANNELS = ['throttle', 'yaw', 'pitch', 'roll'];
  const CHANNEL_LABELS = {
    throttle: '油门 THR',
    yaw: '偏航 YAW',
    pitch: '俯仰 PIT',
    roll: '横滚 ROL'
  };
  const CHANNEL_SHORT = { throttle: 'THR', yaw: 'YAW', pitch: 'PIT', roll: 'ROL' };

  const STORAGE_KEY = 'fpv_sim_config_v1';

  function defaultConfig() {
    return {
      activeDevice: 'keyboard',
      sceneKey: 'training',
      gameMode: 'practice',
      cameraMode: 'fpv',
      cameraTilt: 20,      // 度，FPV 相机上仰角
      cameraFov: 100,      // 度
      showGuides: true,
      soundEnabled: true,
      autoRecover: false,
      // 全局灵敏度
      sensitivity: {
        masterGain: 1.0,
        deadband: 0.04,
        smoothing: 0.35,     // 0..0.9 一阶低通系数
        keyboardRamp: 6.0,   // 键盘姿态摇杆响应速度
        throttleRamp: 0.85,  // 键盘油门每秒变化量
        angleMaxTilt: 38,    // 自稳模式最大倾角(度)
        rates: {
          roll: 520,         // deg/s
          pitch: 480,
          yaw: 280
        },
        expo: {
          roll: 0.35,
          pitch: 0.35,
          yaw: 0.25
        }
      },
      // 每个设备档位的映射与校准
      profiles: {
        keyboard: {
          label: '键盘',
          mapping: {
            throttle: { pos: 'KeyW', neg: 'KeyS', invert: false },
            yaw: { pos: 'KeyD', neg: 'KeyA', invert: false },
            pitch: { pos: 'ArrowUp', neg: 'ArrowDown', invert: false },
            roll: { pos: 'ArrowRight', neg: 'ArrowLeft', invert: false }
          },
          functions: {
            arm: 'Space',
            reset: 'KeyR',
            mode: 'KeyM',
            view: 'KeyV',
            pause: 'KeyP'
          },
          calibration: {
            throttle: { min: 0, center: 0, max: 1 },
            yaw: { min: -1, center: 0, max: 1 },
            pitch: { min: -1, center: 0, max: 1 },
            roll: { min: -1, center: 0, max: 1 }
          }
        },
        gamepad: {
          label: '游戏手柄 (Mode 2 · 左油门偏航)',
          mapping: {
            throttle: { source: 'axis', index: 1, invert: true },
            yaw: { source: 'axis', index: 0, invert: false },
            pitch: { source: 'axis', index: 3, invert: true },
            roll: { source: 'axis', index: 2, invert: false }
          },
          functions: {
            arm: { source: 'button', index: 0 },
            reset: { source: 'button', index: 2 },
            mode: { source: 'button', index: 1 },
            view: { source: 'button', index: 3 },
            pause: { source: 'button', index: 9 }
          },
          calibration: {
            throttle: { min: -1, center: -1, max: 1 },
            yaw: { min: -1, center: 0, max: 1 },
            pitch: { min: -1, center: 0, max: 1 },
            roll: { min: -1, center: 0, max: 1 }
          }
        },
        'rc-usb': {
          label: '遥控器 (USB 摇杆 / AETR)',
          mapping: {
            roll: { source: 'axis', index: 0, invert: false, ppm: true },
            pitch: { source: 'axis', index: 1, invert: false, ppm: true },
            throttle: { source: 'axis', index: 2, invert: false, ppm: true },
            yaw: { source: 'axis', index: 3, invert: false, ppm: true }
          },
          functions: {
            arm: { source: 'button', index: 4 },
            reset: { source: 'button', index: 6 },
            mode: { source: 'button', index: 5 },
            view: { source: 'button', index: 7 },
            pause: { source: 'button', index: 9 }
          },
          calibration: {
            throttle: { min: -1, center: -1, max: 1 },
            yaw: { min: -1, center: 0, max: 1 },
            pitch: { min: -1, center: 0, max: 1 },
            roll: { min: -1, center: 0, max: 1 }
          }
        },
        'rc-serial': {
          label: '遥控器 (串口 CRSF/SBUS/IBUS)',
          mapping: {
            roll: { source: 'channel', index: 0, invert: false },
            pitch: { source: 'channel', index: 1, invert: false },
            throttle: { source: 'channel', index: 2, invert: false },
            yaw: { source: 'channel', index: 3, invert: false }
          },
          functions: {
            arm: { source: 'channel', index: 4, threshold: 0.5 },
            reset: { source: 'channel', index: 5, threshold: 0.5 },
            mode: { source: 'channel', index: 6, threshold: 0.5 },
            view: { source: 'channel', index: 7, threshold: 0.5 },
            pause: 'KeyP'
          },
          calibration: {
            throttle: { min: 0, center: 0, max: 1 },
            yaw: { min: 0, center: 0.5, max: 1 },
            pitch: { min: 0, center: 0.5, max: 1 },
            roll: { min: 0, center: 0.5, max: 1 }
          }
        },
        'rc-virtual': {
          label: '虚拟遥控器 (屏幕摇杆)',
          mapping: {
            throttle: { source: 'virtual', index: 0, invert: false },
            yaw: { source: 'virtual', index: 1, invert: false },
            pitch: { source: 'virtual', index: 2, invert: false },
            roll: { source: 'virtual', index: 3, invert: false }
          },
          functions: {
            arm: { source: 'button', index: 0 },
            reset: { source: 'button', index: 1 },
            mode: { source: 'button', index: 2 },
            view: { source: 'button', index: 3 },
            pause: 'KeyP'
          },
          calibration: {
            throttle: { min: 0, center: 0, max: 1 },
            yaw: { min: -1, center: 0, max: 1 },
            pitch: { min: -1, center: 0, max: 1 },
            roll: { min: -1, center: 0, max: 1 }
          }
        }
      }
    };
  }

  function deepMerge(target, src) {
    if (!src || typeof src !== 'object') return target;
    for (const k of Object.keys(src)) {
      const v = src[k];
      if (v && typeof v === 'object' && !Array.isArray(v) && target[k] && typeof target[k] === 'object') {
        deepMerge(target[k], v);
      } else if (v !== undefined) {
        target[k] = v;
      }
    }
    return target;
  }

  function loadConfig() {
    const cfg = defaultConfig();
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const saved = JSON.parse(raw);
        deepMerge(cfg, saved);
        // 迁移旧版默认：左摇杆油门+横滚 -> 标准 Mode 2（左油门+偏航，右俯仰+横滚）
        const gm = cfg.profiles.gamepad.mapping;
        if (gm.throttle.index === 1 && gm.yaw.index === 2 && gm.pitch.index === 3 && gm.roll.index === 0) {
          cfg.profiles.gamepad.mapping = defaultConfig().profiles.gamepad.mapping;
          cfg.profiles.gamepad.label = defaultConfig().profiles.gamepad.label;
        }
      }
    } catch (e) {
      console.warn('读取本地配置失败，使用默认配置', e);
    }
    return cfg;
  }

  function saveConfig(cfg) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(cfg));
      return true;
    } catch (e) {
      console.warn('保存配置失败', e);
      return false;
    }
  }

  function resetConfig() {
    const cfg = defaultConfig();
    saveConfig(cfg);
    return cfg;
  }

  FPV.CHANNELS = CHANNELS;
  FPV.CHANNEL_LABELS = CHANNEL_LABELS;
  FPV.CHANNEL_SHORT = CHANNEL_SHORT;
  FPV.defaultConfig = defaultConfig;
  FPV.loadConfig = loadConfig;
  FPV.saveConfig = saveConfig;
  FPV.resetConfig = resetConfig;

  /* 按键码友好名称 */
  const KEY_NAMES = {
    Space: '空格', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→',
    ShiftLeft: '左Shift', ShiftRight: '右Shift', ControlLeft: '左Ctrl', ControlRight: '右Ctrl',
    AltLeft: '左Alt', AltRight: '右Alt', Enter: '回车', Tab: 'Tab', Escape: 'Esc',
    Backspace: '退格', BracketLeft: '[', BracketRight: ']', Semicolon: ';', Quote: "'",
    Comma: ',', Period: '.', Slash: '/', Backslash: '\\', Minus: '-', Equal: '='
  };
  FPV.keyName = function (code) {
    if (!code) return '—';
    if (KEY_NAMES[code]) return KEY_NAMES[code];
    if (/^Key[A-Z]$/.test(code)) return code.slice(3);
    if (/^Digit[0-9]$/.test(code)) return code.slice(5);
    if (/^Numpad/.test(code)) return '小键盘' + code.slice(6);
    if (/^F[0-9]+$/.test(code)) return code;
    return code;
  };
})(window);
