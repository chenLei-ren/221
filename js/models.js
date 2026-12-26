/* ============================================================
 * models.js — 自定义 GLB/GLTF 模型导入（替换无人机外观 / 场景摆件）
 * 依赖：vendor/GLTFLoader.js、vendor/DRACOLoader.js、vendor/draco/*
 * ============================================================ */
(function (global) {
  'use strict';
  const FPV = global.FPV = global.FPV || {};
  const T = global.THREE;

  class ModelManager {
    constructor(world, ctx) {
      this.world = world;
      this.ui = ctx.ui;
      this.alert = ctx.alert;
      this.notify = ctx.notify;
      this.state = {
        drone: null, droneName: '', droneScale: 1, droneYaw: 0,
        prop: null, propName: '', propScale: 1, propX: -7, propZ: -8, propCollide: true
      };
      this.loader = null;
      this._init();
    }

    _init() {
      if (!T || !T.GLTFLoader) {
        this.alert('model-lib', 'error', 'GLTFLoader 未加载：请确认 vendor/GLTFLoader.js 已上传到 GitHub Pages');
        return;
      }
      this.loader = new T.GLTFLoader();
      if (T.DRACOLoader) {
        const draco = new T.DRACOLoader();
        draco.setDecoderPath('vendor/draco/');
        this.loader.setDRACOLoader(draco);
      }
      window.addEventListener('dragover', (e) => {
        if (e.dataTransfer && Array.from(e.dataTransfer.files).some(f => /\.(glb|gltf)$/i.test(f.name))) {
          e.preventDefault();
        }
      });
      window.addEventListener('drop', (e) => {
        const files = e.dataTransfer && e.dataTransfer.files;
        if (!files || !files.length) return;
        const f = Array.from(files).find(x => /\.(glb|gltf)$/i.test(x.name));
        if (!f) return;
        e.preventDefault();
        const target = /(avata|mini|mavic|drone|quad|fpv|飞机|穿越机)/i.test(f.name) ? 'drone' : 'prop';
        this.importFile(f, target);
      });
    }

    /* 从 File 对象导入；target = 'drone' | 'prop' */
    importFile(file, target) {
      if (!this.loader) {
        this.alert('model-lib', 'error', 'GLTFLoader 未加载，无法导入模型');
        return;
      }
      if (file.size > 120 * 1024 * 1024) {
        this.alert('model-size', 'error', '模型文件超过 120 MB，浏览器可能无法加载，请先压缩模型或降低贴图分辨率');
        return;
      }
      this._clearAlert('model-err');
      this.notify(`正在解析模型 ${file.name} …`, 'info');
      file.arrayBuffer().then(buf => {
        this.loader.parse(buf, '', (gltf) => {
          this._apply(gltf.scene, file.name, target);
        }, (err) => {
          const msg = (err && err.message) ? err.message : String(err || '未知错误');
          this.alert('model-err', 'error',
            `模型解析失败：${msg}。请确认是有效的 .glb/.gltf；若为 .gltf 且引用外部贴图，请改用单文件 .glb`);
        });
      }).catch(err => {
        this.alert('model-err', 'error', '读取模型文件失败：' + (err && err.message ? err.message : err));
      });
    }

    _clearAlert(key) { this.alert(key, 'clear', ''); }

    _apply(scene, name, target) {
      let tris = 0;
      scene.traverse(o => {
        if (o.isMesh && o.geometry) {
          if (o.geometry.index) tris += o.geometry.index.count / 3;
          else if (o.geometry.attributes && o.geometry.attributes.position) tris += o.geometry.attributes.position.count / 3;
          if (o.material) {
            const mats = Array.isArray(o.material) ? o.material : [o.material];
            mats.forEach(m => { if (m.map) m.map.anisotropy = this.world.renderer.capabilities.getMaxAnisotropy(); });
          }
        }
      });
      if (target === 'drone') {
        this.world.setCustomDrone(scene, this.state.droneScale, this.state.droneYaw);
        this.state.drone = scene;
        this.state.droneName = name;
      } else {
        this.world.removeCustomProp(this.state.prop);
        const prop = this.world.addCustomProp(scene, this.state.propX, this.state.propZ,
          this.state.propScale, this.state.propCollide);
        this.state.prop = prop;
        this.state.propName = name;
      }
      this.alert('model-ok', 'ok', `已导入「${name}」（约 ${Math.round(tris / 1000)}k 三角面）作为${target === 'drone' ? '无人机外观' : '场景摆件'}`);
      this.notify(`模型已导入：${name}`, 'success');
      if (this.ui) this.ui.renderSettings();
    }

    remove(target) {
      if (target === 'drone') {
        this.world.clearCustomDrone();
        this.state.drone = null;
        this.state.droneName = '';
      } else {
        this.world.removeCustomProp(this.state.prop);
        this.state.prop = null;
        this.state.propName = '';
      }
      if (this.ui) this.ui.renderSettings();
    }

    setDroneTransform(scale, yaw) {
      this.state.droneScale = scale;
      this.state.droneYaw = yaw;
      if (this.state.drone) this.world.setCustomDrone(this.state.drone, scale, yaw);
    }

    setPropTransform(scale, x, z, collide) {
      Object.assign(this.state, { propScale: scale, propX: x, propZ: z, propCollide: collide });
      if (this.state.prop) this.world.updateCustomProp(this.state.prop, x, z, scale, collide);
    }
  }

  FPV.ModelManager = ModelManager;
})(window);
