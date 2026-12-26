/* ============================================================
 * scenes.js — 场景定义与程序化建模（基础训练场 / 巨石阵遗迹）
 * ============================================================ */
(function (global) {
  'use strict';
  const FPV = global.FPV = global.FPV || {};
  const T = global.THREE;

  function canvasTex(size, draw, repeat) {
    const c = document.createElement('canvas');
    c.width = c.height = size;
    draw(c.getContext('2d'), size);
    const t = new T.CanvasTexture(c);
    t.anisotropy = 4;
    if (repeat) { t.wrapS = t.wrapT = T.RepeatWrapping; t.repeat.set(repeat, repeat); }
    return t;
  }

  function gridTexture() {
    return canvasTex(512, (ctx, s) => {
      ctx.fillStyle = '#1b2430'; ctx.fillRect(0, 0, s, s);
      ctx.strokeStyle = 'rgba(110,160,200,0.22)'; ctx.lineWidth = 2;
      for (let i = 0; i <= s; i += 64) {
        ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, s); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(s, i); ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(110,160,200,0.09)'; ctx.lineWidth = 1;
      for (let i = 32; i < s; i += 64) {
        ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, s); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(s, i); ctx.stroke();
      }
    }, 24);
  }

  function padTexture() {
    return canvasTex(256, (ctx, s) => {
      ctx.fillStyle = '#18212c'; ctx.fillRect(0, 0, s, s);
      ctx.strokeStyle = '#ffcc33'; ctx.lineWidth = 8;
      ctx.beginPath(); ctx.arc(128, 128, 106, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([14, 10]); ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(128, 128, 82, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#ffcc33'; ctx.font = 'bold 92px sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('H', 128, 132);
    });
  }

  function labelTexture(text, color) {
    return canvasTex(256, (ctx, s) => {
      ctx.fillStyle = 'rgba(8,14,22,0.82)'; ctx.fillRect(0, 0, s, 128);
      ctx.strokeStyle = color || '#00e5ff'; ctx.lineWidth = 6;
      ctx.strokeRect(4, 4, 248, 120);
      ctx.fillStyle = color || '#00e5ff';
      ctx.font = 'bold 76px sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(text, 128, 66);
    });
  }
  FPV.makeLabelTexture = labelTexture;

  function stoneTexture() {
    return canvasTex(256, (ctx, s) => {
      ctx.fillStyle = '#8b8b82'; ctx.fillRect(0, 0, s, s);
      let seed = 17;
      const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
      for (let i = 0; i < 900; i++) {
        const x = rnd() * s, y = rnd() * s, r = 1 + rnd() * 9;
        const v = Math.floor(95 + rnd() * 75);
        ctx.fillStyle = `rgba(${v},${v - 2},${v - 10},0.28)`;
        ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
      }
      ctx.strokeStyle = 'rgba(50,52,46,0.22)'; ctx.lineWidth = 1.2;
      for (let i = 0; i < 26; i++) {
        const x = rnd() * s, y = rnd() * s;
        ctx.beginPath(); ctx.moveTo(x, y);
        ctx.lineTo(x + (rnd() - 0.5) * 60, y + (rnd() - 0.5) * 60); ctx.stroke();
      }
      // 苔藓
      for (let i = 0; i < 60; i++) {
        ctx.fillStyle = `rgba(72,96,58,${0.06 + rnd() * 0.12})`;
        ctx.beginPath(); ctx.arc(rnd() * s, rnd() * s, 4 + rnd() * 14, 0, Math.PI * 2); ctx.fill();
      }
    });
  }

  function heathTexture() {
    return canvasTex(1024, (ctx, s) => {
      const cx = s / 2, cy = s / 2;
      ctx.fillStyle = '#2c362a'; ctx.fillRect(0, 0, s, s);
      let seed = 91;
      const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
      for (let i = 0; i < 4200; i++) {
        const a = rnd() * Math.PI * 2, r = Math.sqrt(rnd()) * s * 0.48;
        const v = Math.floor(38 + rnd() * 36);
        ctx.fillStyle = `rgba(${v},${v + 12},${v - 8},0.35)`;
        ctx.beginPath(); ctx.arc(cx + Math.cos(a) * r, cy + Math.sin(a) * r, 2 + rnd() * 7, 0, Math.PI * 2); ctx.fill();
      }
      // 同心石圈刻痕
      ctx.strokeStyle = 'rgba(190,178,148,0.18)'; ctx.lineWidth = 3;
      [150, 230, 310, 410].forEach(r => {
        ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
      });
      // 石板小径
      ctx.strokeStyle = 'rgba(206,190,152,0.12)'; ctx.lineWidth = 9;
      for (let i = 0; i < 16; i++) {
        const a = i * Math.PI / 8;
        ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * 120, cy + Math.sin(a) * 120);
        ctx.lineTo(cx + Math.cos(a) * 460, cy + Math.sin(a) * 460); ctx.stroke();
      }
    });
  }

  function seeded(seed) {
    let s = seed;
    return () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  }

  function addBox(world, w, h, d, x, y, z, mat, label, collide, rotY) {
    const m = new T.Mesh(new T.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    if (rotY) m.rotation.y = rotY;
    world.add(m);
    if (collide) {
      const ex = Math.abs(Math.cos(rotY || 0)) * w / 2 + Math.abs(Math.sin(rotY || 0)) * d / 2;
      const ez = Math.abs(Math.sin(rotY || 0)) * w / 2 + Math.abs(Math.cos(rotY || 0)) * d / 2;
      world.addCollider({
        type: 'box', label: label || '障碍物',
        min: new T.Vector3(x - ex, y - h / 2, z - ez),
        max: new T.Vector3(x + ex, y + h / 2, z + ez)
      });
    }
    return m;
  }

  function addCylinder(world, rTop, rBot, h, x, z, mat, label, collide) {
    const m = new T.Mesh(new T.CylinderGeometry(rTop, rBot, h, 10), mat);
    m.position.set(x, h / 2, z);
    world.add(m);
    if (collide) world.addCollider({ type: 'cylinder', label: label || '立柱', x, z, radius: Math.max(rTop, rBot), yMin: 0, yMax: h });
    return m;
  }

  function nearTrack(world, x, z, pad) {
    const gates = world.gates;
    for (let i = 0; i < gates.length; i++) {
      const g = gates[i];
      if (Math.hypot(x - g.center.x, z - g.center.z) < pad + g.width / 2) return true;
      const next = gates[(i + 1) % gates.length];
      const ax = g.center.x, az = g.center.z, bx = next.center.x, bz = next.center.z;
      const dx = bx - ax, dz = bz - az;
      const len2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / len2));
      if (Math.hypot(x - (ax + t * dx), z - (az + t * dz)) < pad) return true;
    }
    return false;
  }

  /* ---------- 场景 1：基础训练场 ---------- */
  const training = {
    key: 'training',
    name: '基础训练场',
    desc: '网格停机坪、绕桩、障碍墙与悬空平台，适合熟悉四通道与练习第一圈。',
    spawn: { x: 0, y: 0.12, z: 2.6 },
    atmosphere: {
      bg: 0x0d1622, fog: 0.0085,
      hemi: [0x9fd2ff, 0x28323c, 0.95], dir: [0xfff1d6, 1.15, 28, 46, 18], fill: [0x4aa8ff, 0.35, -30, 18, -26]
    },
    gates: [
      { name: '起终点', x: 0, z: -5, y: 3.0, w: 5.6, h: 3.6, yaw: 0 },
      { name: 'G1', x: 0, z: -22, y: 3.0, w: 5.0, h: 3.4, yaw: 0 },
      { name: 'G2', x: -18, z: -30, y: 4.0, w: 5.0, h: 3.4, yaw: -0.65 },
      { name: 'G3', x: -30, z: -8, y: 2.6, w: 5.0, h: 3.4, yaw: Math.PI / 2 },
      { name: 'G4', x: -18, z: 14, y: 4.4, w: 5.0, h: 3.4, yaw: 2.35 },
      { name: 'G5', x: 10, z: 22, y: 3.0, w: 5.0, h: 3.4, yaw: Math.PI / 2 },
      { name: 'G6', x: 24, z: 2, y: 4.0, w: 5.0, h: 3.4, yaw: 0 }
    ],
    build(world) {
      const ground = new T.Mesh(new T.PlaneGeometry(96, 96),
        new T.MeshStandardMaterial({ map: gridTexture(), roughness: 0.92, metalness: 0.05 }));
      ground.rotation.x = -Math.PI / 2;
      world.add(ground);
      const pad = new T.Mesh(new T.CircleGeometry(2.4, 48),
        new T.MeshStandardMaterial({ map: padTexture(), roughness: 0.8, side: T.DoubleSide }));
      pad.rotation.x = -Math.PI / 2; pad.position.set(0, 0.012, 0);
      world.add(pad);

      const B = 45;
      const wallMat = new T.MeshStandardMaterial({ color: 0x26384a, roughness: 0.7, metalness: 0.2 });
      const stripeMat = new T.MeshBasicMaterial({ color: 0xffaa22 });
      [
        { x: 0, z: -B, w: B * 2, d: 0.6 }, { x: 0, z: B, w: B * 2, d: 0.6 },
        { x: -B, z: 0, w: 0.6, d: B * 2 }, { x: B, z: 0, w: 0.6, d: B * 2 }
      ].forEach(s => {
        addBox(world, s.w, 3.2, s.d, s.x, 1.6, s.z, wallMat, '边界围栏', true);
        addBox(world, s.w, 0.18, s.d + 0.04, s.x, 3.2, s.z, stripeMat, '', false);
      });

      const coneMat = new T.MeshStandardMaterial({ color: 0xff6b2b, roughness: 0.55 });
      const stripeMat2 = new T.MeshStandardMaterial({ color: 0xf5f7fa, roughness: 0.6 });
      const wallMat2 = new T.MeshStandardMaterial({ color: 0x4a5b6e, roughness: 0.85 });
      const hazMat = new T.MeshStandardMaterial({ color: 0xffcc33, roughness: 0.6 });
      [[-5,-13],[5,-13],[-8,-18],[8,-18],[-3,4],[3,10],[-3,16],[3,22],[14,-8],[18,14],[-24,-20],[28,12]]
        .forEach(([x, z]) => {
          addCylinder(world, 0.42, 0.5, 3.6, x, z, coneMat, '训练立柱', true);
          [1.2, 2.5].forEach(y => addBox(world, 0.87, 0.35, 0.87, x, y, z, stripeMat2, '', false));
          addBox(world, 1.1, 0.14, 1.1, x, 3.67, z, hazMat, '', false);
        });
      [
        { x: -12, z: -4, w: 0.8, h: 3.2, d: 8 }, { x: 13, z: 6, w: 8, h: 2.6, d: 0.8 },
        { x: 0, z: 13, w: 5, h: 1.8, d: 0.8 }, { x: -24, z: 2, w: 0.8, h: 4.5, d: 7 },
        { x: 22, z: -18, w: 6, h: 3.6, d: 0.8 }
      ].forEach(w => {
        addBox(world, w.w, w.h, w.d, w.x, w.h / 2, w.z, wallMat2, '障碍墙', true);
        addBox(world, w.w + 0.04, 0.16, w.d + 0.04, w.x, w.h, w.z, hazMat, '', false);
      });
      addBox(world, 7, 0.5, 4, -12, 5.2, 17, wallMat2, '悬空平台', true);
      addBox(world, 7.1, 0.1, 4.1, -12, 5.5, 17, hazMat, '', false);
    }
  };

  /* ---------- 场景 2：巨石阵遗迹 ---------- */
  const stonehenge = {
    key: 'stonehenge',
    name: '巨石阵遗迹',
    desc: '黄昏石阵、三石塔门洞与发光信标；穿越中央三石塔、绕外环石柱完成一圈。',
    spawn: { x: 0, y: 0.12, z: 19.5 },
    atmosphere: {
      bg: 0x241f30, fog: 0.0105,
      hemi: [0xffcfa0, 0x2a2b36, 0.85], dir: [0xffb478, 1.35, -45, 16, -28], fill: [0x6f8cff, 0.45, 26, 20, 28]
    },
    gates: [
      { name: '起终点', x: 0, z: 12, y: 3.2, w: 5.6, h: 3.6, yaw: 0 },
      { name: 'G1', x: 0, z: -2, y: 4.0, w: 5.0, h: 3.4, yaw: 0 },
      { name: 'G2', x: -14, z: -16, y: 3.5, w: 5.0, h: 3.4, yaw: -0.7 },
      { name: 'G3', x: -24, z: 0, y: 3.0, w: 5.0, h: 3.4, yaw: Math.PI / 2 },
      { name: 'G4', x: -14, z: 14, y: 4.2, w: 5.0, h: 3.4, yaw: 2.4 },
      { name: 'G5', x: 6, z: 22, y: 3.2, w: 5.0, h: 3.4, yaw: Math.PI / 2 },
      { name: 'G6', x: 14, z: 18, y: 4.0, w: 5.0, h: 3.4, yaw: 0 }
    ],
    build(world) {
      const rnd = seeded(20261226);
      const stoneMat = new T.MeshStandardMaterial({ map: stoneTexture(), roughness: 0.96, metalness: 0.02 });
      const darkStone = new T.MeshStandardMaterial({ color: 0x6c6b62, map: stoneTexture(), roughness: 0.98 });
      const mossMat = new T.MeshStandardMaterial({ color: 0x626b55, roughness: 1 });
      const glowMat = new T.MeshBasicMaterial({ color: 0x49f2e0 });
      const amberMat = new T.MeshBasicMaterial({ color: 0xffb454 });

      // 荒原地面（圆形）
      const ground = new T.Mesh(new T.CircleGeometry(75, 64),
        new T.MeshStandardMaterial({ map: heathTexture(), roughness: 1 }));
      ground.rotation.x = -Math.PI / 2;
      world.add(ground);

      // 起降石台
      const pad = new T.Mesh(new T.CircleGeometry(2.6, 40),
        new T.MeshStandardMaterial({ map: padTexture(), roughness: 0.85, side: T.DoubleSide }));
      pad.rotation.x = -Math.PI / 2; pad.position.set(0, 0.018, 17);
      world.add(pad);

      // 夕阳圆盘
      const sun = new T.Mesh(new T.CircleGeometry(9, 32),
        new T.MeshBasicMaterial({ color: 0xffba78, fog: false }));
      sun.position.set(-55, 13, -48);
      sun.lookAt(0, 4, 17);
      world.add(sun);

      // 中央祭坛石
      addBox(world, 3.4, 0.55, 1.8, 0, 0.28, 0, darkStone, '祭坛石', true, 0.25);

      // 五座三石塔（内马蹄形）：留出门洞可穿越
      const trilithons = [
        { x: 0, z: -2, half: 3.4, h: 6.4, yaw: 0, beamY: 6.0 },
        { x: -9.5, z: -6.5, half: 2.4, h: 5.4, yaw: 0.85, beamY: 5.0 },
        { x: 9.5, z: -6.5, half: 2.4, h: 5.4, yaw: -0.85, beamY: 5.0 },
        { x: -10.5, z: 5.5, half: 2.3, h: 5.0, yaw: 2.25, beamY: 4.6 },
        { x: 10.5, z: 5.5, half: 2.3, h: 5.0, yaw: -2.25, beamY: 4.6 }
      ];
      for (const t of trilithons) {
        const dx = Math.cos(t.yaw) * t.half, dz = -Math.sin(t.yaw) * t.half;
        for (const s of [-1, 1]) {
          const px = t.x + s * dx, pz = t.z + s * dz;
          const h = t.h + (rnd() - 0.5) * 0.3;
          addBox(world, 1.15, h, 1.35, px, h / 2, pz, stoneMat, '三石塔立柱', true, t.yaw);
        }
        addBox(world, t.half * 2 + 2.1, 1.05, 1.5, t.x, t.beamY, t.z, darkStone, '三石塔横梁', true, t.yaw);
      }

      // 外环立石（自动避让赛道路径）
      for (let i = 0; i < 36; i++) {
        const a = i * Math.PI * 2 / 36 + (rnd() - 0.5) * 0.03;
        const r = 20 + (rnd() - 0.5) * 1.6;
        const x = Math.cos(a) * r, z = Math.sin(a) * r;
        if (nearTrack(world, x, z, 3.2)) continue;
        const h = 3.4 + rnd() * 2.0;
        const w = 1.4 + rnd() * 0.8;
        addBox(world, w, h, 1.1 + rnd() * 0.5, x, h / 2, z,
          rnd() > 0.5 ? stoneMat : darkStone, '外环立石', true, a + (rnd() - 0.5) * 0.2);
        // 部分立石带横梁（残存弧门）
        if (i % 5 === 0) {
          const na = a + Math.PI * 2 / 36;
          const nx = Math.cos(na) * r, nz = Math.sin(na) * r;
          if (!nearTrack(world, (x + nx) / 2, (z + nz) / 2, 2.8)) {
            addBox(world, Math.hypot(nx - x, nz - z) + 1.6, 0.85, 1.2,
              (x + nx) / 2, h + 0.25, (z + nz) / 2, darkStone, '石弧门横梁', true, -a);
          }
        }
      }

      // 散落倒石 / 断柱（低矮障碍）
      for (let i = 0; i < 22; i++) {
        const a = rnd() * Math.PI * 2, r = 7 + rnd() * 20;
        const x = Math.cos(a) * r, z = Math.sin(a) * r;
        if (nearTrack(world, x, z, 2.6)) continue;
        addBox(world, 1.2 + rnd() * 2.2, 0.6 + rnd() * 0.7, 1.0 + rnd() * 1.2,
          x, 0.35, z, rnd() > 0.5 ? mossMat : darkStone, '倒伏石块', true, rnd() * Math.PI);
      }

      // 发光信标（引导方向）
      for (let i = 0; i < 10; i++) {
        const a = i * Math.PI * 2 / 10;
        const x = Math.cos(a) * 29, z = Math.sin(a) * 29;
        addCylinder(world, 0.22, 0.32, 3.0, x, z, darkStone, '石制信标', true);
        const cap = new T.Mesh(new T.CylinderGeometry(0.34, 0.34, 0.25, 12), i % 2 ? glowMat : amberMat);
        cap.position.set(x, 3.12, z);
        world.add(cap);
      }

      // 外围低石墙边界（24 段）
      const R = 40, segs = 24;
      for (let i = 0; i < segs; i++) {
        const a = (i + 0.5) * Math.PI * 2 / segs;
        const x = Math.cos(a) * R, z = Math.sin(a) * R;
        const len = 2 * R * Math.tan(Math.PI / segs) + 0.4;
        addBox(world, len, 2.6, 1.0, x, 1.3, z, mossMat, '外围石墙', true, -a + Math.PI / 2);
      }
    }
  };

  /* ---------- 场景 3：霓虹天际线（真实 CC0 上海夜景全景 + 屋顶赛道） ---------- */
  function windowTexture() {
    return canvasTex(512, (ctx, s) => {
      ctx.fillStyle = '#111a2b'; ctx.fillRect(0, 0, s, s);
      const rnd = seeded(4242);
      const cols = ['#ffe6a3', '#8cefff', '#ff8fd0', '#c5e8ff', '#ffd08a'];
      for (let y = 12; y < s; y += 24) {
        for (let x = 12; x < s; x += 28) {
          const lit = rnd();
          if (lit > 0.42) {
            ctx.fillStyle = cols[Math.floor(rnd() * cols.length)];
            ctx.globalAlpha = 0.45 + rnd() * 0.5;
            ctx.fillRect(x, y, 16, 12);
          } else {
            ctx.fillStyle = '#0b1220';
            ctx.globalAlpha = 0.8;
            ctx.fillRect(x, y, 16, 12);
          }
        }
      }
      ctx.globalAlpha = 1;
    });
  }

  const neonCity = {
    key: 'neonCity',
    name: '霓虹天际线',
    desc: '真实上海外滩夜景全景（CC0）下的摩天楼屋顶赛道，穿越霓虹天桥与发光门。',
    credit: '天空全景：Shanghai Bund by Poly Haven（CC0，https://polyhaven.com/a/shanghai_bund）',
    spawn: { x: 0, y: 6.12, z: 16 },
    atmosphere: {
      bg: 0x0a1020, fog: 0.0045,
      hemi: [0x6d9bff, 0x1b1430, 0.75], dir: [0xffc99a, 0.85, -30, 40, -20], fill: [0x49e5ff, 0.55, 28, 22, 26]
    },
    gates: [
      { name: '起终点', x: 0, z: 12, y: 9.0, w: 5.6, h: 3.6, yaw: 0 },
      { name: 'G1', x: 0, z: -6, y: 8.0, w: 5.2, h: 3.6, yaw: 0 },
      { name: 'G2', x: -16, z: -20, y: 10.0, w: 5.0, h: 3.4, yaw: -0.7 },
      { name: 'G3', x: -26, z: 0, y: 6.5, w: 5.0, h: 3.4, yaw: Math.PI / 2 },
      { name: 'G4', x: -14, z: 16, y: 11.0, w: 5.0, h: 3.4, yaw: 2.4 },
      { name: 'G5', x: 8, z: 22, y: 7.5, w: 5.0, h: 3.4, yaw: Math.PI / 2 },
      { name: 'G6', x: 16, z: 16, y: 9.0, w: 5.0, h: 3.4, yaw: 0 }
    ],
    build(world) {
      const rnd = seeded(8818);
      // 真实 CC0 夜景全景作为天空
      const sky = new T.TextureLoader().load('assets/shanghai_bund_night.jpg');
      sky.mapping = T.EquirectangularReflectionMapping;
      sky.encoding = T.sRGBEncoding;
      world.scene.background = sky;
      world.scene.fog = new T.FogExp2(0x0b1022, 0.0042);

      const winTex = windowTexture();
      const facadeMat = new T.MeshStandardMaterial({ map: winTex, roughness: 0.55, metalness: 0.3 });
      const darkMat = new T.MeshStandardMaterial({ color: 0x182235, roughness: 0.7, metalness: 0.35 });
      const roadMat = new T.MeshStandardMaterial({ color: 0x0e1626, roughness: 0.35, metalness: 0.45 });
      const cyanMat = new T.MeshBasicMaterial({ color: 0x2ef2ff });
      const pinkMat = new T.MeshBasicMaterial({ color: 0xff4db8 });
      const amberMat = new T.MeshBasicMaterial({ color: 0xffc857 });

      // 城市地面（湿滑深色）
      const ground = new T.Mesh(new T.PlaneGeometry(180, 180), roadMat);
      ground.rotation.x = -Math.PI / 2;
      world.add(ground);
      // 街道发光线
      for (let i = -70; i <= 70; i += 14) {
        const line = new T.Mesh(new T.PlaneGeometry(0.12, 150), i % 28 === 0 ? cyanMat : pinkMat);
        line.rotation.x = -Math.PI / 2; line.position.set(i, 0.015, 0);
        world.add(line);
        const line2 = line.clone(); line2.rotation.z = Math.PI / 2; line2.position.set(0, 0.015, i);
        world.add(line2);
      }

      // 起降屋顶平台（顶面 y=6）
      addBox(world, 11, 6, 11, 0, 3, 16, darkMat, '起降楼顶', true);
      const pad = new T.Mesh(new T.CircleGeometry(2.5, 40),
        new T.MeshStandardMaterial({ map: padTexture(), roughness: 0.8, side: T.DoubleSide }));
      pad.rotation.x = -Math.PI / 2; pad.position.set(0, 6.02, 16);
      world.add(pad);
      addBox(world, 11.2, 0.16, 11.2, 0, 6.08, 16, cyanMat, '', false);

      // 摩天楼群（自动避开赛道中心线）
      const spots = [
        [-12,-18,10,22,11],[12,-18,11,26,11],[-30,-24,12,18,12],[30,-24,12,24,12],
        [-38,0,11,30,11],[38,0,12,28,12],[-30,24,11,20,11],[30,24,11,22,11],
        [0,-34,14,16,12],[-15,32,10,15,10],[22,32,12,18,11],[-22,4,9,14,9],[22,4,9,16,9],
        [-48,-40,14,26,14],[48,-40,14,24,14],[-48,36,14,22,14],[48,36,14,26,14]
      ];
      for (const [x, z, w, h, d] of spots) {
        if (nearTrack(world, x, z, Math.max(w, d) / 2 + 2.5)) continue;
        addBox(world, w, h, d, x, h / 2, z, facadeMat, '摩天楼', true);
        addBox(world, w + 0.2, 0.3, d + 0.2, x, h, z, rnd() > 0.5 ? cyanMat : pinkMat, '', false);
        // 楼顶设备
        addBox(world, w * 0.3, 1.2, d * 0.3, x, h + 0.6, z, darkMat, '楼顶设备', true);
        // 天线
        const mast = new T.Mesh(new T.CylinderGeometry(0.08, 0.12, 5, 8), darkMat);
        mast.position.set(x + w * 0.3, h + 2.5, z - d * 0.3);
        world.add(mast);
      }

      // 霓虹天桥（G1 上方的跨街结构，可从下方穿过或上方飞越）
      addBox(world, 18, 1.0, 2.2, 0, 12.0, -6, darkMat, '霓虹天桥', true);
      addBox(world, 18.2, 0.14, 2.4, 0, 11.45, -6, cyanMat, '', false);
      addBox(world, 18.2, 0.14, 2.4, 0, 12.55, -6, pinkMat, '', false);
      for (const sx of [-1, 1]) addBox(world, 1.0, 12, 1.0, sx * 8.5, 6, -6, darkMat, '天桥支柱', true);

      // 空中浮台（穿梭平台）
      [[-16, -20, 4.8], [-14, 16, 7.5], [16, 16, 5.0], [8, 22, 3.5]].forEach(([x, z, h]) => {
        addBox(world, 7.5, 0.5, 5.5, x, h, z, darkMat, '空中平台', true);
        addBox(world, 7.7, 0.12, 5.7, x, h + 0.28, z, amberMat, '', false);
      });

      // 全息广告牌障碍
      [[-7, 4, 6, 3.5, pinkMat], [9, -9, 5, 3, cyanMat], [-20, 8, 6, 3.2, amberMat]].forEach(([x, z, w, h, mat]) => {
        addBox(world, w, h, 0.25, x, 5 + h / 2, z, mat, '霓虹广告牌', true);
        addBox(world, 0.2, 5, 0.2, x, 2.5, z, darkMat, '', false);
      });

      // 外围边界（光墙）
      const B = 62;
      [
        { x: 0, z: -B, w: B * 2, d: 0.8 }, { x: 0, z: B, w: B * 2, d: 0.8 },
        { x: -B, z: 0, w: 0.8, d: B * 2 }, { x: B, z: 0, w: 0.8, d: B * 2 }
      ].forEach(s => addBox(world, s.w, 18, s.d, s.x, 9, s.z, darkMat, '城市边界', true));
    }
  };

  /* ---------- 场景 4：真实 3D 场景「Littlest Tokyo」 ---------- */
  const littlestTokyo = {
    key: 'littlestTokyo',
    name: '迷你东京 3D',
    desc: '真实 3D 模型：Glen Fox 的 Littlest Tokyo 微缩街景（含行走巨兽动画），浮台起飞环绕城市竞速。',
    credit: 'Littlest Tokyo by Glen Fox (glenatron), CC BY 4.0 · https://sketchfab.com/3d-models/littlest-tokyo-94b24a60dc1b48248de50bf087c0f042',
    spawn: { x: 0, y: 16.09, z: 34.5 },
    atmosphere: {
      bg: 0x1a1b2e, fog: 0.004,
      hemi: [0xbfc8ff, 0x2a2438, 0.85], dir: [0xffd6a8, 1.2, 30, 46, 24], fill: [0x7cc8ff, 0.45, -30, 20, -26]
    },
    gates: [
      { name: '起终点', x: 0, z: 26, y: 18.0, w: 5.6, h: 3.6, yaw: 0 },
      { name: 'G1', x: -18, z: -6, y: 16.0, w: 5.2, h: 3.6, yaw: -0.4 },
      { name: 'G2', x: -30, z: -24, y: 20.0, w: 5.0, h: 3.4, yaw: -0.7 },
      { name: 'G3', x: -34, z: 4, y: 14.0, w: 5.0, h: 3.4, yaw: Math.PI / 2 },
      { name: 'G4', x: -20, z: 26, y: 22.0, w: 5.0, h: 3.4, yaw: 2.4 },
      { name: 'G5', x: 10, z: 34, y: 16.0, w: 5.0, h: 3.4, yaw: Math.PI / 2 },
      { name: 'G6', x: 26, z: 28, y: 20.0, w: 5.0, h: 3.4, yaw: 0.2 }
    ],
    build(world) {
      const darkMat = new T.MeshStandardMaterial({ color: 0x18202e, roughness: 0.8, metalness: 0.2 });
      const padMat = new T.MeshStandardMaterial({ color: 0x24344a, roughness: 0.6, metalness: 0.4 });
      const cyanMat = new T.MeshBasicMaterial({ color: 0x2ef2ff });
      const ground = new T.Mesh(new T.PlaneGeometry(180, 180),
        new T.MeshStandardMaterial({ color: 0x0f1622, roughness: 0.95 }));
      ground.rotation.x = -Math.PI / 2;
      world.add(ground);

      // 城市外侧空中起降浮台（顶面 y=16）
      addBox(world, 7, 0.5, 7, 0, 15.75, 32, padMat, '起降浮台', true);
      addBox(world, 0.12, 0.12, 7, -3.5, 16.02, 32, cyanMat, '', false);
      addBox(world, 0.12, 0.12, 7, 3.5, 16.02, 32, cyanMat, '', false);
      const pad = new T.Mesh(new T.CircleGeometry(2.2, 40),
        new T.MeshStandardMaterial({ map: padTexture(), roughness: 0.8, side: T.DoubleSide }));
      pad.rotation.x = -Math.PI / 2; pad.position.set(0, 16.02, 32);
      world.add(pad);
      addBox(world, 0.6, 16, 0.6, -3, 8, 32, darkMat, '浮台支柱', true);
      addBox(world, 0.6, 16, 0.6, 3, 8, 32, darkMat, '浮台支柱', true);

      // 赛道引导浮标（自动避让赛道路径）
      const beaconMat = new T.MeshBasicMaterial({ color: 0xffc857 });
      [[-12, 10], [-28, -14], [-40, 12], [-10, 36], [22, 36]].forEach(([x, z]) => {
        if (nearTrack(world, x, z, 3.0)) return;
        addCylinder(world, 0.2, 0.28, 16, x, z, darkMat, '赛道浮标柱', true);
        const cap = new T.Mesh(new T.CylinderGeometry(0.34, 0.34, 0.25, 10), beaconMat);
        cap.position.set(x, 16.1, z);
        world.add(cap);
      });

      // 真实 GLB 场景（Draco 压缩 + 内置动画）
      world.loadGLBScene('assets/LittlestTokyo.glb', 36, (gltf, root) => {
        world.addModelColliders(root, '东京建筑');
        if (FPV.app && FPV.app.ui) FPV.app.ui.showEvent('已载入真实 3D 场景：Littlest Tokyo', 'success');
      }, (err) => {
        if (FPV.app && FPV.app.ui) {
          FPV.app.ui.showAlert('tokyo-load', 'error',
            '无法加载 assets/LittlestTokyo.glb：' + (err && err.message ? err.message : '文件缺失，请确认 assets 目录已上传'));
        }
      });
    }
  };

  FPV.SCENES = { training, stonehenge, neonCity, littlestTokyo };
})(window);
