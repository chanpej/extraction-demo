import * as THREE from 'three';

/** 手持武器单独渲染一层，避免穿进墙里 */
export class ViewModel {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(55, 1, 0.01, 10);
  private root = new THREE.Group();
  private guns: THREE.Group[] = [];
  private flash: THREE.Mesh;
  private flashLight = new THREE.PointLight(0xffc860, 0, 4);
  private kick = 0; private swap = 0; private bob = 0; private flashT = 0; private swayX = 0; private swayY = 0;
  private current = 0;

  constructor() {
    this.scene.add(new THREE.HemisphereLight(0xe6f5ff, 0x9a8a78, 2.4));
    const sun = new THREE.DirectionalLight(0xfff0d0, 2); sun.position.set(2, 4, 3); this.scene.add(sun, this.root);
    const mat = (c: number, m = 0.3) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.45, metalness: m });
    const white = mat(0xeef2f5), dark = mat(0x2b333d, 0.6), orange = mat(0xf58a1f), glove = mat(0x37424f, 0), sleeve = mat(0xf0f3f6, 0);
    const cyan = new THREE.MeshBasicMaterial({ color: 0x55e6ff }), red = new THREE.MeshBasicMaterial({ color: 0xff7040 });
    const part = (g: THREE.Group, m: THREE.Material, w: number, h: number, d: number, x: number, y: number, z: number, rx = 0) => {
      const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y, z); o.rotation.x = rx; g.add(o);
    };
    const arms = (g: THREE.Group, z: number) => {
      part(g, glove, 0.08, 0.1, 0.09, 0, -0.1, 0.13, 0.3); part(g, sleeve, 0.1, 0.1, 0.34, 0.03, -0.17, 0.33, 0.3);
      part(g, glove, 0.09, 0.07, 0.11, -0.03, -0.07, z); part(g, sleeve, 0.09, 0.09, 0.4, -0.12, -0.17, z + 0.2, 0.5);
    };
    const rifle = new THREE.Group();
    part(rifle, white, 0.08, 0.11, 0.42, 0, 0, 0); part(rifle, dark, 0.05, 0.05, 0.34, 0, 0.01, -0.36); part(rifle, orange, 0.085, 0.03, 0.2, 0, 0.045, -0.12);
    part(rifle, dark, 0.05, 0.15, 0.08, 0, -0.12, -0.05, 0.15); part(rifle, cyan, 0.09, 0.015, 0.26, 0, -0.02, -0.05); part(rifle, dark, 0.03, 0.05, 0.1, 0, 0.08, 0.05);
    part(rifle, white, 0.07, 0.09, 0.18, 0, -0.02, 0.28); arms(rifle, -0.26);
    const shot = new THREE.Group();
    part(shot, orange, 0.1, 0.12, 0.34, 0, 0, 0.02); part(shot, dark, 0.045, 0.05, 0.46, -0.026, 0.02, -0.36); part(shot, dark, 0.045, 0.05, 0.46, 0.026, 0.02, -0.36);
    part(shot, white, 0.1, 0.06, 0.16, 0, -0.04, -0.3); part(shot, red, 0.105, 0.02, 0.14, 0, 0.02, 0.05); part(shot, white, 0.07, 0.1, 0.2, 0, -0.03, 0.27); arms(shot, -0.3);
    this.root.scale.setScalar(0.62);
    this.guns = [rifle, shot]; this.root.add(rifle, shot);
    this.flash = new THREE.Mesh(new THREE.OctahedronGeometry(0.07), new THREE.MeshBasicMaterial({ color: 0xffe08a, transparent: true }));
    this.flash.position.set(0, 0.01, -0.6); this.flashLight.position.copy(this.flash.position); this.root.add(this.flash, this.flashLight);
  }
  fire(power: number) { this.kick = Math.min(1.6, this.kick + power); this.flashT = 0.045; this.flash.rotation.z = Math.random() * 6; }
  select(i: number) { this.current = i; this.swap = 1; }
  sway(dx: number, dy: number) { this.swayX = THREE.MathUtils.clamp(this.swayX + dx * 0.0002, -0.04, 0.04); this.swayY = THREE.MathUtils.clamp(this.swayY + dy * 0.0002, -0.04, 0.04); }
  update(dt: number, speed: number, ads: number, reload: number) {
    this.kick *= Math.exp(-14 * dt); this.swap = Math.max(0, this.swap - dt * 5); this.flashT -= dt;
    this.swayX *= Math.exp(-9 * dt); this.swayY *= Math.exp(-9 * dt); this.bob += speed * dt * 1.5;
    this.guns.forEach((g, i) => (g.visible = i === this.current));
    this.flash.visible = this.flashT > 0; this.flashLight.intensity = this.flashT > 0 ? 3 : 0;
    const b = Math.min(1, speed / 6) * (1 - ads * 0.85), dip = Math.sin(Math.min(1, reload) * Math.PI);
    this.root.position.set(
      THREE.MathUtils.lerp(0.2, 0, ads) - this.swayX + Math.cos(this.bob) * 0.008 * b,
      THREE.MathUtils.lerp(-0.15, -0.095, ads) + this.swayY + Math.abs(Math.sin(this.bob)) * 0.012 * b - this.swap * 0.25 - dip * 0.1,
      THREE.MathUtils.lerp(-0.52, -0.42, ads) + this.kick * 0.055);
    this.root.rotation.set(this.kick * 0.07 - dip * 0.5 - this.swap * 0.5, this.swayX * 1.5, dip * 0.35);
  }
  /** 枪口在世界坐标中的近似位置 */
  muzzle(cam: THREE.Camera, ads: number) { return new THREE.Vector3(THREE.MathUtils.lerp(0.22, 0, ads), -0.13, -0.9).applyMatrix4(cam.matrixWorld); }
}
