/* ============================================================
 * world.js — Three.js 场景管理、赛道门、障碍物、碰撞几何与相机
 * 场景内容由 js/scenes.js 定义，可通过 loadScene(key) 热切换
 * ============================================================ */
(function (global) {
  'use strict';
  const FPV = global.FPV = global.FPV || {};
  const T = global.THREE;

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
      this.camera = new T.PerspectiveCamera(config.cameraFov, window.innerWidth / window.innerHeight, 0.05, 350);
      this.fpvCamera = new T.PerspectiveCamera(config.cameraFov, window.innerWidth / window.innerHeight, 0.05, 350);
      this.chaseCamera = new T.PerspectiveCamera(80, window.innerWidth / window.innerHeight, 0.05, 350);

      this.envGroup = new T.Group();
      this.scene.add(this.envGroup);
      this.guideGroup = new T.Group();
      this.scene.add(this.guideGroup);

      this.colliders = [];
      this.gates = [];
      this.propHubs = [];
      this.customDrone = null;
      this.customProps = [];
      this.shake = 0;
      this.nextGateIndex = 0;
      this.sceneKey = 'training';
      this.sceneDef = null;
      this.mixer = null;
      this.modelLoader = null;
      if (T.GLTFLoader) {
        this.modelLoader = new T.GLTFLoader();
        if (T.DRACOLoader) {
          const draco = new T.DRACOLoader();
          draco.setDecoderPath('vendor/draco/');
          this.modelLoader.setDRACOLoader(draco);
        }
      }

      this._buildLights();
      this._buildDrone();
      this.loadScene(config.sceneKey || 'training');
      this.setCameraMode(config.cameraMode);
      window.addEventListener('resize', () => this.resize());
    }

    resize() {
      const w = window.innerWidth, h = window.innerHeight;
      this.renderer.setSize(w, h, false);
      [this.camera, this.fpvCamera, this.chaseCamera].forEach(c => {
        c.aspect = w / h;
        c.updateProjectionMatrix();
      });
    }

    _buildLights() {
      this.lights = {
        hemi: new T.HemisphereLight(0x9fd2ff, 0x28323c, 0.95),
        dir: new T.DirectionalLight(0xfff1d6, 1.15),
        fill: new T.DirectionalLight(0x4aa8ff, 0.35)
      };
      this.lights.dir.position.set(28, 46, 18);
      this.lights.fill.position.set(-30, 18, -26);
      this.scene.add(this.lights.hemi, this.lights.dir, this.lights.fill);
    }

    setAtmosphere(a) {
      if (!a) return;
      this.scene.background = new T.Color(a.bg);
      this.scene.fog = new T.FogExp2(a.bg, a.fog);
      if (a.hemi) {
        this.lights.hemi.color.setHex(a.hemi[0]);
        this.lights.hemi.groundColor.setHex(a.hemi[1]);
        this.lights.hemi.intensity = a.hemi[2];
      }
      if (a.dir) {
        this.lights.dir.color.setHex(a.dir[0]);
        this.lights.dir.intensity = a.dir[1];
        this.lights.dir.position.set(a.dir[2], a.dir[3], a.dir[4]);
      }
      if (a.fill) {
        this.lights.fill.color.setHex(a.fill[0]);
        this.lights.fill.intensity = a.fill[1];
        this.lights.fill.position.set(a.fill[2], a.fill[3], a.fill[4]);
      }
    }

    /* ---- 场景加载 / 热切换 ---- */
    loadScene(key) {
      const defs = FPV.SCENES || {};
      const def = defs[key] || defs.training;
      if (!def) return false;
      // 清理旧场景几何与材质
      this._disposeGroup(this.envGroup);
      this._disposeGroup(this.guideGroup);
      this.envGroup.clear();
      this.guideGroup.clear();
      // 清理导入的场景摆件
      this.customProps.forEach(p => {
        if (p.collider) {
          const idx = this.colliders.indexOf(p.collider);
          if (idx >= 0) this.colliders.splice(idx, 1);
        }
      });
      this.customProps = [];
      this.colliders = [];
      this.gates = [];
      this.mixer = null;
      this.sceneKey = def.key;
      this.sceneDef = def;
      this.cfg.sceneKey = def.key;
      this.setAtmosphere(def.atmosphere);

      def.gates.forEach((d, i) => this.addGate(d, i));
      def.build(this);
      this._buildGuides();
      this.setNextGate(1);
      return true;
    }

    _disposeGroup(group) {
      group.traverse(o => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) {
          const mats = Array.isArray(o.material) ? o.material : [o.material];
          mats.forEach(m => { if (m.map) m.map.dispose(); m.dispose(); });
        }
      });
    }

    add(obj) { this.envGroup.add(obj); return obj; }
    addCollider(c) { this.colliders.push(c); return c; }

    /* 异步加载内置 GLB 场景（支持 Draco 与动画），切换场景后自动作废 */
    loadGLBScene(url, targetSize, onLoad, onError) {
      if (!this.modelLoader) {
        if (onError) onError(new Error('GLTFLoader 未加载'));
        return;
      }
      const key = this.sceneKey;
      this.modelLoader.load(url, (gltf) => {
        if (this.sceneKey !== key) return;
        const root = gltf.scene;
        const box = new T.Box3().setFromObject(root);
        const size = box.getSize(new T.Vector3());
        const maxDim = Math.max(size.x, size.y, size.z) || 1;
        const s = (targetSize || 50) / maxDim;
        root.scale.setScalar(s);
        const b2 = new T.Box3().setFromObject(root);
        const c2 = b2.getCenter(new T.Vector3());
        root.position.x -= c2.x;
        root.position.z -= c2.z;
        root.position.y -= b2.min.y;
        root.updateMatrixWorld(true);
        this.envGroup.add(root);
        if (gltf.animations && gltf.animations.length) {
          this.mixer = new T.AnimationMixer(root);
          this.mixer.clipAction(gltf.animations[0]).play();
        }
        if (onLoad) onLoad(gltf, root);
      }, undefined, (err) => { if (onError) onError(err); });
    }

    /* 为加载后的模型添加碰撞体，自动避让赛道门通道 */
    addModelColliders(root, label) {
      root.updateMatrixWorld(true);
      root.traverse(o => {
        if (!o.isMesh || !o.geometry) return;
        const box = new T.Box3().setFromObject(o);
        const size = box.getSize(new T.Vector3());
        if (Math.max(size.x, size.y, size.z) < 1.2) return;
        if (this.gates.some(g => this._boxIntersectsGate(box, g))) return;
        this.colliders.push({ type: 'box', label: label || '场景建筑', min: box.min.clone(), max: box.max.clone() });
      });
    }

    _boxIntersectsGate(box, gate) {
      const pad = 1.2;
      const min = new T.Vector3(gate.center.x - gate.width / 2 - pad, gate.center.y - gate.height / 2 - pad, gate.center.z - gate.width / 2 - pad);
      const max = new T.Vector3(gate.center.x + gate.width / 2 + pad, gate.center.y + gate.height / 2 + pad, gate.center.z + gate.width / 2 + pad);
      return box.min.x < max.x && box.max.x > min.x && box.min.y < max.y && box.max.y > min.y && box.min.z < max.z && box.max.z > min.z;
    }

    addGate(d, i) {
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

      const labelMat = new T.MeshBasicMaterial({
        map: FPV.makeLabelTexture(i === 0 ? 'FINISH' : 'G' + i, '#00e5ff'),
        transparent: true, side: T.DoubleSide
      });
      const label = new T.Mesh(new T.PlaneGeometry(1.6, 0.8), labelMat);
      label.position.set(0, topY + 0.55, 0);
      group.add(label);

      const footMat = new T.MeshStandardMaterial({ color: 0x334455, roughness: 0.8 });
      for (const sx of [-1, 1]) {
        const legH = Math.max(0.1, bottomY);
        const leg = new T.Mesh(new T.BoxGeometry(0.14, legH, 0.14), footMat);
        leg.position.set(sx * d.w / 2, legH / 2, 0);
        const foot = new T.Mesh(new T.BoxGeometry(0.7, 0.16, 0.7), footMat);
        foot.position.set(sx * d.w / 2, 0.08, 0);
        group.add(leg, foot);
      }
      this.envGroup.add(group);

      const normal = new T.Vector3(0, 0, -1).applyAxisAngle(new T.Vector3(0, 1, 0), d.yaw).normalize();
      const gate = {
        id: i, name: d.name,
        center: new T.Vector3(d.x, d.y, d.z),
        normal, width: d.w, height: d.h, yaw: d.yaw,
        group, frameMat, innerMat: inner.material, labelMat,
        colliders: this._gateColliders(d, i)
      };
      this.gates.push(gate);
      this.colliders.push(...gate.colliders);
      return gate;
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

    _buildDrone() {
      this.droneGroup = new T.Group();
      this.droneModel = new T.Group();
      const frameMat = new T.MeshStandardMaterial({ color: 0x1d232b, roughness: 0.45, metalness: 0.65 });
      const accentMat = new T.MeshStandardMaterial({ color: 0xff4d4d, emissive: 0x661111, roughness: 0.4 });
      this.droneModel.add(new T.Mesh(new T.BoxGeometry(0.11, 0.045, 0.16), frameMat));
      const cam = new T.Mesh(new T.BoxGeometry(0.05, 0.04, 0.05), accentMat);
      cam.position.set(0, 0.04, -0.075); cam.rotation.x = -0.35;
      this.droneModel.add(cam);
      [Math.PI / 4, 3 * Math.PI / 4, 5 * Math.PI / 4, 7 * Math.PI / 4].forEach(a => {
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
      });
      this.droneGroup.add(this.droneModel);
      this.scene.add(this.droneGroup);

      this.fpvCamera.position.set(0, 0.045, -0.06);
      this.fpvCamera.rotation.x = this.cfg.cameraTilt * Math.PI / 180;
      this.fpvCamera.fov = this.cfg.cameraFov;
      this.fpvCamera.updateProjectionMatrix();
      this.droneGroup.add(this.fpvCamera);
    }

    _buildGuides() {
      const pts = this.gates.map(g => g.center.clone());
      pts.push(this.gates[0].center.clone());
      this.guideGroup.add(new T.Line(
        new T.BufferGeometry().setFromPoints(pts),
        new T.LineBasicMaterial({ color: 0x2ad4ff, transparent: true, opacity: 0.35 })
      ));
      this.guideGroup.visible = this.cfg.showGuides;
    }

    setCameraMode(mode) {
      this.cfg.cameraMode = mode === 'chase' ? 'chase' : 'fpv';
      const isChase = this.cfg.cameraMode === 'chase';
      this.droneModel.visible = isChase && !this.customDrone;
      if (this.customDrone) this.customDrone.visible = isChase;
    }

    updateCameraSettings() {
      this.fpvCamera.rotation.x = this.cfg.cameraTilt * Math.PI / 180;
      this.fpvCamera.fov = this.cfg.cameraFov;
      this.fpvCamera.updateProjectionMatrix();
      this.guideGroup.visible = this.cfg.showGuides;
    }

    /* ---- 自定义 GLB/GLTF 模型 ---- */
    _normalizeModel(scene, targetSize) {
      const box = new T.Box3().setFromObject(scene);
      const size = box.getSize(new T.Vector3());
      const maxDim = Math.max(size.x, size.y, size.z) || 1;
      scene.scale.setScalar(targetSize / maxDim);
      const b2 = new T.Box3().setFromObject(scene);
      const c2 = b2.getCenter(new T.Vector3());
      scene.position.x -= c2.x;
      scene.position.z -= c2.z;
      scene.position.y -= b2.min.y;
    }

    setCustomDrone(scene, scale, yaw) {
      this.clearCustomDrone();
      this._normalizeModel(scene, 0.38);
      const holder = new T.Group();
      holder.add(scene);
      holder.position.set(0, -0.11, 0);
      holder.rotation.y = (yaw || 0) * Math.PI / 180;
      holder.scale.setScalar(scale || 1);
      holder.visible = this.cfg.cameraMode === 'chase';
      this.droneGroup.add(holder);
      this.customDrone = holder;
      this.droneModel.visible = false;
    }

    clearCustomDrone() {
      if (this.customDrone) {
        this.droneGroup.remove(this.customDrone);
        this.customDrone = null;
      }
      this.droneModel.visible = this.cfg.cameraMode === 'chase';
    }

    _updatePropCollider(prop) {
      if (prop.collider) {
        const idx = this.colliders.indexOf(prop.collider);
        if (idx >= 0) this.colliders.splice(idx, 1);
        prop.collider = null;
      }
      if (!prop.collide) return;
      prop.holder.updateMatrixWorld(true);
      const box = new T.Box3().setFromObject(prop.holder);
      prop.collider = {
        type: 'box', label: '自定义模型',
        min: box.min.clone(), max: box.max.clone()
      };
      this.colliders.push(prop.collider);
    }

    addCustomProp(scene, x, z, scale, collide) {
      this._normalizeModel(scene, 6);
      const holder = new T.Group();
      holder.add(scene);
      holder.position.set(x, 0, z);
      holder.scale.setScalar(scale || 1);
      this.scene.add(holder);
      const prop = { holder, collide: collide !== false, collider: null };
      this.customProps.push(prop);
      this._updatePropCollider(prop);
      return prop;
    }

    updateCustomProp(prop, x, z, scale, collide) {
      if (!prop) return;
      prop.holder.position.set(x, 0, z);
      prop.holder.scale.setScalar(scale || 1);
      prop.collide = collide !== false;
      this._updatePropCollider(prop);
    }

    removeCustomProp(prop) {
      if (!prop) return;
      if (prop.collider) {
        const idx = this.colliders.indexOf(prop.collider);
        if (idx >= 0) this.colliders.splice(idx, 1);
      }
      this.scene.remove(prop.holder);
      const i = this.customProps.indexOf(prop);
      if (i >= 0) this.customProps.splice(i, 1);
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

    render(physics, dt) {
      this.droneGroup.position.copy(physics.pos);
      this.droneGroup.quaternion.copy(physics.quat);
      const spin = physics.motorSpin * 40 * dt;
      for (let i = 0; i < this.propHubs.length; i++) {
        this.propHubs[i].rotation.y += (i % 2 ? -1 : 1) * spin;
        this.propHubs[i].material.opacity = 0.18 + physics.motorSpin * 0.55;
      }
      if (this.mixer) this.mixer.update(dt);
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

    checkCollision(pos, radius) {
      let best = null;
      for (const c of this.colliders) {
        let nx = 0, ny = 0, nz = 0, pen = 0;
        if (c.type === 'box') {
          const cx = Math.max(c.min.x, Math.min(pos.x, c.max.x));
          const cy = Math.max(c.min.y, Math.min(pos.y, c.max.y));
          const cz = Math.max(c.min.z, Math.min(pos.z, c.max.z));
          const dx = pos.x - cx, dy = pos.y - cy, dz = pos.z - cz;
          const dist = Math.hypot(dx, dy, dz);
          if (dist < radius) {
            if (dist > 1e-5) { nx = dx / dist; ny = dy / dist; nz = dz / dist; pen = radius - dist; }
            else {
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

    checkGateCrossing(prevPos, currPos, gate) {
      const p0 = prevPos.clone().sub(gate.center);
      const p1 = currPos.clone().sub(gate.center);
      const d0 = p0.dot(gate.normal);
      const d1 = p1.dot(gate.normal);
      if (!(d0 < 0 && d1 >= 0)) return false;
      const t = -d0 / (d1 - d0);
      const hit = p0.clone().lerp(p1, t);
      const local = hit.clone().applyAxisAngle(new T.Vector3(0, 1, 0), -gate.yaw);
      return Math.abs(local.x) < gate.width / 2 - 0.25 &&
        Math.abs(local.y) < gate.height / 2 - 0.15;
    }
  }

  FPV.World = World;
})(window);
