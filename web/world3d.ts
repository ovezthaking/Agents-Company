import * as THREE from "./vendor/three.module.min.js";
import type {
  CameraMode,
  CompanyState,
  DeskDef,
  FiredNotice,
  InteractTarget,
  InteractTargetType,
  OfficeCallbacks,
} from "./types.js";

interface RoomBounds {
  id: string;
  label: string;
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  color: number;
  doorX: number;
  doorZ: number;
}

interface Hotspot {
  id: string;
  type: InteractTargetType;
  label: string;
  x: number;
  z: number;
  y: number;
  radius: number;
}

interface AabbCollider {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}

interface PersonRig {
  leftLeg: THREE.Mesh;
  rightLeg: THREE.Mesh;
  leftArm: THREE.Mesh;
  rightArm: THREE.Mesh;
  head: THREE.Mesh;
  torso: THREE.Mesh;
}

type PersonGroup = THREE.Group & { userData: PersonRig };

interface DeskNode {
  group: THREE.Group;
  chair: THREE.Group;
  ring: THREE.Mesh;
  monitorMat: THREE.MeshBasicMaterial;
  screenStatus: string;
  empMesh: PersonGroup | null;
  empId: string | null;
  empStatus: string;
  labelEl: HTMLDivElement;
  def: DeskDef;
  collider: AabbCollider;
}

interface RoomSignEntry {
  el: HTMLDivElement;
  pos: THREE.Vector3;
}

interface BlinkingLed {
  mat: THREE.MeshBasicMaterial;
  phase: number;
  base: number;
}

interface WalkoutActor {
  mesh: PersonGroup;
  labelEl: HTMLDivElement;
  waypoints: THREE.Vector3[];
  wpIndex: number;
  speed: number;
  phase: number;
}

interface ScreenPoint {
  x: number;
  y: number;
}

interface TeamLinkOrb {
  orb: THREE.Mesh;
  curve: THREE.QuadraticBezierCurve3;
  speed: number;
  offset: number;
}

type BoardKind = "kanban" | "dark" | "arcade" | "wireframe";

// Room layout matching src/hr.blood exact coordinates.
const ROOM_BOUNDS: RoomBounds[] = [
  { id: "ceo", label: "Gabinet Szefa & PM", x0: -18, x1: -6, z0: -13, z1: -3, color: 0xeab308, doorX: -12, doorZ: -3 },
  { id: "web", label: "Web Dev Studio", x0: -6, x1: 6, z0: -13, z1: -3, color: 0x06b6d4, doorX: 0, doorZ: -3 },
  { id: "web-games", label: "Web & WebGL Arcade", x0: 6, x1: 18, z0: -13, z1: -3, color: 0xec4899, doorX: 12, doorZ: -3 },
  { id: "native-games", label: "Native Game Engine Studio", x0: -18, x1: -6, z0: 3, z1: 13, color: 0x10b981, doorX: -12, doorZ: 3 },
  { id: "qa", label: "QA & Build Lab", x0: -6, x1: 6, z0: 3, z1: 13, color: 0xf59e0b, doorX: 0, doorZ: 3 },
  { id: "lounge", label: "Lounge & Showroom", x0: 6, x1: 18, z0: 3, z1: 13, color: 0xf97316, doorX: 12, doorZ: 3 },
];

const HOTSPOTS: Hotspot[] = [
  { id: "boss-laptop", type: "laptop", label: "Laptop Szefa (Biurka, Projekty, Kadry)", x: -12, z: -10.8, y: 1.15, radius: 3.2 },
  { id: "showroom-arcade", type: "showroom", label: "Showroom & Automaty Gier", x: 13.4, z: 10.6, y: 1.4, radius: 3.5 },
  { id: "coffee-bar", type: "coffee", label: "Ekspres do kawy — wypij podwójne espresso", x: 8.0, z: 11.2, y: 1.2, radius: 2.8 },
  { id: "exit-door", type: "exit", label: "Wyjście z biura (Wyłącz serwis)", x: 17.6, z: 0.0, y: 1.4, radius: 3.0 },
];

function makeFloorTexture(hexColor: string): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#1c2436";
  ctx.fillRect(0, 0, 256, 256);
  ctx.strokeStyle = "rgba(255,255,255,0.065)";
  ctx.lineWidth = 2;
  for (let i = 0; i <= 256; i += 64) {
    ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, 256); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(256, i); ctx.stroke();
  }
  ctx.fillStyle = hexColor;
  ctx.globalAlpha = 0.09;
  ctx.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 2.5);
  return tex;
}

function makeCorridorTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#151c2b";
  ctx.fillRect(0, 0, 256, 256);
  ctx.strokeStyle = "rgba(148,163,184,0.08)";
  ctx.lineWidth = 2;
  for (let i = 0; i <= 256; i += 32) {
    ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, 256); ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(12, 8);
  return tex;
}

function makeScreenTexture(active: boolean, colorHex: string, text: string): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 80;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = active ? "#061421" : "#0f172a";
  ctx.fillRect(0, 0, 128, 80);
  if (active) {
    ctx.fillStyle = colorHex;
    for (let y = 10; y < 64; y += 9) {
      const w = 24 + ((y * 19) % 76);
      ctx.globalAlpha = 0.78;
      ctx.fillRect(10, y, w, 4);
    }
    ctx.globalAlpha = 1;
    ctx.fillStyle = "#e2e8f0";
    ctx.font = "bold 11px monospace";
    ctx.fillText(text || "LIVE", 10, 74);
  } else {
    ctx.strokeStyle = "#1e293b";
    ctx.strokeRect(6, 6, 116, 68);
    ctx.fillStyle = "#475569";
    ctx.font = "10px monospace";
    ctx.fillText("STANDBY", 40, 44);
  }
  return new THREE.CanvasTexture(c);
}

function makeBoardTexture(title: string, accentHex: string, kind: BoardKind): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 320;
  c.height = 180;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = kind === "dark" ? "#0b1322" : "#f1f5f9";
  ctx.fillRect(0, 0, 320, 180);
  ctx.fillStyle = accentHex;
  ctx.fillRect(0, 0, 320, 28);
  ctx.fillStyle = "#0f172a";
  ctx.font = "bold 14px sans-serif";
  ctx.fillText(title, 12, 19);

  if (kind === "kanban") {
    const cols = ["#fef08a", "#bae6fd", "#bbf7d0"];
    for (let col = 0; col < 3; col++) {
      const x = 14 + col * 100;
      ctx.fillStyle = "#cbd5e1";
      ctx.fillRect(x, 40, 88, 126);
      for (let row = 0; row < 3 - (col % 2); row++) {
        ctx.fillStyle = cols[(col + row) % 3];
        ctx.fillRect(x + 8, 50 + row * 36, 72, 26);
      }
    }
  } else if (kind === "dark") {
    ctx.strokeStyle = accentHex;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(18, 145);
    for (let x = 18; x < 300; x += 28) {
      ctx.lineTo(x, 70 + Math.sin(x * 0.08) * 35);
    }
    ctx.stroke();
    ctx.fillStyle = "#94a3b8";
    ctx.font = "12px monospace";
    ctx.fillText("FPS: 120 | MEM: ZERO-RC | BUILD: OK", 18, 50);
    ctx.fillText("LINUX ELF x86_64 • NATIVE WINDOW", 18, 166);
  } else if (kind === "arcade") {
    ctx.fillStyle = "#090d16";
    ctx.fillRect(0, 28, 320, 152);
    ctx.fillStyle = accentHex;
    const pattern = [
      "  ##      ##  ",
      "   ########   ",
      "  ##########  ",
      " ### #### ### ",
      "##############",
      "  ##      ##  ",
    ];
    pattern.forEach((row, ry) => {
      for (let rx = 0; rx < row.length; rx++) {
        if (row[rx] === "#") ctx.fillRect(92 + rx * 10, 48 + ry * 12, 9, 10);
      }
    });
    ctx.fillStyle = "#f8fafc";
    ctx.font = "bold 13px monospace";
    ctx.fillText("INSERT COIN • 60 FPS WEBGL", 54, 156);
  } else {
    ctx.strokeStyle = "#64748b";
    ctx.lineWidth = 2;
    ctx.strokeRect(18, 44, 125, 112);
    ctx.strokeRect(160, 44, 140, 50);
    ctx.strokeRect(160, 106, 140, 50);
    ctx.fillStyle = accentHex;
    ctx.fillRect(28, 56, 105, 16);
    ctx.fillStyle = "#94a3b8";
    ctx.fillRect(28, 82, 85, 8);
    ctx.fillRect(28, 98, 95, 8);
  }
  return new THREE.CanvasTexture(c);
}

function hexToInt(str: string | undefined, fallback = 0x3b82f6): number {
  if (!str || typeof str !== "string") return fallback;
  const clean = str.replace("#", "");
  const n = parseInt(clean, 16);
  return Number.isFinite(n) ? n : fallback;
}

interface PersonOptions {
  skinColor?: string;
  shirtColor?: string;
  isBoss?: boolean;
}

function buildPersonMesh({ skinColor = "#f0c4a0", shirtColor = "#3b82f6", isBoss = false }: PersonOptions): PersonGroup {
  const group = new THREE.Group() as PersonGroup;

  const pantsMat = new THREE.MeshStandardMaterial({ color: isBoss ? 0x111827 : 0x1e293b, roughness: 0.8 });
  const shirtMat = new THREE.MeshStandardMaterial({ color: hexToInt(shirtColor), roughness: 0.65 });
  const skinMat = new THREE.MeshStandardMaterial({ color: hexToInt(skinColor, 0xf0c4a0), roughness: 0.7 });
  const hairMat = new THREE.MeshStandardMaterial({ color: isBoss ? 0x1f2937 : 0x2c1d18, roughness: 0.8 });

  const leftLeg = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.72, 0.24), pantsMat);
  leftLeg.position.set(-0.14, 0.36, 0);
  leftLeg.castShadow = true;
  const rightLeg = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.72, 0.24), pantsMat);
  rightLeg.position.set(0.14, 0.36, 0);
  rightLeg.castShadow = true;

  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.72, 0.34), shirtMat);
  torso.position.set(0, 1.06, 0);
  torso.castShadow = true;

  if (isBoss) {
    const tie = new THREE.Mesh(
      new THREE.BoxGeometry(0.1, 0.44, 0.04),
      new THREE.MeshStandardMaterial({ color: 0xeab308, emissive: 0x713f12, emissiveIntensity: 0.35 })
    );
    tie.position.set(0, 1.05, 0.18);
    group.add(tie);
  }

  const leftArm = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.58, 0.18), shirtMat);
  leftArm.position.set(-0.41, 1.08, 0);
  leftArm.castShadow = true;
  const rightArm = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.58, 0.18), shirtMat);
  rightArm.position.set(0.41, 1.08, 0);
  rightArm.castShadow = true;

  const head = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.46, 0.46), skinMat);
  head.position.set(0, 1.66, 0);
  head.castShadow = true;

  const hair = new THREE.Mesh(new THREE.BoxGeometry(0.49, 0.16, 0.49), hairMat);
  hair.position.set(0, 1.84, -0.02);

  const eyeMat = new THREE.MeshBasicMaterial({ color: 0x0f172a });
  const lEye = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 0.04), eyeMat);
  lEye.position.set(-0.1, 1.68, 0.23);
  const rEye = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 0.04), eyeMat);
  rEye.position.set(0.1, 1.68, 0.23);

  group.add(leftLeg, rightLeg, torso, leftArm, rightArm, head, hair, lEye, rEye);
  group.userData = { leftLeg, rightLeg, leftArm, rightArm, head, torso };
  return group;
}

export class OfficeWorld3D {
  container: HTMLElement;
  labelsLayer: HTMLElement;
  callbacks: OfficeCallbacks;

  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  renderer: THREE.WebGLRenderer;
  raycaster: THREE.Raycaster;
  pointer: THREE.Vector2;

  cameraMode: CameraMode;
  cameraYaw: number;
  cameraPitch: number;
  isDragging: boolean;
  dragMoved = false;
  lastMouseX: number;
  lastMouseY: number;
  walkBobPhase: number;
  espressoBoostUntil: number;

  keys: Set<string>;
  bossPos: THREE.Vector3;
  bossFacing: number;
  bossWalkTarget: THREE.Vector3 | null;
  bossMesh: PersonGroup;

  state: CompanyState | null;
  deskNodes: Map<string, DeskNode>;
  roomSignEls: RoomSignEntry[];
  walkouts: WalkoutActor[];
  seenFiredIds: Set<string>;
  colliders: AabbCollider[];
  blinkingLeds: BlinkingLed[];
  teamLinksGroup: THREE.Group;
  teamLinkOrbs: TeamLinkOrb[];
  teamLinksKey: string;
  floorMesh: THREE.Mesh | null;
  activeTalkEmpId: string | null;
  nearbyTarget: InteractTarget | null;
  clock: THREE.Clock;
  elapsed: number;

  constructor(container: HTMLElement, labelsLayer: HTMLElement, callbacks: OfficeCallbacks) {
    this.container = container;
    this.labelsLayer = labelsLayer;
    this.callbacks = callbacks;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0d1322);
    this.scene.fog = new THREE.FogExp2(0x0d1322, 0.009);

    this.camera = new THREE.PerspectiveCamera(64, window.innerWidth / window.innerHeight, 0.1, 130);
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(this.renderer.domElement);

    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();

    // Default to First-Person Boss mode ("fpp"), cycling fpp -> tpp -> top
    this.cameraMode = "fpp";
    this.cameraYaw = 0;
    this.cameraPitch = -0.05;
    this.isDragging = false;
    this.lastMouseX = 0;
    this.lastMouseY = 0;
    this.walkBobPhase = 0;
    this.espressoBoostUntil = 0;

    this.keys = new Set();
    this.bossPos = new THREE.Vector3(-12, 0, -4.6);
    this.bossFacing = 0;
    this.bossWalkTarget = null;
    this.bossMesh = buildPersonMesh({ skinColor: "#f0c8a8", shirtColor: "#1f2937", isBoss: true });
    this.bossMesh.position.copy(this.bossPos);
    this.bossMesh.visible = false; // hidden in default FPP mode
    this.scene.add(this.bossMesh);

    this.state = null;
    this.deskNodes = new Map();
    this.roomSignEls = [];
    this.walkouts = [];
    this.seenFiredIds = new Set();
    this.colliders = [];
    this.blinkingLeds = [];
    this.teamLinksGroup = new THREE.Group();
    this.scene.add(this.teamLinksGroup);
    this.teamLinkOrbs = [];
    this.teamLinksKey = "";
    this.floorMesh = null;
    this.activeTalkEmpId = null;
    this.nearbyTarget = null;
    this.clock = new THREE.Clock();
    this.elapsed = 0;

    this.setupLights();
    this.buildOfficeGeometry();
    this.furnishOffice();
    this.setupEvents();
    requestAnimationFrame(() => this.animate());
  }

  setupLights(): void {
    const hemi = new THREE.HemisphereLight(0xe2e8f0, 0x1e293b, 0.92);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xfffbeb, 1.05);
    sun.position.set(12, 26, 10);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.near = 1;
    sun.shadow.camera.far = 75;
    sun.shadow.camera.left = -24;
    sun.shadow.camera.right = 24;
    sun.shadow.camera.top = 20;
    sun.shadow.camera.bottom = -20;
    this.scene.add(sun);

    for (const r of ROOM_BOUNDS) {
      const cx = (r.x0 + r.x1) / 2;
      const cz = (r.z0 + r.z1) / 2;
      const p = new THREE.PointLight(r.color, 1.15, 16);
      p.position.set(cx, 3.3, cz);
      this.scene.add(p);

      const warm = new THREE.PointLight(0xfff7ed, 0.65, 14);
      warm.position.set(cx, 3.4, cz);
      this.scene.add(warm);
    }
  }

  addWall(x: number, z: number, w: number, d: number, h = 3.6, isGlass = false, color = 0x1e2638): void {
    const mat = isGlass
      ? new THREE.MeshPhysicalMaterial({ color: 0x94a3b8, transparent: true, opacity: 0.2, roughness: 0.1, metalness: 0.1 })
      : new THREE.MeshStandardMaterial({ color, roughness: 0.85 });
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.set(x, h / 2, z);
    mesh.receiveShadow = true;
    mesh.castShadow = !isGlass;
    this.scene.add(mesh);
    this.colliders.push({ x0: x - w / 2 - 0.36, x1: x + w / 2 + 0.36, z0: z - d / 2 - 0.36, z1: z + d / 2 + 0.36 });
  }

  buildOfficeGeometry(): void {
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(38, 28),
      new THREE.MeshStandardMaterial({ map: makeCorridorTexture(), roughness: 0.9 })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.scene.add(floor);
    this.floorMesh = floor;

    // Corridor accent carpet runner
    const runner = new THREE.Mesh(
      new THREE.PlaneGeometry(34.6, 2.5),
      new THREE.MeshStandardMaterial({ color: 0x27344d, roughness: 0.95 })
    );
    runner.rotation.x = -Math.PI / 2;
    runner.position.y = 0.012;
    this.scene.add(runner);

    // Loft ceiling beams & room LED panels (looks great in First-Person!)
    const beamMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.8 });
    for (let bx = -15; bx <= 15; bx += 6) {
      const beam = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.26, 26), beamMat);
      beam.position.set(bx, 3.72, 0);
      this.scene.add(beam);
    }

    for (const r of ROOM_BOUNDS) {
      const rw = r.x1 - r.x0;
      const rd = r.z1 - r.z0;
      const cx = (r.x0 + r.x1) / 2;
      const cz = (r.z0 + r.z1) / 2;
      const rf = new THREE.Mesh(
        new THREE.PlaneGeometry(rw - 0.16, rd - 0.16),
        new THREE.MeshStandardMaterial({ map: makeFloorTexture("#" + r.color.toString(16).padStart(6, "0")), roughness: 0.85 })
      );
      rf.rotation.x = -Math.PI / 2;
      rf.position.set(cx, 0.015, cz);
      rf.receiveShadow = true;
      this.scene.add(rf);

      // Suspended warm LED ceiling fixture
      const lamp = new THREE.Mesh(
        new THREE.BoxGeometry(3.2, 0.07, 1.1),
        new THREE.MeshBasicMaterial({ color: 0xf8fafc })
      );
      lamp.position.set(cx, 3.55, cz);
      this.scene.add(lamp);

      // Doorway header neon bar (only over the doorway, raised to 3.35m so FPP view is clean!)
      const strip = new THREE.Mesh(
        new THREE.BoxGeometry(4.2, 0.09, 0.16),
        new THREE.MeshBasicMaterial({ color: r.color })
      );
      strip.position.set(r.doorX, 3.32, r.doorZ);
      this.scene.add(strip);

      const signEl = document.createElement("div");
      signEl.className = "room-sign-2d";
      signEl.textContent = r.label;
      signEl.style.color = "#" + r.color.toString(16).padStart(6, "0");
      signEl.style.borderColor = "#" + r.color.toString(16).padStart(6, "0") + "66";
      this.labelsLayer.appendChild(signEl);
      this.roomSignEls.push({ el: signEl, pos: new THREE.Vector3(r.doorX, 3.02, r.doorZ) });
    }

    // Outer walls (3.6m tall)
    this.addWall(0, -13, 36.4, 0.4, 3.6, false, 0x182032);
    this.addWall(0, 13, 36.4, 0.4, 3.6, false, 0x182032);
    this.addWall(-18, 0, 0.4, 26.4, 3.6, false, 0x182032);
    this.addWall(18, -7.4, 0.4, 11.2, 3.6, false, 0x182032);
    this.addWall(18, 7.4, 0.4, 11.2, 3.6, false, 0x182032);

    // Glass Exit Door
    const exitFrame = new THREE.Mesh(
      new THREE.BoxGeometry(0.2, 3.0, 3.6),
      new THREE.MeshPhysicalMaterial({ color: 0x22c55e, transparent: true, opacity: 0.18, roughness: 0.08 })
    );
    exitFrame.position.set(18.0, 1.5, 0);
    this.scene.add(exitFrame);

    const exitSign = document.createElement("div");
    exitSign.className = "room-sign-2d";
    exitSign.textContent = "WYJŚCIE 🚪";
    exitSign.style.color = "#4ade80";
    this.labelsLayer.appendChild(exitSign);
    this.roomSignEls.push({ el: exitSign, pos: new THREE.Vector3(17.7, 2.95, 0) });

    // Glass vertical dividers between rooms
    this.addWall(-6, -8, 0.18, 10, 3.4, true);
    this.addWall(6, -8, 0.18, 10, 3.4, true);
    this.addWall(-6, 8, 0.18, 10, 3.4, true);
    this.addWall(6, 8, 0.18, 10, 3.4, true);

    // Horizontal glass corridor walls with 4m doorways centered at x = -12, 0, 12
    for (const zWall of [-3, 3]) {
      this.addWall(-16, zWall, 4, 0.18, 3.4, true);
      this.addWall(-6, zWall, 8, 0.18, 3.4, true);
      this.addWall(6, zWall, 8, 0.18, 3.4, true);
      this.addWall(16, zWall, 4, 0.18, 3.4, true);
    }
  }

  addPottedPlant(x: number, z: number, scale = 1.0): void {
    const g = new THREE.Group();
    const pot = new THREE.Mesh(
      new THREE.CylinderGeometry(0.28 * scale, 0.22 * scale, 0.44 * scale, 12),
      new THREE.MeshStandardMaterial({ color: 0x9a3412, roughness: 0.8 })
    );
    pot.position.y = 0.22 * scale;
    pot.castShadow = true;

    const stem = new THREE.Mesh(
      new THREE.CylinderGeometry(0.05 * scale, 0.06 * scale, 0.6 * scale, 8),
      new THREE.MeshStandardMaterial({ color: 0x3f2d1d, roughness: 0.9 })
    );
    stem.position.y = 0.6 * scale;

    const leafMat = new THREE.MeshStandardMaterial({ color: 0x15803d, roughness: 0.7 });
    const c1 = new THREE.Mesh(new THREE.SphereGeometry(0.42 * scale, 10, 10), leafMat);
    c1.position.set(0, 1.02 * scale, 0);
    c1.castShadow = true;
    const c2 = new THREE.Mesh(new THREE.SphereGeometry(0.3 * scale, 10, 10), leafMat);
    c2.position.set(0.2 * scale, 1.25 * scale, 0.12 * scale);
    const c3 = new THREE.Mesh(new THREE.SphereGeometry(0.28 * scale, 10, 10), leafMat);
    c3.position.set(-0.2 * scale, 1.18 * scale, -0.1 * scale);

    g.add(pot, stem, c1, c2, c3);
    g.position.set(x, 0, z);
    this.scene.add(g);
    this.colliders.push({ x0: x - 0.35 * scale, x1: x + 0.35 * scale, z0: z - 0.35 * scale, z1: z + 0.35 * scale });
  }

  addBookshelf(x: number, z: number, rotY = 0): void {
    const g = new THREE.Group();
    const woodMat = new THREE.MeshStandardMaterial({ color: 0x3b2818, roughness: 0.75 });
    const frame = new THREE.Mesh(new THREE.BoxGeometry(2.1, 2.2, 0.44), woodMat);
    frame.position.y = 1.1;
    frame.castShadow = true;
    frame.receiveShadow = true;
    g.add(frame);

    const bookColors = [0xef4444, 0x3b82f6, 0xeab308, 0x10b981, 0xa855f7, 0xf97316];
    for (let s = 0; s < 3; s++) {
      const sy = 0.55 + s * 0.56;
      for (let b = 0; b < 7; b++) {
        const book = new THREE.Mesh(
          new THREE.BoxGeometry(0.14, 0.36 + (b % 2) * 0.05, 0.28),
          new THREE.MeshStandardMaterial({ color: bookColors[(s * 3 + b) % bookColors.length], roughness: 0.65 })
        );
        book.position.set(-0.7 + b * 0.22, sy, 0.1);
        g.add(book);
      }
    }
    g.position.set(x, 0, z);
    g.rotation.y = rotY;
    this.scene.add(g);
    const hw = Math.abs(Math.cos(rotY)) * 1.1 + Math.abs(Math.sin(rotY)) * 0.32;
    const hd = Math.abs(Math.sin(rotY)) * 1.1 + Math.abs(Math.cos(rotY)) * 0.32;
    this.colliders.push({ x0: x - hw, x1: x + hw, z0: z - hd, z1: z + hd });
  }

  addWhiteboard(x: number, y: number, z: number, rotY: number, title: string, accentHex: string, kind: BoardKind = "wireframe"): void {
    const g = new THREE.Group();
    const frame = new THREE.Mesh(
      new THREE.BoxGeometry(2.8, 1.55, 0.08),
      new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.5, roughness: 0.4 })
    );
    const face = new THREE.Mesh(
      new THREE.PlaneGeometry(2.64, 1.4),
      new THREE.MeshBasicMaterial({ map: makeBoardTexture(title, accentHex, kind) })
    );
    face.position.z = 0.045;
    g.add(frame, face);
    g.position.set(x, y, z);
    g.rotation.y = rotY;
    this.scene.add(g);
  }

  addRug(x: number, z: number, w: number, d: number, colorHex: number): void {
    const rug = new THREE.Mesh(
      new THREE.PlaneGeometry(w, d),
      new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.96 })
    );
    rug.rotation.x = -Math.PI / 2;
    rug.position.set(x, 0.02, z);
    rug.receiveShadow = true;
    this.scene.add(rug);
  }

  furnishOffice(): void {
    // 1. Corridor furnishings: plants, water cooler, benches, HQ sign
    this.addPottedPlant(-17.1, -2.1, 1.05);
    this.addPottedPlant(-17.1, 2.1, 1.05);
    this.addPottedPlant(-6.6, -2.2, 0.9);
    this.addPottedPlant(6.6, -2.2, 0.9);
    this.addPottedPlant(6.6, 2.2, 0.9);
    this.addPottedPlant(17.1, -2.2, 1.05);

    // Water cooler in corridor near QA/Web
    const wcBase = new THREE.Mesh(
      new THREE.BoxGeometry(0.48, 0.96, 0.48),
      new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.5 })
    );
    wcBase.position.set(-5.2, 0.48, 2.25);
    wcBase.castShadow = true;
    const wcJug = new THREE.Mesh(
      new THREE.CylinderGeometry(0.19, 0.19, 0.48, 14),
      new THREE.MeshPhysicalMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.65, roughness: 0.1 })
    );
    wcJug.position.set(-5.2, 1.2, 2.25);
    this.scene.add(wcBase, wcJug);
    this.colliders.push({ x0: -5.6, x1: -4.8, z0: 1.85, z1: 2.65 });

    // Corridor wooden bench
    const bench = new THREE.Mesh(
      new THREE.BoxGeometry(2.4, 0.46, 0.65),
      new THREE.MeshStandardMaterial({ color: 0x4b3621, roughness: 0.75 })
    );
    bench.position.set(3.2, 0.23, -2.25);
    bench.castShadow = true;
    this.scene.add(bench);
    this.colliders.push({ x0: 1.9, x1: 4.5, z0: -2.7, z1: -1.8 });

    // Corridor welcome wall board on left end
    this.addWhiteboard(-17.74, 1.85, 0, Math.PI / 2, "AGENTS COMPANY 3D • HQ", "#eab308", "kanban");

    // Company logo above the welcome board (white version on dark wall)
    new THREE.TextureLoader().load("/ui/assets/logo-white.png", (tex: THREE.Texture) => {
      tex.colorSpace = THREE.SRGBColorSpace;
      const logo = new THREE.Mesh(
        new THREE.PlaneGeometry(0.9, 0.9),
        new THREE.MeshBasicMaterial({ map: tex, transparent: true })
      );
      logo.position.set(-17.77, 3.1, 0);
      logo.rotation.y = Math.PI / 2;
      this.scene.add(logo);
    });

    // 2. CEO & PM Office (-18..-6, -13..-3)
    this.addRug(-12.0, -10.8, 5.2, 3.0, 0x422006);
    const ceoTop = new THREE.Mesh(
      new THREE.BoxGeometry(3.2, 0.12, 1.3),
      new THREE.MeshStandardMaterial({ color: 0x4a2c18, roughness: 0.55 })
    );
    ceoTop.position.set(-12, 0.82, -11.0);
    ceoTop.castShadow = true;
    const ceoPanel = new THREE.Mesh(
      new THREE.BoxGeometry(3.0, 0.76, 0.14),
      new THREE.MeshStandardMaterial({ color: 0x2c1a0e, roughness: 0.75 })
    );
    ceoPanel.position.set(-12, 0.38, -10.42);
    // Boss Laptop open on desk
    const laptopBase = new THREE.Mesh(
      new THREE.BoxGeometry(0.66, 0.04, 0.46),
      new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.7, roughness: 0.3 })
    );
    laptopBase.position.set(-12, 0.9, -10.95);
    const laptopScreen = new THREE.Mesh(
      new THREE.BoxGeometry(0.66, 0.44, 0.04),
      new THREE.MeshBasicMaterial({ map: makeScreenTexture(true, "#eab308", "CEO OS") })
    );
    laptopScreen.position.set(-12, 1.12, -11.16);
    laptopScreen.rotation.x = 0.15;
    // Warm brass desk lamp
    const lampStand = new THREE.Mesh(
      new THREE.CylinderGeometry(0.08, 0.12, 0.46, 10),
      new THREE.MeshStandardMaterial({ color: 0xeab308, metalness: 0.8, roughness: 0.25 })
    );
    lampStand.position.set(-10.8, 1.1, -11.1);
    // Executive leather chair behind Boss desk
    const ceoChair = new THREE.Mesh(
      new THREE.BoxGeometry(0.82, 1.25, 0.75),
      new THREE.MeshStandardMaterial({ color: 0x1c1917, roughness: 0.6 })
    );
    ceoChair.position.set(-12, 0.65, -12.05);
    this.scene.add(ceoTop, ceoPanel, laptopBase, laptopScreen, lampStand, ceoChair);
    this.colliders.push({ x0: -13.85, x1: -10.15, z0: -12.45, z1: -10.15 });

    this.addBookshelf(-17.45, -10.0, Math.PI / 2);
    this.addWhiteboard(-12.0, 1.95, -12.74, 0, "STRATEGIA & ROADMAP STUDIA", "#eab308", "kanban");

    // 3. Web Dev Studio (-6..6, -13..-3)
    this.addRug(0, -8.2, 6.8, 3.6, 0x083344);
    this.addWhiteboard(0, 1.95, -12.74, 0, "WEB DEV • UI/UX WIREFRAMES", "#06b6d4", "wireframe");
    this.addBookshelf(-5.55, -8.6, Math.PI / 2);
    this.addPottedPlant(5.2, -12.1, 1.0);

    // 4. Web & WebGL Arcade Studio (6..18, -13..-3)
    this.addRug(12.0, -8.2, 6.8, 3.6, 0x4a044e);
    this.addWhiteboard(12.0, 1.95, -12.74, 0, "WEBGL & CANVAS ARCADE", "#ec4899", "arcade");
    this.addPottedPlant(17.1, -12.1, 1.05);

    // 5. Native Game Engine Studio (-18..-6, 3..13)
    this.addRug(-11.4, 8.2, 6.6, 3.8, 0x064e3b);
    this.addWhiteboard(-17.74, 1.95, 8.2, Math.PI / 2, "NATIVE LINUX ENGINE • SHADERS & ABI", "#10b981", "dark");
    // Dual Server Racks / Build Farm Towers with blinking LEDs
    for (let rIdx = 0; rIdx < 2; rIdx++) {
      const rx = -16.5 + rIdx * 1.35;
      const rack = new THREE.Mesh(
        new THREE.BoxGeometry(1.1, 2.75, 1.05),
        new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.6, roughness: 0.35 })
      );
      rack.position.set(rx, 1.375, 11.9);
      rack.castShadow = true;
      this.scene.add(rack);
      for (let i = 0; i < 6; i++) {
        const baseColor = (i + rIdx) % 2 === 0 ? 0x10b981 : 0x38bdf8;
        const mat = new THREE.MeshBasicMaterial({ color: baseColor });
        const led = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.07, 0.05), mat);
        led.position.set(rx, 0.55 + i * 0.36, 11.35);
        this.scene.add(led);
        this.blinkingLeds.push({ mat, phase: i * 1.1 + rIdx * 2.0, base: baseColor });
      }
    }
    this.colliders.push({ x0: -17.3, x1: -14.3, z0: 11.1, z1: 12.7 });

    // 6. QA & Build Lab (-6..6, 3..13)
    this.addRug(0, 8.2, 6.6, 3.6, 0x451a03);
    this.addWhiteboard(0, 1.95, 12.74, Math.PI, "QA LAB • TEST MATRIX & BUGS", "#f59e0b", "dark");
    this.addBookshelf(5.55, 8.5, -Math.PI / 2);
    this.addPottedPlant(-5.2, 12.1, 0.95);

    // 7. Lounge & Showroom (6..18, 3..13)
    this.addRug(12.2, 6.6, 5.4, 3.6, 0x431407);

    // Espresso & Kitchenette Bar (x = 8.0, z = 11.6)
    const counter = new THREE.Mesh(
      new THREE.BoxGeometry(3.0, 0.98, 1.0),
      new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.65 })
    );
    counter.position.set(8.2, 0.49, 11.7);
    counter.castShadow = true;
    const counterTop = new THREE.Mesh(
      new THREE.BoxGeometry(3.15, 0.08, 1.12),
      new THREE.MeshStandardMaterial({ color: 0xd6d3d1, roughness: 0.35 })
    );
    counterTop.position.set(8.2, 1.02, 11.7);
    const espresso = new THREE.Mesh(
      new THREE.BoxGeometry(0.68, 0.56, 0.5),
      new THREE.MeshStandardMaterial({ color: 0xb91c1c, metalness: 0.5, roughness: 0.35 })
    );
    espresso.position.set(7.6, 1.32, 11.7);
    this.scene.add(counter, counterTop, espresso);
    this.colliders.push({ x0: 6.4, x1: 10.0, z0: 10.9, z1: 12.5 });

    // Arcade Showroom Cabinets
    const arcColors = [0xec4899, 0x06b6d4, 0x10b981];
    arcColors.forEach((col, idx) => {
      const ax = 11.6 + idx * 1.95;
      const cab = new THREE.Mesh(
        new THREE.BoxGeometry(1.1, 2.35, 1.0),
        new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.6 })
      );
      cab.position.set(ax, 1.175, 11.7);
      cab.castShadow = true;
      const screen = new THREE.Mesh(
        new THREE.BoxGeometry(0.82, 0.66, 0.06),
        new THREE.MeshBasicMaterial({ color: col })
      );
      screen.position.set(ax, 1.56, 11.18);
      this.scene.add(cab, screen);
    });
    this.colliders.push({ x0: 10.8, x1: 16.4, z0: 10.9, z1: 12.5 });

    // Lounge L-Sofa + Coffee Table
    const sofa = new THREE.Mesh(
      new THREE.BoxGeometry(3.4, 0.72, 1.15),
      new THREE.MeshStandardMaterial({ color: 0x9a3412, roughness: 0.85 })
    );
    sofa.position.set(12.2, 0.36, 5.8);
    sofa.castShadow = true;
    const sofaBack = new THREE.Mesh(
      new THREE.BoxGeometry(3.4, 0.55, 0.25),
      new THREE.MeshStandardMaterial({ color: 0x7c2d12, roughness: 0.85 })
    );
    sofaBack.position.set(12.2, 0.82, 5.35);
    const coffeeTable = new THREE.Mesh(
      new THREE.BoxGeometry(1.8, 0.42, 0.9),
      new THREE.MeshStandardMaterial({ color: 0x4b3621, roughness: 0.65 })
    );
    coffeeTable.position.set(12.2, 0.21, 7.35);
    coffeeTable.castShadow = true;
    this.scene.add(sofa, sofaBack, coffeeTable);
    this.colliders.push({ x0: 10.3, x1: 14.1, z0: 5.0, z1: 6.55 });
    this.colliders.push({ x0: 11.1, x1: 13.3, z0: 6.75, z1: 7.95 });
    this.addPottedPlant(17.1, 11.9, 1.15);
    this.addWhiteboard(17.74, 1.95, 7.6, -Math.PI / 2, "SHOWROOM • PLAYTEST LOUNGE", "#f97316", "arcade");
  }

  ensureDeskNode(def: DeskDef): DeskNode {
    const existing = this.deskNodes.get(def.id);
    if (existing) return existing;

    const group = new THREE.Group();
    group.position.set(def.x, 0, def.z);
    group.rotation.y = def.facing_y;

    // Tabletop + 4 metal legs
    const top = new THREE.Mesh(
      new THREE.BoxGeometry(2.25, 0.09, 1.02),
      new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.6 })
    );
    top.position.set(0, 0.76, 0.82);
    top.castShadow = true;
    top.receiveShadow = true;
    group.add(top);

    const legMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.5, roughness: 0.5 });
    const legCoords: [number, number][] = [[-1.02, 0.38], [1.02, 0.38], [-1.02, 1.24], [1.02, 1.24]];
    for (const [lx, lz] of legCoords) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.74, 0.08), legMat);
      leg.position.set(lx, 0.37, lz);
      group.add(leg);
    }

    // PC workstation tower under desk
    const pc = new THREE.Mesh(
      new THREE.BoxGeometry(0.28, 0.52, 0.52),
      new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.5 })
    );
    pc.position.set(0.8, 0.26, 0.82);
    group.add(pc);

    // Dual monitors on stands + keyboard + coffee mug
    const monitorMat = new THREE.MeshBasicMaterial({ map: makeScreenTexture(false, "#06b6d4", "") });
    const m1 = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.5, 0.05), monitorMat);
    m1.position.set(-0.46, 1.12, 1.04);
    m1.rotation.y = 0.1;
    const m2 = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.5, 0.05), monitorMat);
    m2.position.set(0.46, 1.12, 1.04);
    m2.rotation.y = -0.1;

    const kb = new THREE.Mesh(
      new THREE.BoxGeometry(0.56, 0.03, 0.2),
      new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.7 })
    );
    kb.position.set(0, 0.82, 0.62);

    const mug = new THREE.Mesh(
      new THREE.CylinderGeometry(0.06, 0.055, 0.13, 10),
      new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.4 })
    );
    mug.position.set(-0.82, 0.87, 0.65);
    group.add(m1, m2, kb, mug);

    // Office Chair
    const chair = new THREE.Group();
    const seat = new THREE.Mesh(
      new THREE.BoxGeometry(0.66, 0.12, 0.66),
      new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.8 })
    );
    seat.position.set(0, 0.45, -0.05);
    const back = new THREE.Mesh(
      new THREE.BoxGeometry(0.64, 0.74, 0.11),
      new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.8 })
    );
    back.position.set(0, 0.86, -0.35);
    chair.add(seat, back);
    group.add(chair);

    // Vacant glowing ring
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.52, 0.68, 24),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, side: THREE.DoubleSide, transparent: true, opacity: 0.38 })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(0, 0.03, -0.05);
    group.add(ring);

    this.scene.add(group);

    // Dynamic collider stored on the desk node so removed desks also free their collider
    const tx = def.x + Math.sin(def.facing_y) * 0.82;
    const tz = def.z + Math.cos(def.facing_y) * 0.82;
    const hw = Math.abs(Math.cos(def.facing_y)) * 1.12 + Math.abs(Math.sin(def.facing_y)) * 0.56;
    const hd = Math.abs(Math.sin(def.facing_y)) * 1.12 + Math.abs(Math.cos(def.facing_y)) * 0.56;
    const collider: AabbCollider = { x0: tx - hw, x1: tx + hw, z0: tz - hd, z1: tz + hd };

    const labelEl = document.createElement("div");
    labelEl.className = "world-label";
    labelEl.addEventListener("click", (ev) => {
      ev.stopPropagation();
      const node = this.deskNodes.get(def.id);
      if (!node) return;
      if (node.empId) this.callbacks.onInteractEmployee(node.empId);
      else this.callbacks.onInteractVacantDesk(def.id);
    });
    this.labelsLayer.appendChild(labelEl);

    const node: DeskNode = {
      group,
      chair,
      ring,
      monitorMat,
      screenStatus: "",
      empMesh: null,
      empId: null,
      empStatus: "idle",
      labelEl,
      def,
      collider,
    };
    this.deskNodes.set(def.id, node);
    return node;
  }

  shortModelBadge(modelId: string): string {
    if (!modelId) return "";
    if (modelId.includes("orchestrator")) return "ORCH";
    const m = modelId.match(/(neon|carbon|helium|hydrogen)-?(low|medium|high|xhigh)?/i);
    if (!m) return modelId;
    const fam = m[1][0].toUpperCase() + m[1].slice(1);
    const eff = m[2] === "xhigh" ? "X" : (m[2] ? m[2][0].toUpperCase() : "");
    return eff ? `${fam} ${eff}` : fam;
  }

  syncState(state: CompanyState | null): void {
    this.state = state;
    if (!state) return;

    const incomingDeskIds = new Set((state.desks || []).map((d) => d.id));
    for (const [deskId, node] of this.deskNodes.entries()) {
      if (!incomingDeskIds.has(deskId)) {
        this.scene.remove(node.group);
        node.monitorMat.map?.dispose?.();
        node.labelEl.remove();
        this.deskNodes.delete(deskId);
      }
    }

    const byDesk = new Map(state.employees.map((emp) => [emp.desk_id, emp]));

    for (const desk of state.desks || []) {
      const node = this.ensureDeskNode(desk);
      node.def = desk;
      const emp = byDesk.get(desk.id);
      if (emp) {
        node.ring.visible = false;
        if (node.empId !== emp.id) {
          if (node.empMesh) node.group.remove(node.empMesh);
          node.empMesh = buildPersonMesh({ skinColor: emp.avatar_color, shirtColor: emp.shirt_color, isBoss: false });
          node.empMesh.position.set(0, 0, -0.05);
          node.group.add(node.empMesh);
          node.empId = emp.id;
        }
        node.empStatus = emp.status || "idle";
        const active = ["thinking", "coding", "terminal", "research"].includes(emp.status);
        if (node.screenStatus !== (active ? emp.status : "off")) {
          node.screenStatus = active ? emp.status : "off";
          const screenColor = emp.status === "coding" ? "#22d3ee" : emp.status === "terminal" ? "#10b981" : emp.status === "research" ? "#f59e0b" : "#c084fc";
          node.monitorMat.map?.dispose?.();
          node.monitorMat.map = makeScreenTexture(active, screenColor, emp.active_tool || emp.status.toUpperCase());
          node.monitorMat.needsUpdate = true;
        }

        const bubbleText = emp.status_text || (active ? "Pracuje…" : "Gotowy!");
        const badge = this.shortModelBadge(emp.model_id);
        const rolePill = active && emp.team_role === "lead"
          ? `<span class="role-badge role-lead">LEAD</span>`
          : active && emp.team_role === "member"
          ? `<span class="role-badge role-sub">SUBAGENT</span>`
          : "";
        node.labelEl.innerHTML = `
          <div class="world-bubble status-${this.escape(emp.status)}">${this.escape(bubbleText)}</div>
          <div class="world-tag">${rolePill}${this.escape(emp.name)} <span class="m-badge">${this.escape(badge)}</span></div>
        `;
      } else {
        if (node.empMesh) {
          node.group.remove(node.empMesh);
          node.empMesh = null;
        }
        node.empId = null;
        node.empStatus = "vacant";
        node.ring.visible = true;
        if (node.screenStatus !== "off") {
          node.screenStatus = "off";
          node.monitorMat.map?.dispose?.();
          node.monitorMat.map = makeScreenTexture(false, "#334155", "");
          node.monitorMat.needsUpdate = true;
        }
        node.labelEl.innerHTML = `<div class="world-tag vacant">+ ${this.escape(desk.label || "Wolne biurko")}</div>`;
      }
    }

    this.updateTeamLinks(state);

    for (const notice of state.fired_recent || []) {
      const key = `${notice.employee_id}:${notice.fired_at_ms}`;
      if (!this.seenFiredIds.has(key)) {
        this.seenFiredIds.add(key);
        this.spawnFiredWalkout(notice);
      }
    }
  }

  updateTeamLinks(state: CompanyState): void {
    const activeSet = new Set(["thinking", "coding", "terminal", "research"]);
    const leadsByConv = new Map<string, { desk_id: string; id: string }>();
    for (const emp of state.employees || []) {
      if (emp.team_role === "lead" && emp.team_lead_conv_id && activeSet.has(emp.status)) {
        leadsByConv.set(emp.team_lead_conv_id, emp);
      }
    }
    const pairs: Array<[{ desk_id: string; id: string }, { desk_id: string; active_conversation_id: string }]> = [];
    for (const emp of state.employees || []) {
      if (emp.team_role === "member" && emp.team_lead_conv_id && activeSet.has(emp.status)) {
        const lead = leadsByConv.get(emp.team_lead_conv_id);
        if (lead && lead.id !== emp.id) {
          pairs.push([lead, emp]);
        }
      }
    }
    const key = pairs.map(([l, m]) => `${l.desk_id}->${m.desk_id}:${m.active_conversation_id ? "1" : "0"}`).join("|");
    if (key === this.teamLinksKey) return;
    this.teamLinksKey = key;

    while (this.teamLinksGroup.children.length > 0) {
      const child = this.teamLinksGroup.children[0];
      if (child instanceof THREE.Line || child instanceof THREE.Mesh) {
        child.geometry.dispose();
        if (!Array.isArray(child.material)) {
          child.material.dispose();
        }
      }
      this.teamLinksGroup.remove(child);
    }
    this.teamLinkOrbs = [];

    for (const [lead, member] of pairs) {
      const ln = this.deskNodes.get(lead.desk_id);
      const mn = this.deskNodes.get(member.desk_id);
      if (!ln || !mn) continue;
      const start = new THREE.Vector3(ln.def.x, 1.55, ln.def.z);
      const end = new THREE.Vector3(mn.def.x, 1.55, mn.def.z);
      const mid = start.clone().lerp(end, 0.5);
      mid.y += 1.25;
      const curve = new THREE.QuadraticBezierCurve3(start, mid, end);
      const pts = curve.getPoints(28);
      const bound = !!member.active_conversation_id;
      const color = bound ? 0x10b981 : 0xeab308;
      const lineGeo = new THREE.BufferGeometry().setFromPoints(pts);
      const lineMat = new THREE.LineBasicMaterial({ color, transparent: true, opacity: bound ? 0.9 : 0.45 });
      const line = new THREE.Line(lineGeo, lineMat);
      this.teamLinksGroup.add(line);

      const orbGeo = new THREE.SphereGeometry(0.11, 10, 10);
      const orbMat = new THREE.MeshBasicMaterial({ color: bound ? 0x6ee7b7 : 0xfde047 });
      const orb = new THREE.Mesh(orbGeo, orbMat);
      this.teamLinksGroup.add(orb);
      this.teamLinkOrbs.push({ orb, curve, speed: bound ? 0.85 : 0.4, offset: this.teamLinkOrbs.length * 0.37 });
    }
  }

  spawnFiredWalkout(notice: FiredNotice): void {
    const deskNode = this.deskNodes.get(notice.desk_id);
    const startX = deskNode ? deskNode.def.x : 0;
    const startZ = deskNode ? deskNode.def.z : 0;
    const room = ROOM_BOUNDS.find((r) => r.id === notice.room_id) || ROOM_BOUNDS[1];

    const mesh = buildPersonMesh({ skinColor: notice.avatar_color, shirtColor: notice.shirt_color, isBoss: false });
    const box = new THREE.Mesh(
      new THREE.BoxGeometry(0.68, 0.44, 0.48),
      new THREE.MeshStandardMaterial({ color: 0xb07a45, roughness: 0.9 })
    );
    box.position.set(0, 1.05, 0.48);
    box.castShadow = true;
    mesh.add(box);
    mesh.userData.leftArm.rotation.x = -0.9;
    mesh.userData.rightArm.rotation.x = -0.9;

    mesh.position.set(startX, 0, startZ);
    this.scene.add(mesh);

    const labelEl = document.createElement("div");
    labelEl.className = "world-label";
    labelEl.innerHTML = `
      <div class="world-bubble status-firing">${this.escape(notice.farewell || "Wychodzę z pudłem...")}</div>
      <div class="world-tag">${this.escape(notice.name)} (zwolniony)</div>
    `;
    this.labelsLayer.appendChild(labelEl);

    const waypoints = [
      new THREE.Vector3(room.doorX, 0, room.doorZ),
      new THREE.Vector3(room.doorX, 0, 0),
      new THREE.Vector3(17.6, 0, 0),
      new THREE.Vector3(21.5, 0, 0),
    ];

    this.walkouts.push({ mesh, labelEl, waypoints, wpIndex: 0, speed: 3.1, phase: 0 });
  }

  escape(s: string): string {
    const map: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" };
    return String(s || "").replace(/[&<>"']/g, (ch) => map[ch] || ch);
  }

  releasePointer(): void {
    if (document.pointerLockElement) {
      document.exitPointerLock?.();
    }
  }

  setActiveTalkEmployee(empId: string | null): void {
    this.activeTalkEmpId = empId;
    if (empId) this.releasePointer();
  }

  toggleCameraMode(): CameraMode {
    const order: CameraMode[] = ["fpp", "tpp", "top"];
    const next = order[(order.indexOf(this.cameraMode) + 1) % order.length];
    this.cameraMode = next;
    this.bossMesh.visible = next !== "fpp";
    if (next !== "fpp") this.releasePointer();
    if (next === "fpp") {
      this.camera.fov = 66;
      this.camera.updateProjectionMatrix();
    } else {
      this.camera.fov = 52;
      this.camera.updateProjectionMatrix();
    }
    return this.cameraMode;
  }

  teleportBossToRoom(roomId: string): void {
    const r = ROOM_BOUNDS.find((x) => x.id === roomId);
    if (!r) return;
    this.bossWalkTarget = null;
    this.bossPos.set(r.doorX, 0, r.doorZ < 0 ? r.doorZ - 1.8 : r.doorZ + 1.8);
    this.cameraYaw = r.doorZ < 0 ? 0 : Math.PI;
    this.cameraPitch = -0.05;
  }

  drinkEspresso(): void {
    this.espressoBoostUntil = this.elapsed + 15;
  }

  canStandAt(x: number, z: number): boolean {
    if (x < -17.3 || x > 17.3 || z < -12.3 || z > 12.3) return false;
    for (const c of this.colliders) {
      if (x > c.x0 && x < c.x1 && z > c.z0 && z < c.z1) return false;
    }
    for (const node of this.deskNodes.values()) {
      const c = node.collider;
      if (c && x > c.x0 && x < c.x1 && z > c.z0 && z < c.z1) return false;
    }
    return true;
  }

  isTypingFocus(): boolean {
    const tag = document.activeElement?.tagName;
    return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
  }

  setupEvents(): void {
    window.addEventListener("resize", () => {
      this.camera.aspect = window.innerWidth / window.innerHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(window.innerWidth, window.innerHeight);
    });

    document.addEventListener("pointerlockchange", () => {
      const locked = document.pointerLockElement === this.renderer.domElement;
      this.callbacks.onPointerLockChanged?.(locked);
    });

    window.addEventListener("keydown", (e: KeyboardEvent) => {
      if (this.isTypingFocus()) return;
      const code = e.code;
      this.keys.add(code);
      if (code === "Tab") {
        e.preventDefault();
        const mode = this.toggleCameraMode();
        this.callbacks.onCameraChanged?.(mode);
      }
      if (code === "KeyE" && this.nearbyTarget) {
        e.preventDefault();
        this.triggerTarget(this.nearbyTarget);
      }
    });

    window.addEventListener("keyup", (e: KeyboardEvent) => {
      this.keys.delete(e.code);
    });

    this.renderer.domElement.addEventListener("mousedown", (e: MouseEvent) => {
      if (e.button !== 0) return;
      if (this.callbacks.isUiModalOpen?.()) return;

      if (this.cameraMode === "fpp") {
        if (document.pointerLockElement === this.renderer.domElement) {
          if (this.nearbyTarget) {
            this.triggerTarget(this.nearbyTarget);
          }
          return;
        }
        this.renderer.domElement.requestPointerLock?.();
      }

      this.isDragging = true;
      this.lastMouseX = e.clientX;
      this.lastMouseY = e.clientY;
      this.dragMoved = false;
    });

    window.addEventListener("mousemove", (e: MouseEvent) => {
      if (document.pointerLockElement === this.renderer.domElement && this.cameraMode === "fpp") {
        this.cameraYaw -= (e.movementX || 0) * 0.0024;
        this.cameraPitch = Math.max(-1.1, Math.min(1.1, this.cameraPitch - (e.movementY || 0) * 0.0022));
        return;
      }
      if (!this.isDragging) return;
      const dx = e.clientX - this.lastMouseX;
      const dy = e.clientY - this.lastMouseY;
      if (Math.abs(dx) > 2 || Math.abs(dy) > 2) this.dragMoved = true;
      this.lastMouseX = e.clientX;
      this.lastMouseY = e.clientY;
      this.cameraYaw -= dx * 0.0055;
      if (this.cameraMode === "fpp") {
        this.cameraPitch = Math.max(-1.1, Math.min(1.1, this.cameraPitch - dy * 0.0045));
      }
    });

    window.addEventListener("mouseup", (e: MouseEvent) => {
      const wasClick = this.isDragging && !this.dragMoved && e.target === this.renderer.domElement;
      this.isDragging = false;
      if (wasClick && this.floorMesh && this.cameraMode === "top") {
        const rect = this.renderer.domElement.getBoundingClientRect();
        this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
        this.raycaster.setFromCamera(this.pointer, this.camera);
        const hits = this.raycaster.intersectObject(this.floorMesh);
        if (hits.length > 0) {
          this.bossWalkTarget = new THREE.Vector3(hits[0].point.x, 0, hits[0].point.z);
        }
      }
    });
  }

  triggerTarget(t: InteractTarget): void {
    this.releasePointer();
    if (t.type === "employee") this.callbacks.onInteractEmployee(t.id);
    else if (t.type === "vacant") this.callbacks.onInteractVacantDesk(t.id);
    else if (t.type === "laptop") this.callbacks.onOpenLaptop();
    else if (t.type === "showroom") this.callbacks.onOpenShowroom();
    else if (t.type === "coffee") this.callbacks.onDrinkCoffee?.();
    else if (t.type === "exit") this.callbacks.onExitOffice?.();
  }

  projectToScreen(pos: THREE.Vector3): ScreenPoint | null {
    const v = pos.clone().project(this.camera);
    if (v.z > 1) return null;
    return {
      x: (v.x * 0.5 + 0.5) * window.innerWidth,
      y: (-v.y * 0.5 + 0.5) * window.innerHeight,
    };
  }

  updateBoss(dt: number): void {
    let moveX = 0;
    let moveZ = 0;
    if (!this.isTypingFocus() && !this.callbacks.isUiModalOpen?.()) {
      if (this.keys.has("KeyW") || this.keys.has("ArrowUp")) moveZ -= 1;
      if (this.keys.has("KeyS") || this.keys.has("ArrowDown")) moveZ += 1;
      if (this.keys.has("KeyA")) moveX -= 1;
      if (this.keys.has("KeyD")) moveX += 1;
      if (this.keys.has("ArrowLeft") || this.keys.has("KeyQ")) this.cameraYaw += 2.0 * dt;
      if (this.keys.has("ArrowRight") || this.keys.has("KeyR")) this.cameraYaw -= 2.0 * dt;
    }

    let moving = false;
    const baseSpeed = this.elapsed < this.espressoBoostUntil ? 8.4 : 6.2;

    if (moveX !== 0 || moveZ !== 0) {
      this.bossWalkTarget = null;
      const len = Math.hypot(moveX, moveZ);
      moveX /= len;
      moveZ /= len;
      const sin = Math.sin(this.cameraYaw);
      const cos = Math.cos(this.cameraYaw);
      const wx = moveX * cos + moveZ * sin;
      const wz = -moveX * sin + moveZ * cos;
      const nx = this.bossPos.x + wx * baseSpeed * dt;
      const nz = this.bossPos.z + wz * baseSpeed * dt;
      if (this.canStandAt(nx, this.bossPos.z)) this.bossPos.x = nx;
      if (this.canStandAt(this.bossPos.x, nz)) this.bossPos.z = nz;
      this.bossFacing = this.cameraMode === "fpp" ? this.cameraYaw : Math.atan2(wx, wz);
      moving = true;
    } else if (this.bossWalkTarget) {
      const dx = this.bossWalkTarget.x - this.bossPos.x;
      const dz = this.bossWalkTarget.z - this.bossPos.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 0.25) {
        const nx = this.bossPos.x + (dx / dist) * baseSpeed * dt;
        const nz = this.bossPos.z + (dz / dist) * baseSpeed * dt;
        if (this.canStandAt(nx, nz)) {
          this.bossPos.x = nx;
          this.bossPos.z = nz;
          this.bossFacing = Math.atan2(dx, dz);
          moving = true;
        } else {
          this.bossWalkTarget = null;
        }
      } else {
        this.bossWalkTarget = null;
      }
    }

    if (moving) {
      this.walkBobPhase += dt * 11.5;
    }

    this.bossMesh.position.copy(this.bossPos);
    this.bossMesh.rotation.y = this.bossFacing;
    const ud = this.bossMesh.userData;
    if (moving) {
      const s = Math.sin(this.elapsed * 12) * 0.55;
      ud.leftLeg.rotation.x = s;
      ud.rightLeg.rotation.x = -s;
      ud.leftArm.rotation.x = -s * 0.7;
      ud.rightArm.rotation.x = s * 0.7;
    } else {
      ud.leftLeg.rotation.x *= 0.8;
      ud.rightLeg.rotation.x *= 0.8;
      ud.leftArm.rotation.x *= 0.8;
      ud.rightArm.rotation.x *= 0.8;
    }
  }

  updateCamera(): void {
    if (this.cameraMode === "fpp") {
      const bob = Math.sin(this.walkBobPhase) * 0.032 * (this.keys.size > 0 ? 1 : 0);
      const eyeY = 1.7 + bob;
      this.camera.position.set(this.bossPos.x, eyeY, this.bossPos.z);
      const cosP = Math.cos(this.cameraPitch);
      const lookX = this.bossPos.x - Math.sin(this.cameraYaw) * cosP * 10;
      const lookY = eyeY + Math.sin(this.cameraPitch) * 10;
      const lookZ = this.bossPos.z - Math.cos(this.cameraYaw) * cosP * 10;
      this.camera.lookAt(lookX, lookY, lookZ);
    } else if (this.cameraMode === "tpp") {
      const dist = 6.8;
      const height = 4.6;
      const tx = this.bossPos.x + Math.sin(this.cameraYaw) * dist;
      const tz = this.bossPos.z + Math.cos(this.cameraYaw) * dist;
      this.camera.position.lerp(new THREE.Vector3(tx, height, tz), 0.14);
      this.camera.lookAt(this.bossPos.x, 1.45, this.bossPos.z);
    } else {
      const dist = 23.5;
      const height = 24.5;
      const tx = this.bossPos.x * 0.25 + Math.sin(this.cameraYaw) * dist * 0.4;
      const tz = this.bossPos.z * 0.25 + Math.cos(this.cameraYaw) * dist * 0.82;
      this.camera.position.lerp(new THREE.Vector3(tx, height, tz), 0.09);
      this.camera.lookAt(this.bossPos.x * 0.25, 0, this.bossPos.z * 0.25);
    }
  }

  scoreInteractionCandidate(tx: number, tz: number): number {
    const dx = tx - this.bossPos.x;
    const dz = tz - this.bossPos.z;
    const dist = Math.hypot(dx, dz);
    if (this.cameraMode !== "fpp") return dist < 3.3 ? dist : Infinity;
    if (dist > 4.2) return Infinity;
    if (dist < 1.3) return dist * 0.5;
    const fx = -Math.sin(this.cameraYaw);
    const fz = -Math.cos(this.cameraYaw);
    const dot = (dx / dist) * fx + (dz / dist) * fz;
    if (dot < 0.32) return Infinity;
    return dist * (1.35 - dot * 0.65);
  }

  updateEmployeesAndLabels(dt: number): void {
    // Blink server LEDs in Native Game Engine Studio
    for (const l of this.blinkingLeds) {
      const on = Math.sin(this.elapsed * 5.5 + l.phase) > -0.2;
      l.mat.color.setHex(on ? l.base : 0x0f172a);
    }

    // Animate glowing data orbs along active Lead <-> Subagent collaboration arcs
    for (const item of this.teamLinkOrbs) {
      const rawT = (this.elapsed * item.speed + item.offset) % 2.0;
      const t = rawT <= 1.0 ? rawT : 2.0 - rawT;
      item.orb.position.copy(item.curve.getPoint(t));
    }

    let bestTarget: InteractTarget | null = null;
    let bestScore = Infinity;

    for (const node of this.deskNodes.values()) {
      const score = this.scoreInteractionCandidate(node.def.x, node.def.z);
      if (score < bestScore) {
        bestScore = score;
        if (node.empId) {
          const emp = this.state?.employees?.find((e) => e.id === node.empId);
          bestTarget = { type: "employee", id: node.empId, label: `Porozmawiaj z ${emp?.name || "pracownikiem"}` };
        } else {
          bestTarget = { type: "vacant", id: node.def.id, label: `Zatrudnij przy ${node.def.label}` };
        }
      }

      if (node.empMesh) {
        const ud = node.empMesh.userData;
        const working = ["coding", "terminal", "thinking", "research"].includes(node.empStatus);
        if (this.activeTalkEmpId === node.empId) {
          const angleToBoss = Math.atan2(this.bossPos.x - node.def.x, this.bossPos.z - node.def.z);
          node.empMesh.rotation.y = angleToBoss - node.def.facing_y;
        } else {
          node.empMesh.rotation.y = 0;
        }
        if (working) {
          const bob = Math.sin(this.elapsed * 14 + node.def.x) * 0.14;
          ud.leftArm.rotation.x = -1.0 + bob;
          ud.rightArm.rotation.x = -1.0 - bob;
          ud.head.position.y = 1.66 + Math.sin(this.elapsed * 5 + node.def.z) * 0.03;
        } else {
          ud.leftArm.rotation.x = -0.35;
          ud.rightArm.rotation.x = -0.35;
          ud.head.position.y = 1.66 + Math.sin(this.elapsed * 2 + node.def.x) * 0.015;
        }
      }

      const anchor = new THREE.Vector3(node.def.x, node.empId ? 2.45 : 1.48, node.def.z);
      const p = this.projectToScreen(anchor);
      if (p) {
        node.labelEl.style.display = "block";
        node.labelEl.style.left = `${p.x}px`;
        node.labelEl.style.top = `${p.y}px`;
      } else {
        node.labelEl.style.display = "none";
      }
    }

    for (const hs of HOTSPOTS) {
      const score = this.scoreInteractionCandidate(hs.x, hs.z);
      if (score < bestScore) {
        bestScore = score;
        bestTarget = { type: hs.type, id: hs.id, label: hs.label };
      }
    }

    this.nearbyTarget = bestTarget;
    this.callbacks.onNearbyTarget?.(bestTarget);

    for (const rs of this.roomSignEls) {
      const p = this.projectToScreen(rs.pos);
      if (p) {
        rs.el.style.display = "block";
        rs.el.style.left = `${p.x}px`;
        rs.el.style.top = `${p.y}px`;
      } else {
        rs.el.style.display = "none";
      }
    }

    for (let i = this.walkouts.length - 1; i >= 0; i--) {
      const w = this.walkouts[i];
      const wp = w.waypoints[w.wpIndex];
      const dx = wp.x - w.mesh.position.x;
      const dz = wp.z - w.mesh.position.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 0.25) {
        w.wpIndex++;
        if (w.wpIndex >= w.waypoints.length) {
          this.scene.remove(w.mesh);
          w.labelEl.remove();
          this.walkouts.splice(i, 1);
          continue;
        }
      } else {
        w.mesh.position.x += (dx / dist) * w.speed * dt;
        w.mesh.position.z += (dz / dist) * w.speed * dt;
        w.mesh.rotation.y = Math.atan2(dx, dz);
        w.phase += dt * 10;
        const s = Math.sin(w.phase) * 0.45;
        w.mesh.userData.leftLeg.rotation.x = s;
        w.mesh.userData.rightLeg.rotation.x = -s;
      }
      const lp = this.projectToScreen(new THREE.Vector3(w.mesh.position.x, 2.5, w.mesh.position.z));
      if (lp) {
        w.labelEl.style.display = "block";
        w.labelEl.style.left = `${lp.x}px`;
        w.labelEl.style.top = `${lp.y}px`;
      } else {
        w.labelEl.style.display = "none";
      }
    }
  }

  animate(): void {
    requestAnimationFrame(() => this.animate());
    const dt = Math.min(this.clock.getDelta(), 0.05);
    this.elapsed += dt;
    this.updateBoss(dt);
    this.updateCamera();
    this.updateEmployeesAndLabels(dt);
    this.renderer.render(this.scene, this.camera);
  }
}
