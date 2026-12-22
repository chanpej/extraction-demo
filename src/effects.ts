import * as THREE from 'three';
interface Fx { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; life: number; max: number; vel?: THREE.Vector3; grow?: number }
const UNIT = new THREE.BoxGeometry(1, 1, 1), BALL = new THREE.SphereGeometry(1, 16, 12), Z = new THREE.Vector3(0, 0, 1);

export class Effects {
  private list: Fx[] = [];
  constructor(private scene: THREE.Scene) {}
  private add(geo: THREE.BufferGeometry, color: number, life: number, opacity = 1): Fx {
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false });
    const fx: Fx = { mesh: new THREE.Mesh(geo, mat), mat, life, max: life };
    mat.userData.o = opacity; this.scene.add(fx.mesh); this.list.push(fx);
    return fx;
  }
  tracer(a: THREE.Vector3, b: THREE.Vector3, color: number) {
    const m = this.add(UNIT, color, 0.07, 0.8).mesh, d = b.clone().sub(a);
    m.position.copy(a).addScaledVector(d, 0.5); m.scale.set(0.025, 0.025, d.length()); m.quaternion.setFromUnitVectors(Z, d.normalize());
  }
  sparks(p: THREE.Vector3, color: number, n = 5, speed = 4) {
    for (let i = 0; i < n; i++) {
      const f = this.add(UNIT, color, 0.25 + Math.random() * 0.25);
      f.mesh.position.copy(p); f.mesh.scale.setScalar(0.04 + Math.random() * 0.05);
      f.vel = new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.8, Math.random() - 0.5).multiplyScalar(speed * 2);
    }
  }
  blast(p: THREE.Vector3, r: number, color: number) {
    const f = this.add(BALL, color, 0.35, 0.6); f.mesh.position.copy(p); f.grow = r; f.mesh.scale.setScalar(0.1);
    this.sparks(p, color, 18, 9);
  }
  update(dt: number) {
    this.list = this.list.filter(f => {
      f.life -= dt;
      if (f.life <= 0) { this.scene.remove(f.mesh); f.mat.dispose(); return false; }
      const k = f.life / f.max;
      f.mat.opacity = f.mat.userData.o * k;
      if (f.vel) { f.vel.y -= 14 * dt; f.mesh.position.addScaledVector(f.vel, dt); }
      if (f.grow) f.mesh.scale.setScalar(f.grow * (1 - k * k));
      return true;
    });
  }
  clear() { for (const f of this.list) { this.scene.remove(f.mesh); f.mat.dispose(); } this.list = []; }
}
