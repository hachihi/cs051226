import * as THREE from 'three';
import { buildWeaponMesh } from './weapons';

const PLAYER_RADIUS = 0.4;
const PLAYER_HEIGHT = 1.8;
const CROUCH_PLAYER_HEIGHT = 1.25;

const SLOT_WEAPON_MAP = {
  1: 'rifle', 2: 'pistol', 3: 'shotgun', 4: 'ak', 5: 'smg',
  6: 'sniper', 7: 'lmg', 8: 'deagle', 9: 'autoshotgun', 10: 'knife',
};

function makeProcMaterial(colorHex, kind = 'wall', transparent = false, opacity = 1) {
  const opts = {
    color: new THREE.Color(colorHex || '#888888'),
    roughness: 0.78,
    metalness: 0.08,
  };
  if (kind === 'metal' || kind === 'container' || kind === 'barrel' || kind === 'shed') {
    opts.roughness = 0.42;
    opts.metalness = 0.55;
  } else if (kind === 'solar') {
    opts.roughness = 0.2;
    opts.metalness = 0.7;
  } else if (kind === 'wood' || kind === 'crate' || kind === 'cardboard') {
    opts.roughness = 0.86;
    opts.metalness = 0.04;
  } else if (kind === 'glass' || kind === 'frosted') {
    opts.transparent = true;
    opts.opacity = kind === 'frosted' ? 0.52 : 0.34;
    opts.roughness = 0.12;
    opts.metalness = 0.15;
    opts.depthWrite = false;
  }
  if (transparent) {
    opts.transparent = true;
    opts.opacity = opacity;
  }
  return new THREE.MeshStandardMaterial(opts);
}

function makeSignTexture(sign) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 160;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = sign.bg || '#12385f';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.strokeStyle = 'rgba(255,255,255,0.28)';
  ctx.lineWidth = 6;
  ctx.strokeRect(4, 4, canvas.width - 8, canvas.height - 8);
  ctx.fillStyle = sign.fg || '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const lines = Array.isArray(sign.lines) ? sign.lines : [String(sign.lines || '')];
  const fontSize = lines.length > 1 ? 34 : 44;
  ctx.font = `bold ${fontSize}px sans-serif`;
  lines.forEach((line, i) => {
    const y = canvas.height / 2 + (i - (lines.length - 1) / 2) * (fontSize + 8);
    ctx.fillText(line, canvas.width / 2, y, canvas.width - 30);
  });
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createRemoteCharacter(team) {
  const root = new THREE.Group();
  const teamColor = team === 'A' ? 0xd97706 : 0x0284c7;
  const bodyColor = team === 'A' ? 0x453224 : 0x1e293b;
  const skinMat = new THREE.MeshStandardMaterial({ color: 0xdcb89a, roughness: 0.75 });
  const suitMat = new THREE.MeshStandardMaterial({ color: bodyColor, roughness: 0.82 });
  const gearMat = new THREE.MeshStandardMaterial({ color: teamColor, roughness: 0.65 });

  const bodyPivot = new THREE.Group();
  root.add(bodyPivot);

  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.62, 0.26), suitMat);
  torso.position.y = 1.12;
  torso.castShadow = true;
  bodyPivot.add(torso);

  const vest = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.42, 0.3), gearMat);
  vest.position.y = 1.16;
  bodyPivot.add(vest);

  const head = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.28, 0.26), skinMat);
  head.position.y = 1.62;
  head.castShadow = true;
  bodyPivot.add(head);

  const helmet = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.16, 0.3), gearMat);
  helmet.position.y = 1.72;
  bodyPivot.add(helmet);

  const legL = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.78, 0.2), suitMat);
  legL.position.set(-0.12, 0.39, 0);
  const legR = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.78, 0.2), suitMat);
  legR.position.set(0.12, 0.39, 0);
  bodyPivot.add(legL, legR);

  const armR = new THREE.Group();
  armR.position.set(0.28, 1.32, 0);
  const armRMesh = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 0.42), suitMat);
  armRMesh.position.set(0, -0.02, -0.18);
  armR.add(armRMesh);
  bodyPivot.add(armR);

  const armL = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 0.42), suitMat);
  armL.position.set(-0.26, 1.28, -0.16);
  bodyPivot.add(armL);

  const weaponPivot = new THREE.Group();
  weaponPivot.position.set(0.2, 1.26, -0.32);
  bodyPivot.add(weaponPivot);

  return {
    root, bodyPivot, head, legL, legR, armR, weaponPivot,
    slot: 0, weaponMesh: null, walkPhase: 0, flinch: 0,
    setWeaponSlot(slot) {
      if (this.slot === slot) return;
      this.slot = slot;
      if (this.weaponMesh) this.weaponPivot.remove(this.weaponMesh);
      const id = SLOT_WEAPON_MAP[slot] || 'rifle';
      this.weaponMesh = buildWeaponMesh(id);
      this.weaponPivot.add(this.weaponMesh);
    },
  };
}

export class World3D {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.08, 450);
    this.camera.rotation.order = 'YXZ';
    this.scene.add(this.camera);

    this.flashlight = new THREE.SpotLight(0xfff4d6, 0, 26, Math.PI / 5.5, 0.45, 1.5);
    this.flashlight.position.set(0, 0, 0);
    this.flashlightTarget = new THREE.Object3D();
    this.flashlightTarget.position.set(0, 0, -1);
    this.camera.add(this.flashlight);
    this.camera.add(this.flashlightTarget);
    this.flashlight.target = this.flashlightTarget;

    this.mapGroup = new THREE.Group();
    this.fxGroup = new THREE.Group();
    this.entityGroup = new THREE.Group();
    this.scene.add(this.mapGroup, this.fxGroup, this.entityGroup);

    this.mapData = null;
    this.colliders = [];
    this.doors = new Map();
    this.roomLights = new Map();
    this.remotePlayers = new Map();
    this.tracers = [];
    this.grenadeMeshes = new Map();
    this.smokeClouds = [];
    this.particles = [];
    this.c4Mesh = null;
    this.nadePreviewLine = null;
    this.nadePreviewRing = null;
    this.matCache = new Map();

    window.addEventListener('resize', () => this.onResize());
  }

  onResize() {
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(window.innerWidth, window.innerHeight);
  }

  setFlashlight(on) {
    this.flashlight.intensity = on ? 42 : 0;
  }

  getCachedMat(color, m) {
    const key = `${color}|${m || 'wall'}`;
    if (!this.matCache.has(key)) {
      this.matCache.set(key, makeProcMaterial(color, m));
    }
    return this.matCache.get(key);
  }

  clearMap() {
    this.mapGroup.clear();
    this.fxGroup.clear();
    this.entityGroup.clear();
    this.colliders = [];
    this.doors.clear();
    this.roomLights.clear();
    this.remotePlayers.clear();
    this.grenadeMeshes.clear();
    this.tracers = [];
    this.smokeClouds = [];
    this.particles = [];
    this.c4Mesh = null;
  }

  loadMap(data) {
    this.clearMap();
    this.mapData = data;
    const theme = data.theme || {};
    const skyCol = (theme.sky && theme.sky.mid) || data.sky || '#88b4dc';
    this.scene.background = new THREE.Color(skyCol);
    this.scene.fog = new THREE.Fog(theme.fog || skyCol, theme.fogNear || 85, theme.fogFar || 280);

    // Lighting
    const hemiColors = Array.isArray(theme.hemi) ? theme.hemi : ['#bfd4ea', '#4a5058'];
    const hemi = new THREE.HemisphereLight(hemiColors[0], hemiColors[1], theme.ambient ? theme.ambient * 1.2 : 0.95);
    this.mapGroup.add(hemi);

    const sun = new THREE.DirectionalLight(theme.sunColor || '#fff2db', theme.sunI || 2.6);
    const sdir = Array.isArray(theme.sunDir) ? theme.sunDir : [0.46, 0.76, 0.45];
    sun.position.set(sdir[0] * 90, Math.max(30, sdir[1] * 90), sdir[2] * 90);
    sun.castShadow = true;
    const half = (data.size || 80) * 0.65;
    sun.shadow.camera.left = -half;
    sun.shadow.camera.right = half;
    sun.shadow.camera.top = half;
    sun.shadow.camera.bottom = -half;
    sun.shadow.camera.near = 2;
    sun.shadow.camera.far = 220;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.bias = -0.0005;
    this.mapGroup.add(sun);

    // Ground floor
    const floorSize = (data.size || 80) + 12;
    const floorMat = makeProcMaterial(data.floorColor || '#4b525a', 'concrete');
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(floorSize, floorSize), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.mapGroup.add(floor);

    // Solid boxes + colliders
    for (const b of data.boxes || []) {
      const col = {
        minX: b.p[0] - b.s[0] / 2, maxX: b.p[0] + b.s[0] / 2,
        minY: b.p[1] - b.s[1] / 2, maxY: b.p[1] + b.s[1] / 2,
        minZ: b.p[2] - b.s[2] / 2, maxZ: b.p[2] + b.s[2] / 2,
      };
      this.colliders.push(col);
      if (b.hidden) continue;
      const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(b.s[0], b.s[1], b.s[2]),
        this.getCachedMat(b.c || '#7b8087', b.m)
      );
      mesh.position.set(b.p[0], b.p[1], b.p[2]);
      mesh.castShadow = b.m !== 'glass' && b.m !== 'frosted';
      mesh.receiveShadow = true;
      this.mapGroup.add(mesh);
    }

    // Decor
    for (const d of data.decor || []) {
      let mesh = null;
      const mat = this.getCachedMat(d.c || '#7c828a', d.m);
      if (d.k === 'box') {
        mesh = new THREE.Mesh(new THREE.BoxGeometry(d.s[0], d.s[1], d.s[2]), mat);
      } else if (d.k === 'plane') {
        mesh = new THREE.Mesh(new THREE.PlaneGeometry(d.s[0], d.s[1]), mat);
        mesh.rotation.x = -Math.PI / 2;
      } else if (d.k === 'cyl') {
        mesh = new THREE.Mesh(new THREE.CylinderGeometry(d.s[0], d.s[1], d.s[2], d.s[3] || 10), mat);
      } else if (d.k === 'sphere') {
        mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 8), mat);
        mesh.scale.set(d.s[0], d.s[1], d.s[2]);
      } else if (d.k === 'street_car' || d.k === 'hachihi_van') {
        mesh = this.buildVehicleMesh(d);
      } else if (d.k === 'hch_furniture') {
        mesh = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.85, 1.0), this.getCachedMat('#d8dee6', 'wood'));
        mesh.position.y = 0.42;
      }
      if (!mesh) continue;
      if (d.k !== 'hch_furniture') mesh.position.set(d.p[0], d.p[1], d.p[2]);
      else mesh.position.set(d.p[0], d.p[1] + 0.42, d.p[2]);
      if (Array.isArray(d.r) && d.k !== 'plane') {
        mesh.rotation.set(d.r[0] || 0, d.r[1] || 0, d.r[2] || 0);
      }
      mesh.receiveShadow = true;
      this.mapGroup.add(mesh);
    }

    // Signs
    for (const s of data.signs || []) {
      const tex = makeSignTexture(s);
      const mat = new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide });
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(s.size[0], s.size[1]), mat);
      mesh.position.set(s.p[0], s.p[1], s.p[2]);
      mesh.rotation.y = s.r || 0;
      this.mapGroup.add(mesh);
    }

    // Bomb site markers
    for (const site of data.bombSites || []) {
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(Math.max(0.5, (site.radius || 3.8) - 0.16), site.radius || 3.8, 32),
        new THREE.MeshBasicMaterial({ color: 0xf59e0b, side: THREE.DoubleSide, transparent: true, opacity: 0.72 })
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(site.x, (site.y || 0) + 0.04, site.z);
      this.mapGroup.add(ring);
    }

    // Ladders
    for (const lad of data.ladders || []) {
      const v = lad.visual;
      if (!v) continue;
      const g = new THREE.Group();
      const mat = this.getCachedMat(v.color || '#64748b', 'metal');
      const h = (v.maxY - v.minY) + (v.topRailExtra || 0);
      const w = v.width || 0.72;
      const railL = new THREE.Mesh(new THREE.BoxGeometry(0.06, h, 0.06), mat);
      railL.position.set(-w / 2, v.minY + h / 2, 0);
      const railR = new THREE.Mesh(new THREE.BoxGeometry(0.06, h, 0.06), mat);
      railR.position.set(w / 2, v.minY + h / 2, 0);
      g.add(railL, railR);
      for (let ry = v.minY + 0.35; ry < v.maxY; ry += 0.35) {
        const rung = new THREE.Mesh(new THREE.BoxGeometry(w, 0.04, 0.04), mat);
        rung.position.set(0, ry, 0);
        g.add(rung);
      }
      g.position.set(v.x, 0, v.z);
      g.rotation.y = lad.faceYaw || 0;
      this.mapGroup.add(g);
    }

    // Lift visual
    if (data.lift) {
      const l = data.lift;
      const liftMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.35, side: THREE.DoubleSide });
      for (const ly of l.levels || []) {
        const pad = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 1.1), liftMat);
        pad.rotation.x = -Math.PI / 2;
        pad.position.set(l.x, ly + 0.03, l.z);
        this.mapGroup.add(pad);
      }
    }

    // Doors (Mansion)
    for (const d of data.doors || []) {
      const yaw = d.yaw || 0;
      const w = d.w || 1.2;
      const h = d.h || 2.8;
      const hw = Math.abs(Math.cos(yaw)) * (w / 2) + Math.abs(Math.sin(yaw)) * 0.09;
      const hd = Math.abs(Math.sin(yaw)) * (w / 2) + Math.abs(Math.cos(yaw)) * 0.09;
      const collider = {
        id: d.id,
        minX: d.p[0] - hw, maxX: d.p[0] + hw,
        minY: d.p[1], maxY: d.p[1] + h,
        minZ: d.p[2] - hd, maxZ: d.p[2] + hd,
      };

      const hingeSign = d.hinge === 'right' ? 1 : -1;
      const pivot = new THREE.Group();
      pivot.position.set(
        d.p[0] + Math.cos(yaw) * (hingeSign * w / 2),
        d.p[1],
        d.p[2] - Math.sin(yaw) * (hingeSign * w / 2)
      );
      pivot.rotation.y = yaw;

      const leaf = new THREE.Mesh(
        new THREE.BoxGeometry(w, h, 0.12),
        makeProcMaterial('#7c4a26', 'wood')
      );
      leaf.position.set(-hingeSign * (w / 2), h / 2, 0);
      leaf.castShadow = true;
      pivot.add(leaf);
      this.mapGroup.add(pivot);

      this.doors.set(d.id, {
        def: d,
        pivot,
        collider,
        open: false,
        broken: false,
        baseYaw: yaw,
        targetYaw: yaw,
      });
    }

    // Room lights
    for (const rl of data.roomLights || []) {
      const pt = new THREE.PointLight(0xfff1d0, rl.on !== false ? (rl.intensity || 25) * 0.45 : 0, rl.distance || 18, 1.5);
      pt.position.set(rl.light[0], rl.light[1], rl.light[2]);
      this.mapGroup.add(pt);
      const sw = new THREE.Mesh(
        new THREE.BoxGeometry(0.14, 0.22, 0.06),
        new THREE.MeshBasicMaterial({ color: rl.on !== false ? 0x4ade80 : 0xef4444 })
      );
      sw.position.set(rl.switch[0], rl.switch[1], rl.switch[2]);
      sw.rotation.y = rl.yaw || 0;
      this.mapGroup.add(sw);
      this.roomLights.set(rl.id, { def: rl, light: pt, swMesh: sw, on: rl.on !== false });
    }
  }

  buildVehicleMesh(d) {
    const g = new THREE.Group();
    const isMoto = d.variant === 'motorbike';
    const isTruck = d.variant === 'truck';
    const col = d.c || (d.k === 'hachihi_van' ? '#0755a5' : '#cfd6df');
    if (isMoto) {
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.72, 1.55), this.getCachedMat(col, 'metal'));
      body.position.y = 0.48;
      g.add(body);
    } else if (isTruck) {
      const cab = new THREE.Mesh(new THREE.BoxGeometry(2.1, 2.0, 2.0), this.getCachedMat(col, 'metal'));
      cab.position.set(0, 1.1, 2.0);
      const cargo = new THREE.Mesh(new THREE.BoxGeometry(2.2, 2.3, 4.4), this.getCachedMat(d.boxColor || '#e4e9ef', 'metal'));
      cargo.position.set(0, 1.35, -1.2);
      g.add(cab, cargo);
    } else {
      const base = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.78, 4.1), this.getCachedMat(col, 'metal'));
      base.position.y = 0.55;
      const top = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.65, 2.2), this.getCachedMat(col, 'metal'));
      top.position.set(0, 1.2, -0.2);
      g.add(base, top);
    }
    return g;
  }

  setDoorState(id, open, broken = false) {
    const d = this.doors.get(id);
    if (!d) return;
    d.open = !!open;
    d.broken = !!broken;
    if (broken) {
      d.pivot.visible = false;
    } else {
      d.pivot.visible = true;
      d.targetYaw = open ? d.baseYaw + (d.def.swing || 1.35) : d.baseYaw;
    }
  }

  setRoomLight(id, on) {
    const rl = this.roomLights.get(id);
    if (!rl) return;
    rl.on = !!on;
    rl.light.intensity = on ? (rl.def.intensity || 25) * 0.45 : 0;
    rl.swMesh.material.color.setHex(on ? 0x4ade80 : 0xef4444);
  }

  activeBoxes() {
    const out = this.colliders.slice();
    for (const d of this.doors.values()) {
      if (!d.open && !d.broken) out.push(d.collider);
    }
    return out;
  }

  insideWall(x, y, z, crouch = false) {
    const r = PLAYER_RADIUS;
    const h = crouch ? CROUCH_PLAYER_HEIGHT : PLAYER_HEIGHT;
    for (const b of this.activeBoxes()) {
      if (
        x + r > b.minX && x - r < b.maxX &&
        z + r > b.minZ && z - r < b.maxZ &&
        y + 0.08 < b.maxY && y + h > b.minY
      ) return true;
    }
    return false;
  }

  supportYAt(x, y, z) {
    let best = 0;
    const r = PLAYER_RADIUS - 0.04;
    for (const b of this.activeBoxes()) {
      if (x + r > b.minX && x - r < b.maxX && z + r > b.minZ && z - r < b.maxZ) {
        if (b.maxY <= y + 0.46 && b.maxY > best) {
          best = b.maxY;
        }
      }
    }
    return best;
  }

  ceilingYAt(x, y, z) {
    let minCeil = 100;
    const r = PLAYER_RADIUS - 0.04;
    for (const b of this.activeBoxes()) {
      if (x + r > b.minX && x - r < b.maxX && z + r > b.minZ && z - r < b.maxZ) {
        if (b.minY >= y + 0.5 && b.minY < minCeil) {
          minCeil = b.minY;
        }
      }
    }
    return minCeil;
  }

  movePlayer(pos, vel, dt, moveX, moveZ, speed, wantJump, crouch) {
    const bounds = ((this.mapData && this.mapData.size) || 80) / 2 - 0.45;
    const len = Math.hypot(moveX, moveZ);
    const nxDir = len > 0 ? moveX / len : 0;
    const nzDir = len > 0 ? moveZ / len : 0;
    const dx = nxDir * speed * dt;
    const dz = nzDir * speed * dt;

    // Horizontal X with step-up support
    if (dx !== 0) {
      const tx = Math.max(-bounds, Math.min(bounds, pos.x + dx));
      if (!this.insideWall(tx, pos.y, pos.z, crouch)) {
        pos.x = tx;
      } else {
        const sup = this.supportYAt(tx, pos.y, pos.z);
        if (sup > pos.y && sup - pos.y <= 0.46 && !this.insideWall(tx, sup, pos.z, crouch)) {
          pos.x = tx;
          pos.y = sup;
        }
      }
    }

    // Horizontal Z with step-up support
    if (dz !== 0) {
      const tz = Math.max(-bounds, Math.min(bounds, pos.z + dz));
      if (!this.insideWall(pos.x, pos.y, tz, crouch)) {
        pos.z = tz;
      } else {
        const sup = this.supportYAt(pos.x, pos.y, tz);
        if (sup > pos.y && sup - pos.y <= 0.46 && !this.insideWall(pos.x, sup, tz, crouch)) {
          pos.z = tz;
          pos.y = sup;
        }
      }
    }

    // Vertical gravity & jump
    const groundY = this.supportYAt(pos.x, pos.y, pos.z);
    const grounded = pos.y <= groundY + 0.04 && vel.y <= 0.05;
    if (grounded && wantJump) {
      vel.y = 7.3;
    } else if (!grounded) {
      vel.y -= 20 * dt;
    } else {
      vel.y = 0;
      pos.y = groundY;
    }

    const ny = pos.y + vel.y * dt;
    const h = crouch ? CROUCH_PLAYER_HEIGHT : PLAYER_HEIGHT;
    const ceil = this.ceilingYAt(pos.x, pos.y, pos.z);
    if (vel.y > 0 && ny + h > ceil) {
      pos.y = Math.max(groundY, ceil - h - 0.01);
      vel.y = 0;
    } else if (ny <= groundY && vel.y <= 0) {
      pos.y = groundY;
      vel.y = 0;
    } else {
      pos.y = ny;
    }

    return pos.y <= groundY + 0.05;
  }

  addTracer(from, to, wallbang = false) {
    const p1 = new THREE.Vector3(from[0], from[1], from[2]);
    const p2 = new THREE.Vector3(to[0], to[1], to[2]);
    const geo = new THREE.BufferGeometry().setFromPoints([p1, p2]);
    const mat = new THREE.LineBasicMaterial({
      color: wallbang ? 0x38bdf8 : 0xfef08a,
      transparent: true,
      opacity: 0.85,
    });
    const line = new THREE.Line(geo, mat);
    this.fxGroup.add(line);
    this.tracers.push({ line, life: 0.09 });
  }

  spawnExplosion(p, isC4 = false) {
    const pos = new THREE.Vector3(p[0], p[1] + 0.3, p[2]);
    const sphere = new THREE.Mesh(
      new THREE.SphereGeometry(isC4 ? 2.5 : 1.1, 14, 12),
      new THREE.MeshBasicMaterial({ color: 0xf97316, transparent: true, opacity: 0.85 })
    );
    sphere.position.copy(pos);
    this.fxGroup.add(sphere);
    this.particles.push({ mesh: sphere, life: 0.45, maxLife: 0.45, grow: isC4 ? 8 : 5 });
  }

  spawnSmoke(p, ms = 18000) {
    const cloud = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({
      color: 0xcbd5e1, roughness: 1, transparent: true, opacity: 0.78, depthWrite: false,
    });
    const offsets = [[0, 1.1, 0, 2.2], [-1.1, 0.9, 0.8, 1.7], [1.1, 1.0, -0.7, 1.8], [0.2, 1.6, 1.0, 1.6]];
    for (const [ox, oy, oz, r] of offsets) {
      const m = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 10), mat);
      m.position.set(ox, oy, oz);
      cloud.add(m);
    }
    cloud.position.set(p[0], p[1], p[2]);
    this.fxGroup.add(cloud);
    this.smokeClouds.push({ group: cloud, mat, endAt: performance.now() + ms });
  }

  updateNadePreview(show, pos, yaw, pitch, vel, crouch, kind) {
    if (!show) {
      if (this.nadePreviewLine) this.nadePreviewLine.visible = false;
      if (this.nadePreviewRing) this.nadePreviewRing.visible = false;
      return;
    }
    const cp = Math.cos(pitch);
    const dir = [-Math.sin(yaw) * cp, Math.sin(pitch), -Math.cos(yaw) * cp];
    const eye = crouch ? 1.15 : 1.6;
    let gx = pos.x + dir[0] * 0.5;
    let gy = pos.y + eye - 0.1 + dir[1] * 0.5;
    let gz = pos.z + dir[2] * 0.5;
    const mv = Math.max(-4, Math.min(4, vel.y * 0.6));
    let vx = dir[0] * 15 + vel.x * 0.8;
    let vy = dir[1] * 15 + 3 + mv;
    let vz = dir[2] * 15 + vel.z * 0.8;

    const pts = [new THREE.Vector3(gx, gy, gz)];
    const fuse = kind === 'smoke' ? 1.4 : 1.8;
    const dt = 1 / 30;
    const steps = Math.round(fuse / dt);
    const boxes = this.activeBoxes();
    const hits = (x, y, z) => {
      for (const b of boxes) {
        if (x + 0.12 > b.minX && x - 0.12 < b.maxX && y + 0.12 > b.minY && y - 0.12 < b.maxY && z + 0.12 > b.minZ && z - 0.12 < b.maxZ) return true;
      }
      return false;
    };

    for (let s = 0; s < steps; s++) {
      vy -= 18 * dt;
      if (hits(gx + vx * dt, gy, gz)) { vx *= -0.45; vz *= 0.85; } else gx += vx * dt;
      if (hits(gx, gy, gz + vz * dt)) { vz *= -0.45; vx *= 0.85; } else gz += vz * dt;
      if (hits(gx, gy + vy * dt, gz)) { vy = Math.abs(vy) < 1.2 ? 0 : -vy * 0.35; vx *= 0.8; vz *= 0.8; } else gy += vy * dt;
      if (gy < 0.12) { gy = 0.12; vy = Math.abs(vy) < 1.2 ? 0 : -vy * 0.35; vx *= 0.75; vz *= 0.75; }
      pts.push(new THREE.Vector3(gx, gy, gz));
    }

    if (!this.nadePreviewLine) {
      this.nadePreviewLine = new THREE.Line(
        new THREE.BufferGeometry(),
        new THREE.LineBasicMaterial({ color: 0xfacc15 })
      );
      this.fxGroup.add(this.nadePreviewLine);
    }
    this.nadePreviewLine.geometry.dispose();
    this.nadePreviewLine.geometry = new THREE.BufferGeometry().setFromPoints(pts);
    this.nadePreviewLine.material.color.setHex(kind === 'smoke' ? 0x38bdf8 : 0xfacc15);
    this.nadePreviewLine.visible = true;

    if (!this.nadePreviewRing) {
      this.nadePreviewRing = new THREE.Mesh(
        new THREE.RingGeometry(0.45, 0.65, 24),
        new THREE.MeshBasicMaterial({ color: 0xfacc15, side: THREE.DoubleSide })
      );
      this.nadePreviewRing.rotation.x = -Math.PI / 2;
      this.fxGroup.add(this.nadePreviewRing);
    }
    this.nadePreviewRing.position.set(gx, gy + 0.04, gz);
    this.nadePreviewRing.material.color.setHex(kind === 'smoke' ? 0x38bdf8 : 0xfacc15);
    this.nadePreviewRing.visible = true;
  }

  syncEntities(selfId, playersMap, grenadesList, bombState, dt) {
    // Doors smooth swing
    for (const d of this.doors.values()) {
      d.pivot.rotation.y += (d.targetYaw - d.pivot.rotation.y) * Math.min(1, dt * 10);
    }

    // Remote players
    const aliveIds = new Set();
    for (const p of playersMap.values()) {
      if (!p.alive || p.id === selfId) continue;
      aliveIds.add(p.id);
      let ent = this.remotePlayers.get(p.id);
      if (!ent || ent.team !== p.team) {
        if (ent) this.entityGroup.remove(ent.root);
        ent = createRemoteCharacter(p.team);
        ent.team = p.team;
        this.entityGroup.add(ent.root);
        this.remotePlayers.set(p.id, ent);
      }
      const prevX = ent.root.position.x;
      const prevZ = ent.root.position.z;
      ent.root.position.lerp(new THREE.Vector3(p.x, p.y, p.z), Math.min(1, dt * 18));
      ent.root.rotation.y = p.yaw;
      ent.setWeaponSlot(p.slot || 1);

      const moveDist = Math.hypot(ent.root.position.x - prevX, ent.root.position.z - prevZ);
      if (moveDist > 0.005 && !p.airborne) {
        ent.walkPhase += dt * 11;
        ent.legL.rotation.x = Math.sin(ent.walkPhase) * 0.55;
        ent.legR.rotation.x = -Math.sin(ent.walkPhase) * 0.55;
      } else if (p.airborne) {
        ent.legL.rotation.x = 0.35;
        ent.legR.rotation.x = -0.35;
      } else {
        ent.legL.rotation.x *= 0.8;
        ent.legR.rotation.x *= 0.8;
      }
      ent.bodyPivot.scale.y += ((p.crouch ? 0.72 : 1.0) - ent.bodyPivot.scale.y) * Math.min(1, dt * 14);
      ent.armR.rotation.x = p.pitch * 0.6;
    }
    for (const [id, ent] of this.remotePlayers.entries()) {
      if (!aliveIds.has(id)) {
        this.entityGroup.remove(ent.root);
        this.remotePlayers.delete(id);
      }
    }

    // Grenades
    const seenG = new Set();
    for (const g of grenadesList || []) {
      seenG.add(g[0]);
      let mesh = this.grenadeMeshes.get(g[0]);
      if (!mesh) {
        mesh = new THREE.Mesh(
          new THREE.SphereGeometry(0.14, 10, 8),
          new THREE.MeshStandardMaterial({ color: g[1] ? 0x38bdf8 : 0x4d7c0f, roughness: 0.5 })
        );
        this.entityGroup.add(mesh);
        this.grenadeMeshes.set(g[0], mesh);
      }
      mesh.position.set(g[2], g[3], g[4]);
    }
    for (const [id, mesh] of this.grenadeMeshes.entries()) {
      if (!seenG.has(id)) {
        this.entityGroup.remove(mesh);
        this.grenadeMeshes.delete(id);
      }
    }

    // Bomb mesh on ground / planted
    if (bombState && (bombState.st === 'dropped' || bombState.st === 'planted')) {
      if (!this.c4Mesh) {
        this.c4Mesh = new THREE.Mesh(
          new THREE.BoxGeometry(0.32, 0.14, 0.22),
          new THREE.MeshStandardMaterial({ color: 0xb91c1c, emissive: 0x7f1d1d })
        );
        this.entityGroup.add(this.c4Mesh);
      }
      this.c4Mesh.visible = true;
      this.c4Mesh.position.set(bombState.x, bombState.y + 0.08, bombState.z);
    } else if (this.c4Mesh) {
      this.c4Mesh.visible = false;
    }

    // Tracers & particles
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const tr = this.tracers[i];
      tr.life -= dt;
      if (tr.life <= 0) {
        this.fxGroup.remove(tr.line);
        tr.line.geometry.dispose();
        tr.line.material.dispose();
        this.tracers.splice(i, 1);
      } else {
        tr.line.material.opacity = tr.life / 0.09;
      }
    }
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.life -= dt;
      if (pt.life <= 0) {
        this.fxGroup.remove(pt.mesh);
        pt.mesh.geometry.dispose();
        pt.mesh.material.dispose();
        this.particles.splice(i, 1);
      } else {
        const k = 1 - pt.life / pt.maxLife;
        const s = 1 + k * pt.grow;
        pt.mesh.scale.set(s, s, s);
        pt.mesh.material.opacity = (1 - k) * 0.85;
      }
    }
    const nowPerf = performance.now();
    for (let i = this.smokeClouds.length - 1; i >= 0; i--) {
      const sc = this.smokeClouds[i];
      const rem = sc.endAt - nowPerf;
      if (rem <= 0) {
        this.fxGroup.remove(sc.group);
        sc.mat.dispose();
        this.smokeClouds.splice(i, 1);
      } else if (rem < 2500) {
        sc.mat.opacity = 0.78 * (rem / 2500);
      }
    }
  }

  render() {
    this.renderer.render(this.scene, this.camera);
  }
}
