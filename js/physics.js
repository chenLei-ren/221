/* ============================================================
 * physics.js — 简化四旋翼飞行物理（Acro 手动 / Angle 自稳）
 * 坐标系：Y 向上，机头朝 -Z，+X 为机身右侧
 * ============================================================ */
(function (global) {
  'use strict';
  const FPV = global.FPV = global.FPV || {};
  const T = global.THREE;
  const RAD2DEG = 180 / Math.PI;
  const DEG2RAD = Math.PI / 180;

  const P = {
    mass: 0.72,          // kg
    gravity: 9.81,
    maxTWR: 2.2,         // 满油门推重比（悬停油门 ≈ 45%）
    radius: 0.09,        // 碰撞球半径
    dragH: 0.28,         // 水平气动阻尼
    dragH2: 0.055,       // 水平二次阻尼
    dragV: 0.42,         // 垂直阻尼
    dragV2: 0.07,
    angularResponse: 15, // 角速度响应
    groundBounce: 0.12,
    crashSpeed: 7.2      // 硬坠阈值 m/s
  };

  class DronePhysics {
    constructor(spawn) {
      this.defaultSpawn = spawn || { x: 0, y: 0.12, z: 2.6 };
      this.pos = new T.Vector3();
      this.vel = new T.Vector3();
      this.quat = new T.Quaternion();
      this.omega = new T.Vector3();
      this.armed = false;
      this.mode = 'angle';   // 训练默认自稳，按 M 切换手动 Acro
      this.crashed = false;
      this.onGround = true;
      this.motorSpin = 0;
      this.thrust = 0;
      this.attitude = { pitch: 0, roll: 0, heading: 0 };
      this.reset();
    }

    reset(spawn) {
      const s = spawn || this.defaultSpawn;
      this.pos.set(s.x, s.y, s.z);
      this.vel.set(0, 0, 0);
      this.quat.identity();
      this.omega.set(0, 0, 0);
      this.armed = false;
      this.crashed = false;
      this.onGround = true;
      this.motorSpin = 0;
      this.thrust = 0;
      this._updateAttitude();
    }

    arm() {
      if (this.crashed) return false;
      this.armed = !this.armed;
      if (!this.armed) this.motorSpin = 0;
      return this.armed;
    }

    setMode(mode) { this.mode = mode === 'angle' ? 'angle' : 'acro'; }

    _updateAttitude() {
      const e = new T.Euler().setFromQuaternion(this.quat, 'YXZ');
      this.attitude.pitch = -e.x * RAD2DEG;   // 正值 = 机头下压(前倾)
      this.attitude.roll = -e.z * RAD2DEG;    // 正值 = 向右横滚
      this.attitude.heading = ((-e.y * RAD2DEG) % 360 + 360) % 360;
    }

    /* 单步积分，返回 { groundImpact } */
    step(dt, cmd, sens) {
      dt = Math.min(dt, 1 / 60);
      let groundImpact = 0;
      const rates = sens.rates;

      // 目标角速度（ rad/s，机体坐标系）
      let tx, ty, tz;
      if (this.mode === 'angle' && this.armed && !this.crashed) {
        const maxTilt = sens.angleMaxTilt || 38;
        const desiredPitch = cmd.pitch * maxTilt * DEG2RAD; // 前倾 = 绕 -X 旋转
        const desiredRoll = cmd.roll * maxTilt * DEG2RAD;   // 右倾 = 绕 -Z 旋转
        const e = new T.Euler().setFromQuaternion(this.quat, 'YXZ');
        const errPitch = -desiredPitch - e.x;
        const errRoll = -desiredRoll - e.z;
        const gain = 7.5;
        tx = errPitch * gain;
        tz = errRoll * gain;
        ty = -cmd.yaw * rates.yaw * DEG2RAD;
        const lim = Math.max(rates.roll, rates.pitch) * DEG2RAD;
        tx = Math.max(-lim, Math.min(lim, tx));
        tz = Math.max(-lim, Math.min(lim, tz));
      } else {
        tx = -cmd.pitch * rates.pitch * DEG2RAD;
        ty = -cmd.yaw * rates.yaw * DEG2RAD;
        tz = -cmd.roll * rates.roll * DEG2RAD;
      }

      if (!this.armed || this.crashed) {
        // 未解锁：角速度快速衰减，桨停转
        const k = 1 - Math.exp(-18 * dt);
        this.omega.multiplyScalar(1 - k);
        this.motorSpin += (0 - this.motorSpin) * (1 - Math.exp(-10 * dt));
        this.thrust = 0;
      } else {
        const k = 1 - Math.exp(-P.angularResponse * dt);
        this.omega.x += (tx - this.omega.x) * k;
        this.omega.y += (ty - this.omega.y) * k;
        this.omega.z += (tz - this.omega.z) * k;
        if (this.onGround) {
          // 地面摩擦抑制横滚/俯仰，允许原地偏航
          this.omega.x *= 0.82;
          this.omega.z *= 0.82;
        }
        this.motorSpin += (cmd.throttle - this.motorSpin) * (1 - Math.exp(-14 * dt));
        this.thrust = cmd.throttle * P.maxTWR * P.mass * P.gravity;
      }

      // 姿态积分（机体系角速度）
      const wlen = this.omega.length();
      if (wlen > 1e-5) {
        const dq = new T.Quaternion().setFromAxisAngle(this.omega.clone().divideScalar(wlen), wlen * dt);
        this.quat.multiply(dq).normalize();
      }
      this._updateAttitude();

      // 平动积分
      const up = new T.Vector3(0, 1, 0).applyQuaternion(this.quat);
      const force = new T.Vector3(0, -P.mass * P.gravity, 0);
      force.addScaledVector(up, this.thrust);
      const hSpeed = Math.hypot(this.vel.x, this.vel.z);
      force.x -= this.vel.x * (P.dragH + P.dragH2 * hSpeed) * P.mass;
      force.z -= this.vel.z * (P.dragH + P.dragH2 * hSpeed) * P.mass;
      const vAbs = Math.abs(this.vel.y);
      force.y -= this.vel.y * (P.dragV + P.dragV2 * vAbs) * P.mass;

      this.vel.addScaledVector(force, P.mass ? dt / P.mass : dt);
      this.pos.addScaledVector(this.vel, dt);

      // 地面碰撞
      this.onGround = false;
      if (this.pos.y <= P.radius) {
        this.pos.y = P.radius;
        if (this.vel.y < -0.15) {
          groundImpact = -this.vel.y;
          if (groundImpact > P.crashSpeed && this.armed) this.crashed = true;
        }
        this.vel.y = Math.max(0, -this.vel.y * P.groundBounce);
        this.vel.x *= 0.88;
        this.vel.z *= 0.88;
        this.onGround = true;
        // 机身放平（触地自稳）
        if (this.armed && !this.crashed) {
          const e = new T.Euler().setFromQuaternion(this.quat, 'YXZ');
          const flat = new T.Quaternion().setFromEuler(new T.Euler(0, e.y, 0, 'YXZ'));
          this.quat.slerp(flat, 1 - Math.exp(-9 * dt));
          this._updateAttitude();
        }
      }

      return { groundImpact };
    }

    /* 碰撞响应：反弹 + 速度衰减 */
    applyCollision(normal, restitution, intensity) {
      const vn = this.vel.dot(normal);
      if (vn < 0) {
        this.vel.addScaledVector(normal, -(1 + restitution) * vn);
      }
      this.vel.multiplyScalar(0.72);
      this.omega.multiplyScalar(0.45);
      if (intensity > P.crashSpeed * 0.85) this.crashed = true;
    }

    getTelemetry() {
      const speed = this.vel.length();
      return {
        speed: speed,
        speedKmh: speed * 3.6,
        altitude: Math.max(0, this.pos.y - P.radius),
        verticalSpeed: this.vel.y,
        pitch: this.attitude.pitch,
        roll: this.attitude.roll,
        heading: this.attitude.heading,
        throttle: this.motorSpin,
        thrust: this.thrust,
        armed: this.armed,
        mode: this.mode,
        crashed: this.crashed,
        onGround: this.onGround,
        motorSpin: this.motorSpin
      };
    }
  }

  FPV.DronePhysics = DronePhysics;
  FPV.PHYSICS = P;
})(window);
