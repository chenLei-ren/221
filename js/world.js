/* ============================================================
 * world.js — Three.js 训练场景、赛道门、障碍物、碰撞几何与相机
 * ============================================================ */
(function (global) {
  'use strict';
  const FPV = global.FPV = global.FPV || {};
  const T = global.THREE;

  function makeGridTexture() {
    const c = document.createElement('canvas');
    c.width = c.height = 512;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#1b2430';
    ctx.fillRect(0, 0, 512, 512);
    ctx.strokeStyle = 'rgba(110,160,200,0.22)';
    ctx.lineWidth = 2;
    for (let i = 0; i <= 512; i += 64) {
      ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, 512); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(512, i); ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(110,160,200,0.09)';
    ctx.lineWidth = 1;
    for (let i = 32; i < 512; i += 64) {
      ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, 512); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(512, i); ctx.stroke();
    }
    const tex = new T.CanvasTexture(c);
    tex.wrapS = tex.wrapT = T.RepeatWrapping;
    tex.repeat.set(24, 24);
    tex.anisotropy = 4;
    return tex;
  }

  function makeLabelTexture(text, color) {
    const c = document.createElement('canvas');
    c.width = 256; c.height = 128;
    const ctx = c.getContext('2d');
    ctx.fillStyle = 'rgba(8,14,22,0.82)';
    ctx.fillRect(0, 0, 256, 128);
    ctx.strokeStyle = color || '#00e5ff';
    ctx.lineWidth = 6;
    ctx.strokeRect(4, 4, 248, 120);
    ctx.fillStyle = color || '#00e5ff';
    ctx.font = 'bold 76px sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(text, 128, 66);
    return new T.CanvasTexture(c);
  }

  function makePadTexture() {
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#18212c';
    ctx.fillRect(0, 0, 256, 256);
    ctx.strokeStyle = '#ffcc33'; ctx.lineWidth = 8;
    ctx.beginPath(); ctx.arc(128, 128, 106, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([14, 10]); ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(128, 128, 82, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#ffcc33'; ctx.font = 'bold 92px sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('H', 128, 132);
    return new T.CanvasTexture(c);
  }

  class World {
    constructor(canvas, config) {
      this.cfg = config;
      this.canvas = canvas;
      this.renderer = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      this.renderer.setSize(window.innerWidth, window.innerHeight, false);
      this.renderer.shadowMap.enabled = false;
      this.renderer.outputEncoding = T.sRGBEncoding;

      this.scene = new T.Scene();
      this.scene.background = new T.Color(0x0d1622);
      this.scene.fog = new T.FogExp2(0x0d1622, 0.0085);

      this.camera = new T.PerspectiveCamera(config.cameraFov, window.innerWidth / window.innerHeight, 0.05, 350);
      this.fpvCamera = new T.PerspectiveCamera(config.cameraFov, window.innerWidth / window.innerHeight, 0.05, 350);
      this.chaseCamera = new T.PerspectiveCamera(80, window.innerWidth / window.innerHeight, 0.05, 350);

      this.colliders = [];      // {type:'box'|'cylinder', ...}
      this.gates = [];          // {center, normal, width, height, group, frameMats, labelMat}
      this.propHubs = [];
      this.shake = 0;
      this.nextGateIndex = 0;

      this._buildLights();
      this._buildGround();
      this._buildGates();
      this._buildObstacles();
      this._buildDrone();
      this._buildGuides();
      this.setCameraMode(config.cameraMode);
      window.addEventListener('resize', () => this.resize());
    }

    resize() {
      const w = window.innerWidth, h = window.innerHeight;
      this.renderer.setSize(w, h, false);
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.fpvCamera.aspect = w / h;
      this.fpvCamera.updateProjectionMatrix();
      this.chaseCamera.aspect = w / h;
      this.chaseCamera.updateProjectionMatrix();
    }

    _buildLights() {
      const hemi = new T.HemisphereLight(0x9fd2ff, 0x28323c, 0.95);
      this.scene.add(hemi);
      const dir = new T.DirectionalLight(0xfff1d6, 1.15);
      dir.position.set(28, 46, 18);
      this.scene.add(dir);
      const fill = new T.DirectionalLight(0x4aa8ff, 0.35);
      fill.position.set(-30, 18, -26);
      this.scene.add(fill);
    }

    _buildGround() {
      const ground = new T.Mesh(
        new T.PlaneGeometry(96, 96),
        new T.MeshStandardMaterial({ map: makeGridTexture(), roughness: 0.92, metalness: 0.05 })
      );
      ground.rotation.x = -Math.PI / 2;
      this.scene.add(ground);

      // 起降 pad
      const pad = new T.Mesh(
        new T.CircleGeometry(2.4, 48),
        new T.MeshStandardMaterial({ map: makePadTexture(), roughness: 0.8, side: T.DoubleSide })
      );
      pad.rotation.x = -Math.PI / 2;
      pad.position.set(0, 0.012, 0);
      this.scene.add(pad);

      // 边界围栏（视觉 + 碰撞）
      const B = 45;
      const wallMat = new T.MeshStandardMaterial({ color: 0x26384a, roughness: 0.7, metalness: 0.2 });
      const stripeMat = new T.MeshBasicMaterial({ color: 0xffaa22 });
      const specs = [
        { x: 0, z: -B, w: B * 2, d: 0.6, nx: 0, nz: 1 },
        { x: 0, z: B, w: B * 2, d: 0.6, nx: 0, nz: -1 },
        { x: -B, z: 0, w: 0.6, d: B * 2, nx: 1, nz: 0 },
        { x: B, z: 0, w: 0.6, d: B * 2, nx: -1, nz: 0 }
      ];
      for (const s of specs) {
        const m = new T.Mesh(new T.BoxGeometry(s.w, 3.2, s.d), wallMat);
        m.position.set(s.x, 1.6, s.z);
        this.scene.add(m);
        const stripe = new T.Mesh(new T.BoxGeometry(s.w, 0.18, s.d + 0.04), stripeMat);
        stripe.position.set(s.x, 3.2, s.z);
        this.scene.add(stripe);
        this.colliders.push({
          type: 'box', label: '边界围栏',
          min: new T.Vector3(s.x - s.w / 2, 0, s.z - s.d / 2),
          max: new T.Vector3(s.x + s.w / 2, 3.2, s.z + s.d / 2)
        });
      }
    }

    _buildGates() {
      // 赛道：G0 起终点门，G1..G6 计时门
      const defs = [
        { name: '起终点', x: 0, z: -5, y: 3.0, w: 5.6, h: 3.6, yaw: 0 },
        { name: 'G1', x: 0, z: -22, y: 3.0, w: 5.0, h: 3.4, yaw: 0 },
        { name: 'G2', x: -18, z: -30, y: 4.0, w: 5.0, h: 3.4, yaw: -0.65 },
        { name: 'G3', x: -30, z: -8, y: 2.6, w: 5.0, h: 3.4, yaw: Math.PI / 2 },
        { name: 'G4', x: -18, z: 14, y: 4.4, w: 5.0, h: 3.4, yaw: 2.35 },
        { name: 'G5', x: 10, z: 22, y: 3.0, w: 5.0, h: 3.4, yaw: Math.PI / 2 },
        { name: 'G6', x: 24, z: 2, y: 4.0, w: 5.0, h: 3.4, yaw: 0 }
      ];
      for (let i = 0; i < defs.length; i++) {
        const d = defs[i];
        const group = new T.Group();
        group.position.set(d.x, 0, d.z);
        group.rotation.y = d.yaw;
        const frameMat = new T.MeshStandardMaterial({
          color: 0x19d8ff, emissive: 0x0a7a99, emissiveIntensity: 0.75,
          roughness: 0.35, metalness: 0.5
        });
        const bar = 0.26;
        const bottomY = d.y - d.h / 2;
        const topY = d.y + d.h / 2;
        const left = new T.Mesh(new T.BoxGeometry(bar, d.h, bar), frameMat);
        left.position.set(-d.w / 2, d.y, 0);
        const right = left.clone(); right.position.x = d.w / 2;
        const top = new T.Mesh(new T.BoxGeometry(d.w + bar, bar, bar), frameMat);
        top.position.set(0, topY, 0);
        const bottom = new T.Mesh(new T.BoxGeometry(d.w + bar, bar, bar), frameMat);
        bottom.position.set(0, bottomY, 0);
        group.add(left, right, top, bottom);

        const inner = new T.Mesh(
          new T.PlaneGeometry(d.w - 0.2, d.h - 0.2),
          new T.MeshBasicMaterial({ color: 0x00d9ff, transparent: true, opacity: 0.075, side: T.DoubleSide, depthWrite: false })
        );
        inner.position.set(0, d.y, 0);
        group.add(inner);

        const labelMat = new T.MeshBasicMaterial({ map: makeLabelTexture(i === 0 ? 'FINISH' : 'G' + i, '#00e5ff'), transparent: true, side: T.DoubleSide });
        const label = new T.Mesh(new T.PlaneGeometry(1.6, 0.8), labelMat);
        label.position.set(0, topY + 0.55, 0);
        group.add(label);

        // 支撑腿（地面到门下沿）
        const footMat = new T.MeshStandardMaterial({ color: 0x334455, roughness: 0.8 });
        for (const sx of [-1, 1]) {
          const legH = Math.max(0.1, bottomY);
          const leg = new T.Mesh(new T.BoxGeometry(0.14, legH, 0.14), footMat);
          leg.position.set(sx * d.w / 2, legH / 2, 0);
          const foot = new T.Mesh(new T.BoxGeometry(0.7, 0.16, 0.7), footMat);
          foot.position.set(sx * d.w / 2, 0.08, 0);
          group.add(leg, foot);
        }
        this.scene.add(group);

        // 通行方向：门本地 -Z 方向为前进方向
        const normal = new T.Vector3(0, 0, -1).applyAxisAngle(new T.Vector3(0, 1, 0), d.yaw).normalize();
        this.gates.push({
          id: i, name: d.name,
          center: new T.Vector3(d.x, d.y, d.z),
          normal, width: d.w, height: d.h, yaw: d.yaw,
          group, frameMat, innerMat: inner.material, labelMat,
          colliders: this._gateColliders(d, i)
        });
        this.colliders.push(...this.gates[this.gates.length - 1].colliders);
      }
    }

    _gateColliders(d, id) {
      const list = [];
      const rot = new T.Matrix4().makeRotationY(d.yaw);
      const addLocalBox = (cx, cy, cz, sx, sy, sz) => {
        const c = new T.Vector3(cx, cy, cz).applyMatrix4(rot).add(new T.Vector3(d.x, 0, d.z));
        const ex = Math.abs(Math.cos(d.yaw)) * sx / 2 + Math.abs(Math.sin(d.yaw)) * sz / 2;
        const ez = Math.abs(Math.sin(d.yaw)) * sx / 2 + Math.abs(Math.cos(d.yaw)) * sz / 2;
        list.push({
          type: 'box', label: `赛道门 ${id === 0 ? '起终点' : 'G' + id}`,
          min: new T.Vector3(c.x - ex, cy - sy / 2, c.z - ez),
          max: new T.Vector3(c.x + ex, cy + sy / 2, c.z + ez)
        });
      };
      addLocalBox(-d.w / 2, d.y, 0, 0.26, d.h, 0.26);
      addLocalBox(d.w / 2, d.y, 0, 0.26, d.h, 0.26);
      addLocalBox(0, d.y + d.h / 2, 0, d.w + 0.26, 0.26, 0.26);
      addLocalBox(0, d.y - d.h / 2, 0, d.w + 0.26, 0.26, 0.26);
      return list;
    }

    _buildObstacles() {
      const coneMat = new T.MeshStandardMaterial({ color: 0xff6b2b, roughness: 0.55, metalness: 0.1 });
      const stripeMat = new T.MeshStandardMaterial({ color: 0xf5f7fa, roughness: 0.6 });
      const wallMat = new T.MeshStandardMaterial({ color: 0x4a5b6e, roughness: 0.85 });
      const hazMat = new T.MeshStandardMaterial({ color: 0xffcc33, roughness: 0.6 });

      // 绕桩训练：6 根立柱
      const pylons = [
        [-5, -13], [5, -13], [-8, -18], [8, -18],
        [-3, 4], [3, 10], [-3, 16], [3, 22],
        [14, -8], [18, 14], [-24, -20], [28, 12]
      ];
      for (const [x, z] of pylons) {
        const h = 3.6;
        const cyl = new T.Mesh(new T.CylinderGeometry(0.42, 0.5, h, 16), coneMat);
        cyl.position.set(x, h / 2, z);
        const s1 = new T.Mesh(new T.CylinderGeometry(0.435, 0.445, 0.35, 16), stripeMat);
        s1.position.set(x, 1.2, z);
        const s2 = s1.clone(); s2.position.y = 2.5;
        const cap = new T.Mesh(new T.CylinderGeometry(0.55, 0.55, 0.14, 16), hazMat);
        cap.position.set(x, h + 0.07, z);
        this.scene.add(cyl, s1, s2, cap);
        this.colliders.push({ type: 'cylinder', label: '训练立柱', x, z, radius: 0.5, yMin: 0, yMax: h + 0.14 });
      }

      // 障碍墙
      const walls = [
        { x: -12, z: -4, w: 0.8, h: 3.2, d: 8.0 },
        { x: 13, z: 6, w: 8.0, h: 2.6, d: 0.8 },
        { x: 0, z: 13, w: 5.0, h: 1.8, d: 0.8 },
        { x: -24, z: 2, w: 0.8, h: 4.5, d: 7.0 },
        { x: 22, z: -18, w: 6.0, h: 3.6, d: 0.8 }
      ];
      for (const w of walls) {
        const mesh = new T.Mesh(new T.BoxGeometry(w.w, w.h, w.d), wallMat);
        mesh.position.set(w.x, w.h / 2, w.z);
        const trim = new T.Mesh(new T.BoxGeometry(w.w + 0.04, 0.16, w.d + 0.04), hazMat);
        trim.position.set(w.x, w.h, w.z);
        this.scene.add(mesh, trim);
        this.colliders.push({
          type: 'box', label: '障碍墙',
          min: new T.Vector3(w.x - w.w / 2, 0, w.z - w.d / 2),
          max: new T.Vector3(w.x + w.w / 2, w.h, w.z + w.d / 2)
        });
      }

      // 悬空平台（可从下方穿越或上方飞过）
      const plat = new T.Mesh(new T.BoxGeometry(7, 0.5, 4), wallMat);
      plat.position.set(-12, 5.2, 17);
      const platTrim = new T.Mesh(new T.BoxGeometry(7.1, 0.1, 4.1), hazMat);
      platTrim.position.set(-12, 5.5, 17);
      this.scene.add(plat, platTrim);
      this.colliders.push({
        type: 'box', label: '悬空平台',
        min: new T.Vector3(-15.5, 4.95, 15),
        max: new T.Vector3(-8.5, 5.45, 19)
      });
    }

    _buildDrone() {
      this.droneGroup = new T.Group();
      this.droneModel = new T.Group();
      const frameMat = new T.MeshStandardMaterial({ color: 0x1d232b, roughness: 0.45, metalness: 0.65 });
      const accentMat = new T.MeshStandardMaterial({ color: 0xff4d4d, emissive: 0x661111, roughness: 0.4 });
      const body = new T.Mesh(new T.BoxGeometry(0.11, 0.045, 0.16), frameMat);
      this.droneModel.add(body);
      const cam = new T.Mesh(new T.BoxGeometry(0.05, 0.04, 0.05), accentMat);
      cam.position.set(0, 0.04, -0.075);
      cam.rotation.x = -0.35;
      this.droneModel.add(cam);
      const armAngles = [Math.PI / 4, 3 * Math.PI / 4, 5 * Math.PI / 4, 7 * Math.PI / 4];
      for (const a of armAngles) {
        const mx = Math.cos(a) * 0.13, mz = Math.sin(a) * 0.13;
        const arm = new T.Mesh(new T.BoxGeometry(0.02, 0.012, 0.15), frameMat);
        arm.position.set(mx / 2, 0, mz / 2);
        arm.rotation.y = -a + Math.PI / 2;
        this.droneModel.add(arm);
        const bell = new T.Mesh(new T.CylinderGeometry(0.022, 0.022, 0.025, 12), accentMat);
        bell.position.set(mx, 0.015, mz);
        this.droneModel.add(bell);
        const prop = new T.Mesh(new T.BoxGeometry(0.14, 0.003, 0.018),
          new T.MeshBasicMaterial({ color: 0xaad8ff, transparent: true, opacity: 0.55 }));
        prop.position.set(mx, 0.032, mz);
        this.droneModel.add(prop);
        this.propHubs.push(prop);
      }
      this.droneGroup.add(this.droneModel);
      this.scene.add(this.droneGroup);

      // FPV 相机绑定在机身上，默认上仰 config.cameraTilt 度
      this.fpvCamera.position.set(0, 0.045, -0.06);
      this.fpvCamera.rotation.x = this.cfg.cameraTilt * Math.PI / 180;
      this.fpvCamera.fov = this.cfg.cameraFov;
      this.fpvCamera.updateProjectionMatrix();
      this.droneGroup.add(this.fpvCamera);
    }

    _buildGuides() {
      this.guideGroup = new T.Group();
      const pts = this.gates.map(g => g.center.clone());
      pts.push(this.gates[0].center.clone());
      const line = new T.Line(
        new T.BufferGeometry().setFromPoints(pts),
        new T.LineBasicMaterial({ color: 0x2ad4ff, transparent: true, opacity: 0.35 })
      );
      this.guideGroup.add(line);
      this.scene.add(this.guideGroup);
      this.guideGroup.visible = this.cfg.showGuides;
    }

    setCameraMode(mode) {
      this.cfg.cameraMode = mode === 'chase' ? 'chase' : 'fpv';
      this.droneModel.visible = this.cfg.cameraMode === 'chase';
    }

    updateCameraSettings() {
      this.fpvCamera.rotation.x = this.cfg.cameraTilt * Math.PI / 180;
      this.fpvCamera.fov = this.cfg.cameraFov;
      this.fpvCamera.updateProjectionMatrix();
      this.guideGroup.visible = this.cfg.showGuides;
    }

    setNextGate(index) {
      this.nextGateIndex = index;
      for (let i = 0; i < this.gates.length; i++) {
        const g = this.gates[i];
        const isNext = i === index;
        const isFinish = i === 0;
        const col = isNext ? 0x00ff9d : (isFinish ? 0xffcc33 : 0x19a8d8);
        g.frameMat.color.setHex(col);
        g.frameMat.emissive.setHex(isNext ? 0x008855 : (isFinish ? 0x886400 : 0x074a66));
        g.innerMat.color.setHex(col);
        g.innerMat.opacity = isNext ? 0.14 : 0.05;
      }
    }

    /* 同步无人机位姿并渲染 */
    render(physics, dt) {
      this.droneGroup.position.copy(physics.pos);
      this.droneGroup.quaternion.copy(physics.quat);
      const spin = physics.motorSpin * 40 * dt;
      for (let i = 0; i < this.propHubs.length; i++) {
        this.propHubs[i].rotation.y += (i % 2 ? -1 : 1) * spin;
        this.propHubs[i].material.opacity = 0.18 + physics.motorSpin * 0.55;
      }

      if (this.shake > 0) this.shake = Math.max(0, this.shake - dt * 2.2);
      if (this.cfg.cameraMode === 'fpv') {
        this.camera.position.copy(this.fpvCamera.getWorldPosition(new T.Vector3()));
        this.camera.quaternion.copy(this.fpvCamera.getWorldQuaternion(new T.Quaternion()));
        if (this.shake > 0) {
          this.camera.position.x += (Math.random() - 0.5) * this.shake * 0.35;
          this.camera.position.y += (Math.random() - 0.5) * this.shake * 0.35;
        }
        this.camera.fov = this.cfg.cameraFov;
      } else {
        const back = new T.Vector3(0, 0, 1).applyQuaternion(new T.Quaternion().setFromEuler(
          new T.Euler(0, new T.Euler().setFromQuaternion(physics.quat, 'YXZ').y, 0)));
        const target = physics.pos.clone().addScaledVector(back, 3.4).add(new T.Vector3(0, 1.25, 0));
        this.chaseCamera.position.lerp(target, 1 - Math.exp(-10 * dt));
        this.chaseCamera.lookAt(physics.pos.x, physics.pos.y + 0.2, physics.pos.z);
        this.chaseCamera.fov = 80;
      }
      const active = this.cfg.cameraMode === 'fpv' ? this.camera : this.chaseCamera;
      active.updateProjectionMatrix();
      this.renderer.render(this.scene, active);
    }

    /* ---- 碰撞检测：球体 vs box / cylinder，返回最深穿透的法向与强度 ---- */
    checkCollision(pos, radius) {
      let best = null;
      for (const c of this.colliders) {
        let nx = 0, ny = 0, nz = 0, pen = 0;
        if (c.type === 'box') {
          const cx = Math.max(c.min.x, Math.min(pos.x, c.max.x));
          const cy = Math.max(c.min.y, Math.min(pos.y, c.max.y));
          const cz = Math.max(c.min.z, Math.min(pos.z, c.max.z));
          let dx = pos.x - cx, dy = pos.y - cy, dz = pos.z - cz;
          let dist = Math.hypot(dx, dy, dz);
          if (dist < radius) {
            if (dist > 1e-5) { nx = dx / dist; ny = dy / dist; nz = dz / dist; pen = radius - dist; }
            else {
              // 球心在盒内，选择最近的面推出
              const faces = [
                { d: pos.x - c.min.x, n: [-1, 0, 0] }, { d: c.max.x - pos.x, n: [1, 0, 0] },
                { d: pos.y - c.min.y, n: [0, -1, 0] }, { d: c.max.y - pos.y, n: [0, 1, 0] },
                { d: pos.z - c.min.z, n: [0, 0, -1] }, { d: c.max.z - pos.z, n: [0, 0, 1] }
              ];
              faces.sort((a, b) => a.d - b.d);
              nx = faces[0].n[0]; ny = faces[0].n[1]; nz = faces[0].n[2];
              pen = radius + faces[0].d;
            }
          }
        } else if (c.type === 'cylinder') {
          if (pos.y + radius < c.yMin || pos.y - radius > c.yMax) continue;
          const dx = pos.x - c.x, dz = pos.z - c.z;
          const dist = Math.hypot(dx, dz);
          if (dist < c.radius + radius) {
            if (dist > 1e-5) { nx = dx / dist; ny = 0; nz = dz / dist; }
            else { nx = 1; ny = 0; nz = 0; }
            pen = c.radius + radius - dist;
          }
        }
        if (pen > 0 && (!best || pen > best.penetration)) {
          best = { label: c.label, normal: new T.Vector3(nx, ny, nz), penetration: pen };
        }
      }
      return best;
    }

    /* ---- 赛道门穿越判定 ---- */
    checkGateCrossing(prevPos, currPos, gate) {
      const p0 = prevPos.clone().sub(gate.center);
      const p1 = currPos.clone().sub(gate.center);
      const d0 = p0.dot(gate.normal);
      const d1 = p1.dot(gate.normal);
      if (!(d0 < 0 && d1 >= 0)) return false;
      const t = -d0 / (d1 - d0);
      const hit = p0.clone().lerp(p1, t);
      // 转换到门本地坐标
      const local = hit.clone().applyAxisAngle(new T.Vector3(0, 1, 0), -gate.yaw);
      return Math.abs(local.x) < gate.width / 2 - 0.25 &&
        Math.abs(local.y) < gate.height / 2 - 0.15;
    }
  }

  FPV.World = World;
})(window);
