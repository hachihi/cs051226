import * as THREE from 'three';

const MAT_STEEL = new THREE.MeshStandardMaterial({ color: 0x3b424c, metalness: 0.78, roughness: 0.32 });
const MAT_DARK = new THREE.MeshStandardMaterial({ color: 0x1e2228, metalness: 0.65, roughness: 0.45 });
const MAT_WOOD = new THREE.MeshStandardMaterial({ color: 0x7c4a26, metalness: 0.08, roughness: 0.72 });
const MAT_GOLD = new THREE.MeshStandardMaterial({ color: 0xc29b48, metalness: 0.85, roughness: 0.25 });
const MAT_GLOVE = new THREE.MeshStandardMaterial({ color: 0x20252b, roughness: 0.8 });
const MAT_SLEEVE = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.85 });
const MAT_BLADE = new THREE.MeshStandardMaterial({ color: 0xd1d5db, metalness: 0.9, roughness: 0.2 });

export function buildWeaponMesh(weaponId) {
  const g = new THREE.Group();
  const box = (w, h, d, mat, x = 0, y = 0, z = 0) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    g.add(m);
    return m;
  };

  if (weaponId === 'knife') {
    box(0.025, 0.03, 0.12, MAT_DARK, 0, 0, 0);
    box(0.04, 0.015, 0.02, MAT_STEEL, 0, 0.005, -0.065);
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.028, 0.18), MAT_BLADE);
    blade.position.set(0, 0.006, -0.16);
    g.add(blade);
    return g;
  }

  if (weaponId === 'pistol' || weaponId === 'deagle') {
    const mat = weaponId === 'deagle' ? MAT_GOLD : MAT_STEEL;
    const len = weaponId === 'deagle' ? 0.26 : 0.2;
    box(0.032, 0.042, len, mat, 0, 0.02, -len * 0.35);
    box(0.028, 0.09, 0.04, MAT_DARK, 0, -0.035, 0.01).rotation.x = 0.22;
    box(0.01, 0.012, 0.012, MAT_DARK, 0, 0.045, -len * 0.72);
    return g;
  }

  if (weaponId === 'shotgun' || weaponId === 'autoshotgun') {
    const bodyMat = weaponId === 'autoshotgun' ? MAT_DARK : MAT_WOOD;
    box(0.048, 0.065, 0.32, MAT_DARK, 0, 0, -0.08);
    box(0.042, 0.055, 0.22, bodyMat, 0, -0.015, 0.16);
    box(0.024, 0.024, 0.42, MAT_STEEL, 0, 0.022, -0.34);
    box(0.026, 0.022, 0.34, MAT_STEEL, 0, -0.005, -0.3);
    box(0.036, 0.038, 0.15, bodyMat, 0, -0.01, -0.27);
    return g;
  }

  if (weaponId === 'sniper') {
    box(0.048, 0.07, 0.36, MAT_DARK, 0, 0, -0.05);
    box(0.042, 0.06, 0.24, MAT_DARK, 0, -0.015, 0.2);
    box(0.022, 0.022, 0.54, MAT_STEEL, 0, 0.02, -0.45);
    const scope = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.024, 0.26, 12), MAT_DARK);
    scope.rotation.x = Math.PI / 2;
    scope.position.set(0, 0.068, -0.09);
    g.add(scope);
    box(0.034, 0.085, 0.065, MAT_STEEL, 0, -0.065, -0.08);
    return g;
  }

  // rifle, ak, smg, lmg
  const isAk = weaponId === 'ak';
  const isSmg = weaponId === 'smg';
  const isLmg = weaponId === 'lmg';
  const recLen = isSmg ? 0.24 : isLmg ? 0.42 : 0.32;
  const barrelLen = isSmg ? 0.18 : isLmg ? 0.42 : 0.32;

  box(0.045, 0.065, recLen, MAT_DARK, 0, 0, -0.06);
  box(0.04, 0.055, isSmg ? 0.14 : 0.22, isAk ? MAT_WOOD : MAT_DARK, 0, -0.012, 0.17);
  box(0.042, 0.05, 0.2, isAk ? MAT_WOOD : MAT_STEEL, 0, 0.004, -recLen * 0.68);
  box(0.02, 0.02, barrelLen, MAT_STEEL, 0, 0.015, -recLen * 0.5 - barrelLen * 0.5);
  box(0.032, 0.11, 0.045, isLmg ? MAT_STEEL : MAT_DARK, 0, -0.075, -0.09).rotation.x = isAk ? -0.28 : -0.12;
  box(0.03, 0.085, 0.038, MAT_DARK, 0, -0.055, 0.04).rotation.x = 0.22;
  if (isLmg) box(0.095, 0.085, 0.11, MAT_STEEL, -0.04, -0.07, -0.08);
  box(0.018, 0.022, 0.05, MAT_STEEL, 0, 0.044, -0.06);
  return g;
}

export class ViewModel {
  constructor(camera) {
    this.camera = camera;
    this.root = new THREE.Group();
    this.gunHolder = new THREE.Group();
    this.flashMesh = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.055, 0),
      new THREE.MeshBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0.9 })
    );
    this.flashMesh.visible = false;
    this.flashTimer = 0;

    // Hands
    const rightArm = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 0.24), MAT_SLEEVE);
    rightArm.position.set(0.06, -0.09, 0.14);
    const rightHand = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.052, 0.08), MAT_GLOVE);
    rightHand.position.set(0.01, -0.045, 0.03);
    const leftHand = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.052, 0.09), MAT_GLOVE);
    leftHand.position.set(-0.02, -0.025, -0.14);
    this.hands = new THREE.Group();
    this.hands.add(rightArm, rightHand, leftHand);
    this.gunHolder.add(this.hands, this.flashMesh);

    this.root.add(this.gunHolder);
    this.camera.add(this.root);

    this.currentWeapon = '';
    this.weaponMesh = null;
    this.recoilZ = 0;
    this.recoilPitch = 0;
    this.bobPhase = 0;
    this.adsLerp = 0;
  }

  setWeapon(id) {
    if (this.currentWeapon === id) return;
    this.currentWeapon = id;
    if (this.weaponMesh) this.gunHolder.remove(this.weaponMesh);
    this.weaponMesh = buildWeaponMesh(id);
    this.gunHolder.add(this.weaponMesh);
    this.flashMesh.position.set(0, 0.02, id === 'sniper' ? -0.74 : -0.52);
  }

  kick(amount = 1) {
    this.recoilZ = Math.min(0.11, this.recoilZ + 0.045 * amount);
    this.recoilPitch = Math.min(0.28, this.recoilPitch + 0.09 * amount);
    if (this.currentWeapon !== 'knife') {
      this.flashTimer = 0.045;
      this.flashMesh.visible = true;
      this.flashMesh.rotation.z = Math.random() * Math.PI;
    }
  }

  update(dt, speed, reloading, scoped, isSniper) {
    if (isSniper && scoped) {
      this.root.visible = false;
      return;
    }
    this.root.visible = true;

    this.adsLerp += ((scoped ? 1 : 0) - this.adsLerp) * Math.min(1, dt * 14);
    this.recoilZ *= Math.max(0, 1 - dt * 15);
    this.recoilPitch *= Math.max(0, 1 - dt * 14);

    if (this.flashTimer > 0) {
      this.flashTimer -= dt;
      if (this.flashTimer <= 0) this.flashMesh.visible = false;
    }

    if (speed > 0.4) {
      this.bobPhase += dt * (4 + speed * 1.4);
    }
    const bobAmp = Math.min(1, speed / 5) * (1 - this.adsLerp * 0.75);
    const bobX = Math.cos(this.bobPhase) * 0.011 * bobAmp;
    const bobY = Math.abs(Math.sin(this.bobPhase)) * 0.014 * bobAmp;

    const hipX = 0.22;
    const hipY = -0.21;
    const hipZ = -0.36;
    const adsX = 0.0;
    const adsY = -0.155;
    const adsZ = -0.29;

    const px = hipX + (adsX - hipX) * this.adsLerp + bobX;
    const py = hipY + (adsY - hipY) * this.adsLerp - bobY - (reloading ? 0.14 : 0);
    const pz = hipZ + (adsZ - hipZ) * this.adsLerp + this.recoilZ;

    this.gunHolder.position.set(px, py, pz);
    this.gunHolder.rotation.set(this.recoilPitch - (reloading ? 0.35 : 0), 0, 0);
  }
}
