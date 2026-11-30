// ─── THREE.JS SETUP ────────────────────────────────────────────

const container = document.getElementById("game");
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x02040f);
scene.fog = new THREE.Fog(0x02040f, 800, 2000);

const camera = new THREE.PerspectiveCamera(
  60,
  window.innerWidth / window.innerHeight,
  1,
  3000
);

// Mixed top/front view: angled perspective
camera.position.set(0, 900, 1100);
camera.lookAt(0, 0, 0);

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
container.appendChild(renderer.domElement);

// Lighting
const ambientLight = new THREE.AmbientLight(0xffffff, 0.4);
scene.add(ambientLight);

const pointLight = new THREE.PointLight(0x00f5ff, 1, 2000);
pointLight.position.set(0, 500, 0);
scene.add(pointLight);

const holeLight = new THREE.PointLight(0x8a2be2, 2, 800);
holeLight.position.set(0, 50, 0);
scene.add(holeLight);

// ─── ARENA DEFINITION ──────────────────────────────────────────

const ARENA = { rx: 680, rz: 380 }; // Ellipse in XZ plane
const CENTER = { x: 0, z: 0, death: 50 };
const ORB_COUNT = 12;

// ─── STATE ─────────────────────────────────────────────────────

const state = {
  running: false, score: 0, lives: 3, level: 1,
  timeLeft: 60, levelOrbs: 0, levelTarget: 8,
  levelBonus: 0, messageTimer: 0
};

let fx = defaultFx();

const player = { x: 0, z: 0, vx: 0, vz: 0, r: 16, invincible: 0 };
const hunter = { x: 0, z: 0, vx: 0, vz: 0, r: 15 };
const orbs = [];
const decoy = { x: 0, z: 0 };

const keys = new Set();
const joystick = {
  active: false, pointerId: null,
  baseX: 0, baseY: 0, knobX: 0, knobY: 0,
  dx: 0, dy: 0, radius: 65
};

let typed = "";
const secretTouch = { taps: [], last: 0 };

// ─── CHEAT CODES ───────────────────────────────────────────────

const CHEAT_CODES = [
  "nova","freeze","snail","calm","exile","shrinkhunter","confuse",
  "mirror","trap","swap","drain","solar","blind","fear",
  "turbo","rocket","flash","drift","anchor","glide","brake",
  "boost","blink","warp","tiny","giant",
  "feather","space","heavy","repel","surge","void","orbit",
  "stable","antigrav","pull",
  "clockstop","halfclock","rewind","future","eternity","moment",
  "era","zen","quicktime","overtime",
  "haste","bounty","skip","warpone","warpfive","warpten",
  "warpfifteen","warptwenty","warpthirty","warphundred",
  "life","twin","tax","medic","resurrect","tank",
  "rich","jackpot","gamble","interest","goldrush","lucky",
  "double","triple","combo","fortune","payday","dividend",
  "orbplus","orbstorm","orbquake","magnet","supermagnet",
  "scatter","collect","shuffleorbs","burst","ring","vortex","harvest",
  "heal","home","shield","safe","immortal","phantom","ghost",
  "decoy","pulse","cocoon",
  "chaos","mystery","omega","madness","godmode"
];

const SORTED_CODES = [...CHEAT_CODES].sort((a, b) => b.length - a.length);

const POSITIVE_POOL = [
  "nova","freeze","turbo","feather","rewind","rich","magnet",
  "life","orbstorm","clockstop","safe","goldrush","future",
  "rocket","supermagnet","heal","lucky","moment","anchor",
  "pulse","calm","home","shield","tiny"
];

function defaultFx() {
  return {
    freezeHunter: 0, slowHunter: 0, calmHunter: 0,
    shrinkHunter: 0, confuseHunter: 0, mirrorHunter: 0,
    trapHunter: 0, drainFactor: 1, solarStun: 0,
    blindHunter: 0, fearHunter: 0, dangerSpeed: 0,
    turbo: 0, rocket: 0, flash: 0, drift: 0,
    anchor: 0, glide: 0, boostFactor: 1,
    tiny: 0, giant: 0,
    feather: 0, zeroGravity: 0, heavy: 0, repel: 0,
    surge: 0, voidShrink: 0, orbitBoost: 0,
    stable: 0, antigrav: 0, pullBoost: 0,
    clockstop: 0, halfclock: 0, quicktime: 0,
    zen: 0, overtime: 0,
    interest: 0, goldrush: 0, lucky: 0,
    double: 0, triple: 0,
    comboLeft: 0, comboNext: 0,
    payday: 0, dividendUsed: false,
    magnet: 0, supermagnet: 0, vortex: 0,
    shieldHit: false, invincible: 0, phantom: 0,
    ghost: 0, decoyActive: 0,
    cocoon: 0, cocoonBurst: 0,
    scoreAccum: 0
  };
}

// ─── ELLIPSE MATH (XZ PLANE) ───────────────────────────────────

function ellipseValue(x, z) {
  return (x * x) / (ARENA.rx * ARENA.rx) + (z * z) / (ARENA.rz * ARENA.rz);
}

function isInsideEllipse(x, z) {
  return ellipseValue(x, z) <= 1;
}

function ellipseNormal(x, z) {
  const dx = x / (ARENA.rx * ARENA.rx);
  const dz = z / (ARENA.rz * ARENA.rz);
  const len = Math.hypot(dx, dz);
  if (len < 0.0001) return { x: 0, z: -1 };
  return { x: dx / len, z: dz / len };
}

function clampToEllipse(x, z, inset) {
  const ev = ellipseValue(x, z);
  const limit = Math.max(0.001, 1 - inset);
  if (ev <= limit) return { x, z, hit: false };
  const scale = Math.sqrt(limit / ev);
  return { x: x * scale, z: z * scale, hit: true };
}

function reflectOffEllipse(vx, vz, x, z, restitution) {
  const n = ellipseNormal(x, z);
  const dot = vx * n.x + vz * n.z;
  if (dot >= 0) return { x: vx, z: vz };
  return {
    x: vx - (1 + restitution) * dot * n.x,
    z: vz - (1 + restitution) * dot * n.z
  };
}

function randomEllipsePos(edgeInset, centerMin) {
  for (let i = 0; i < 100; i++) {
    const angle = Math.random() * Math.PI * 2;
    const r = Math.sqrt(Math.random()) * (1 - edgeInset);
    const x = Math.cos(angle) * r * ARENA.rx;
    const z = Math.sin(angle) * r * ARENA.rz;
    const dCenter = Math.hypot(x, z);
    if (dCenter > centerMin && isInsideEllipse(x, z)) {
      return { x, z };
    }
  }
  return { x: ARENA.rx * 0.5, z: 0 };
}

function rand(min, max) { return Math.random() * (max - min) + min; }
function clamp(v, min, max) { return Math.max(min, Math.min(max, v)); }

// ─── 3D OBJECTS ────────────────────────────────────────────────

// Arena floor (ellipse)
const arenaGeometry = new THREE.CircleGeometry(1, 64);
arenaGeometry.scale(ARENA.rx, ARENA.rz, 1);
arenaGeometry.rotateX(-Math.PI / 2);
const arenaMaterial = new THREE.MeshStandardMaterial({
  color: 0x030814,
  emissive: 0x001122,
  roughness: 0.8,
  metalness: 0.2,
  transparent: true,
  opacity: 0.9
});
const arenaMesh = new THREE.Mesh(arenaGeometry, arenaMaterial);
scene.add(arenaMesh);

// Arena border ring
const borderPoints = [];
for (let i = 0; i <= 64; i++) {
  const angle = (i / 64) * Math.PI * 2;
  borderPoints.push(new THREE.Vector3(
    Math.cos(angle) * ARENA.rx,
    2,
    Math.sin(angle) * ARENA.rz
  ));
}
const borderGeometry = new THREE.BufferGeometry().setFromPoints(borderPoints);
const borderMaterial = new THREE.LineBasicMaterial({ color: 0x00f5ff, linewidth: 3 });
const borderLine = new THREE.LineLoop(borderGeometry, borderMaterial);
scene.add(borderLine);

// Grid lines
const gridGroup = new THREE.Group();
for (let i = -8; i <= 8; i++) {
  const points = [];
  const x = i * 80;
  for (let j = -10; j <= 10; j++) {
    const z = j * 40;
    if (isInsideEllipse(x, z)) {
      points.push(new THREE.Vector3(x, 1, z));
    }
  }
  if (points.length > 1) {
    const geo = new THREE.BufferGeometry().setFromPoints(points);
    const mat = new THREE.LineBasicMaterial({ color: 0x00f5ff, transparent: true, opacity: 0.08 });
    gridGroup.add(new THREE.Line(geo, mat));
  }
}
scene.add(gridGroup);

// Black hole
const holeGeometry = new THREE.SphereGeometry(CENTER.death, 32, 32);
const holeMaterial = new THREE.MeshBasicMaterial({ color: 0x000000 });
const holeMesh = new THREE.Mesh(holeGeometry, holeMaterial);
holeMesh.position.set(0, 20, 0);
scene.add(holeMesh);

// Accretion disk
const diskGeometry = new THREE.RingGeometry(CENTER.death + 10, CENTER.death + 150, 64);
diskGeometry.rotateX(-Math.PI / 2);
const diskMaterial = new THREE.MeshBasicMaterial({
  color: 0x8a2be2,
  transparent: true,
  opacity: 0.3,
  side: THREE.DoubleSide
});
const diskMesh = new THREE.Mesh(diskGeometry, diskMaterial);
diskMesh.position.y = 15;
scene.add(diskMesh);

// Player
const playerGeometry = new THREE.SphereGeometry(player.r, 16, 16);
const playerMaterial = new THREE.MeshStandardMaterial({
  color: 0x00f5ff,
  emissive: 0x00f5ff,
  emissiveIntensity: 0.5
});
const playerMesh = new THREE.Mesh(playerGeometry, playerMaterial);
playerMesh.position.y = 20;
scene.add(playerMesh);

// Hunter
const hunterGeometry = new THREE.SphereGeometry(hunter.r, 16, 16);
const hunterMaterial = new THREE.MeshStandardMaterial({
  color: 0xff3b3b,
  emissive: 0xff3b3b,
  emissiveIntensity: 0.5
});
const hunterMesh = new THREE.Mesh(hunterGeometry, hunterMaterial);
hunterMesh.position.y = 20;
scene.add(hunterMesh);

// Decoy
const decoyGeometry = new THREE.SphereGeometry(14, 16, 16);
const decoyMaterial = new THREE.MeshStandardMaterial({
  color: 0x00f5ff,
  emissive: 0x00f5ff,
  emissiveIntensity: 0.3,
  transparent: true,
  opacity: 0.5
});
const decoyMesh = new THREE.Mesh(decoyGeometry, decoyMaterial);
decoyMesh.position.y = 20;
decoyMesh.visible = false;
scene.add(decoyMesh);

// Stars background
const starGeometry = new THREE.BufferGeometry();
const starPositions = [];
for (let i = 0; i < 500; i++) {
  starPositions.push(
    rand(-1500, 1500),
    rand(200, 1500),
    rand(-1500, 1500)
  );
}
starGeometry.setAttribute('position', new THREE.Float32BufferAttribute(starPositions, 3));
const starMaterial = new THREE.PointsMaterial({ color: 0xffffff, size: 2, transparent: true, opacity: 0.6 });
const stars = new THREE.Points(starGeometry, starMaterial);
scene.add(stars);

// Orb pool
const orbMeshes = [];

function createOrbMesh(hue) {
  const geo = new THREE.SphereGeometry(8, 12, 12);
  const color = new THREE.Color(`hsl(${hue}, 100%, 72%)`);
  const mat = new THREE.MeshStandardMaterial({
    color: color,
    emissive: color,
    emissiveIntensity: 0.6
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = 15;
  scene.add(mesh);
  return mesh;
}

// ─── DOM REFERENCES ────────────────────────────────────────────

const menu = document.getElementById("menu");
const hud = document.getElementById("hud");
const gameOverScreen = document.getElementById("gameOver");
const startBtn = document.getElementById("startBtn");
const restartBtn = document.getElementById("restartBtn");
const scoreEl = document.getElementById("score");
const livesEl = document.getElementById("lives");
const levelEl = document.getElementById("level");
const timeEl = document.getElementById("time");
const goalEl = document.getElementById("goal");
const finalScoreEl = document.getElementById("finalScore");
const finalLevelEl = document.getElementById("finalLevel");
const gameOverReasonEl = document.getElementById("gameOverReason");
const messageEl = document.getElementById("message");

// ─── RESIZE & INPUT ────────────────────────────────────────────

function resize() {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
}
window.addEventListener("resize", resize);

startBtn.addEventListener("click", () => {
  try { startGame(); } catch(e) { alert("Error: " + e.message); console.error(e); }
});
restartBtn.addEventListener("click", () => {
  try { startGame(); } catch(e) { alert("Error: " + e.message); console.error(e); }
});

const preventedKeys = ["ArrowUp","ArrowDown","ArrowLeft","ArrowRight","Space"];

window.addEventListener("keydown", (e) => {
  if (preventedKeys.includes(e.code)) e.preventDefault();
  if (!e.repeat) {
    if ((e.code === "Enter" || e.code === "Space") && !state.running) {
      try { startGame(); } catch(err) { console.error(err); }
    }
    if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      typed += e.key.toLowerCase();
      typed = typed.slice(-14);
      checkTypedCheat();
    }
  }
  keys.add(e.code);
});

window.addEventListener("keyup", (e) => keys.delete(e.code));

window.addEventListener("blur", () => {
  keys.clear();
  joystick.active = false;
  joystick.dx = 0;
  joystick.dy = 0;
});

renderer.domElement.addEventListener("pointerdown", (e) => {
  e.preventDefault();
  if (handleSecretTouch(e.clientX, e.clientY)) return;
  joystick.active = true;
  joystick.pointerId = e.pointerId;
  joystick.baseX = e.clientX;
  joystick.baseY = e.clientY;
  joystick.knobX = e.clientX;
  joystick.knobY = e.clientY;
  updateJoystick();
  renderer.domElement.setPointerCapture(e.pointerId);
});

renderer.domElement.addEventListener("pointermove", (e) => {
  if (!joystick.active || e.pointerId !== joystick.pointerId) return;
  joystick.knobX = e.clientX;
  joystick.knobY = e.clientY;
  updateJoystick();
});

renderer.domElement.addEventListener("pointerup", endPointer);
renderer.domElement.addEventListener("pointercancel", endPointer);

function endPointer(e) {
  if (!joystick.active || e.pointerId !== joystick.pointerId) return;
  joystick.active = false;
  joystick.dx = 0;
  joystick.dy = 0;
}

function updateJoystick() {
  let dx = joystick.knobX - joystick.baseX;
  let dy = joystick.knobY - joystick.baseY;
  const len = Math.hypot(dx, dy);
  const max = joystick.radius;
  if (len > max) { dx = (dx / len) * max; dy = (dy / len) * max; }
  joystick.knobX = joystick.baseX + dx;
  joystick.knobY = joystick.baseY + dy;
  joystick.dx = dx / max;
  joystick.dy = dy / max;
}

function handleSecretTouch(x, y) {
  const margin = 70;
  let zone = null;
  if (x < margin && y < margin) zone = "L";
  else if (x > window.innerWidth - margin && y < margin) zone = "R";
  else { secretTouch.taps = []; return false; }
  const now = Date.now();
  if (now - secretTouch.last > 1500) secretTouch.taps = [];
  secretTouch.last = now;
  secretTouch.taps.push(zone);
  if (secretTouch.taps.length > 6) secretTouch.taps.shift();
  if (secretTouch.taps.join("") === "LLLRRR") {
    secretTouch.taps = [];
    const code = window.prompt("Secret code:");
    if (code) activateCheat(code);
    return true;
  }
  return false;
}

function checkTypedCheat() {
  for (const code of SORTED_CODES) {
    if (typed.endsWith(code)) {
      activateCheat(code);
      typed = "";
      return;
    }
  }
}

// ─── SCORE & PROGRESS ──────────────────────────────────────────

function scoreMultiplier() {
  let m = 1;
  if (fx.double > 0) m *= 2;
  if (fx.triple > 0) m *= 3;
  return m;
}

function addScore(amount) {
  state.score += Math.floor(amount * scoreMultiplier());
  updateHUD();
}

function addProgress(amount) {
  state.levelOrbs += amount;
  updateHUD();
  if (state.levelOrbs >= state.levelTarget) { completeLevel(); return true; }
  return false;
}

function checkLevelComplete() {
  if (state.levelOrbs >= state.levelTarget) completeLevel();
}

// ─── ORB MANAGEMENT ────────────────────────────────────────────

function randomOrbPosition() {
  return randomEllipsePos(0.08, 180);
}

function spawnOrb() {
  const p = randomOrbPosition();
  const hue = Math.floor(Math.random() * 360);
  const mesh = createOrbMesh(hue);
  mesh.position.set(p.x, 15, p.z);
  orbs.push({
    id: Math.random().toString(36).slice(2),
    x: p.x, z: p.z, r: 8, hue, mesh
  });
}

function removeOrb(index) {
  const orb = orbs[index];
  scene.remove(orb.mesh);
  orb.mesh.geometry.dispose();
  orb.mesh.material.dispose();
  orbs.splice(index, 1);
}

function clearOrbs() {
  for (let i = orbs.length - 1; i >= 0; i--) {
    removeOrb(i);
  }
}

function shuffleOrbs() {
  for (const orb of orbs) {
    const p = randomOrbPosition();
    orb.x = p.x; orb.z = p.z;
    orb.mesh.position.set(p.x, 15, p.z);
  }
}

function scatterOrbs() {
  for (const orb of orbs) {
    let dx = orb.x - player.x, dz = orb.z - player.z;
    const d = Math.hypot(dx, dz) || 1;
    orb.x += (dx / d) * 250;
    orb.z += (dz / d) * 250;
    const clamped = clampToEllipse(orb.x, orb.z, 0.08);
    orb.x = clamped.x; orb.z = clamped.z;
    if (Math.hypot(orb.x, orb.z) < 180) {
      const p = randomOrbPosition();
      orb.x = p.x; orb.z = p.z;
    }
    orb.mesh.position.set(orb.x, 15, orb.z);
  }
}

function spawnOrbRing() {
  const count = 8;
  const radius = 280;
  for (let i = 0; i < count; i++) {
    const angle = (Math.PI * 2 * i) / count;
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius;
    const clamped = clampToEllipse(x, z, 0.05);
    const hue = Math.floor(360 * i / count);
    const mesh = createOrbMesh(hue);
    mesh.position.set(clamped.x, 15, clamped.z);
    orbs.push({
      id: Math.random().toString(36).slice(2),
      x: clamped.x, z: clamped.z, r: 8, hue, mesh
    });
  }
}

function collectNearestOrb() {
  if (orbs.length === 0) return null;
  let ni = -1, nd = Infinity;
  for (let i = 0; i < orbs.length; i++) {
    const d = Math.hypot(player.x - orbs[i].x, player.z - orbs[i].z);
    if (d < nd) { nd = d; ni = i; }
  }
  if (ni === -1) return null;
  return collectOrbAt(ni);
}

function harvestOrbs(radius) {
  let count = 0;
  for (let i = orbs.length - 1; i >= 0; i--) {
    const d = Math.hypot(player.x - orbs[i].x, player.z - orbs[i].z);
    if (d < radius) {
      collectOrbAt(i);
      count++;
      if (!state.running) return;
    }
  }
  if (count === 0) showMessage("No orbs in range");
  else showMessage(`Harvested ${count} orbs`);
}

function collectOrbAt(index) {
  const orbScore = fx.goldrush > 0 ? 20 : 10;
  const orbProgress = fx.lucky > 0 ? 2 : 1;

  removeOrb(index);
  addScore(orbScore);

  if (fx.comboLeft > 0) {
    addScore(fx.comboNext * 10);
    fx.comboNext++;
    fx.comboLeft--;
  }

  if (fx.overtime > 0) {
    state.timeLeft = Math.min(999, state.timeLeft + 3);
  }

  state.levelOrbs += orbProgress;
  updateHUD();
  if (state.levelOrbs >= state.levelTarget) { completeLevel(); return true; }
  spawnOrb();
  return false;
}

// ─── LEVEL MANAGEMENT ──────────────────────────────────────────

function getLevelConfig(level) {
  return {
    time: Math.max(20, 65 - level * 4),
    target: Math.min(25, 6 + level * 2),
    gravity: 430 + level * 65,
    hunterSpeed: 125 + level * 20,
    hunterAccel: 330 + level * 25
  };
}

function startGame() { resetGame(); }

function resetGame() {
  state.running = true;
  state.score = 0; state.lives = 3; state.level = 1;
  state.levelBonus = 0; state.messageTimer = 0;
  fx = defaultFx();
  menu.classList.add("hidden");
  gameOverScreen.classList.add("hidden");
  hud.classList.remove("hidden");
  startLevel();
}

function startLevel(messageOverride) {
  const config = getLevelConfig(state.level);
  state.timeLeft = config.time;
  state.levelOrbs = 0;
  state.levelTarget = config.target;
  state.levelBonus = 0;

  clearOrbs();
  for (let i = 0; i < ORB_COUNT; i++) spawnOrb();

  resetPlayer();
  resetHunter();

  fx.drainFactor = 1;
  fx.boostFactor = 1;

  updateHUD();

  const message = messageOverride ||
    `Level ${state.level}: Collect ${state.levelTarget} orbs in ${Math.ceil(state.timeLeft)}s.`;
  showMessage(message, 3.5);
}

function completeLevel() {
  const timeBonus = Math.max(0, Math.floor(state.timeLeft)) * 5;
  const total = timeBonus + state.levelBonus;
  state.score += total;
  const done = state.level;
  state.level++;

  let bonusLife = "";
  if (state.level % 3 === 0 && state.lives < 6) {
    state.lives++;
    bonusLife = " Bonus life!";
  }

  const config = getLevelConfig(state.level);
  const msg = `Level ${done} complete! Bonus +${total}.${bonusLife} ` +
    `Level ${state.level}: Collect ${config.target} orbs in ${Math.ceil(config.time)}s.`;
  startLevel(msg);
}

function resetPlayer() {
  const pos = randomEllipsePos(0.15, 200);
  player.x = pos.x; player.z = pos.z;
  player.vx = 0; player.vz = 0; player.r = 16;
  player.invincible = 2;
}

function resetHunter() {
  for (let i = 0; i < 30; i++) {
    const p = randomEllipsePos(0.15, 200);
    if (Math.hypot(p.x - player.x, p.z - player.z) > 300) {
      hunter.x = p.x; hunter.z = p.z;
      hunter.vx = 0; hunter.vz = 0; hunter.r = 15;
      return;
    }
  }
  const fallback = randomEllipsePos(0.15, 200);
  hunter.x = fallback.x; hunter.z = fallback.z;
  hunter.vx = 0; hunter.vz = 0; hunter.r = 15;
}

function randomSafePosition() {
  for (let i = 0; i < 40; i++) {
    const p = randomEllipsePos(0.1, 220);
    if (Math.hypot(p.x - hunter.x, p.z - hunter.z) > 200) return p;
  }
  return randomEllipsePos(0.15, 200);
}

// ─── HUD & MESSAGES ────────────────────────────────────────────

function showMessage(text, time = 2.6) {
  messageEl.textContent = text;
  messageEl.classList.remove("hidden");
  state.messageTimer = time;
}

function updateHUD() {
  scoreEl.textContent = Math.floor(state.score);
  livesEl.textContent = state.lives <= 6
    ? ("❤".repeat(Math.max(0, state.lives)) || "0")
    : `x${state.lives}`;
  levelEl.textContent = state.level;
  timeEl.textContent = Math.max(0, Math.ceil(state.timeLeft));
  goalEl.textContent = `${state.levelOrbs}/${state.levelTarget}`;
}

function isProtected() {
  return player.invincible > 0 || fx.invincible > 0 || fx.phantom > 0;
}

function loseLife(reason) {
  if (fx.shieldHit) {
    fx.shieldHit = false;
    showMessage("Shield blocked hit");
    player.invincible = Math.max(player.invincible, 1);
    resetHunter();
    return;
  }
  if (isProtected()) {
    showMessage("Protected");
    resetPlayer(); resetHunter();
    return;
  }
  state.lives--;
  updateHUD();
  if (state.lives <= 0) gameOver(reason);
  else {
    showMessage(`${reason}. Lives: ${state.lives}`);
    resetPlayer(); resetHunter();
  }
}

function gameOver(reason) {
  state.running = false;
  finalScoreEl.textContent = Math.floor(state.score);
  finalLevelEl.textContent = state.level;
  gameOverReasonEl.textContent = reason;
  gameOverScreen.classList.remove("hidden");
  hud.classList.add("hidden");
}

// ─── FX UPDATE ─────────────────────────────────────────────────

function updateFx(dt) {
  let scoreRate = 0;
  if (fx.interest > 0) scoreRate += 5;
  if (fx.heavy > 0) scoreRate += 2;
  if (fx.payday > 0) scoreRate += 30;
  if (scoreRate > 0) {
    fx.scoreAccum += scoreRate * scoreMultiplier() * dt;
    if (fx.scoreAccum >= 1) {
      const add = Math.floor(fx.scoreAccum);
      fx.scoreAccum -= add;
      state.score += add;
    }
  }

  if (fx.cocoon > 0) {
    fx.cocoon -= dt;
    if (fx.cocoon <= 0) {
      fx.cocoonBurst = 3;
      fx.invincible = Math.max(fx.invincible, 3);
      showMessage("Cocoon burst! Invincible 3s");
    }
  }

  for (const key of Object.keys(fx)) {
    if (key === "scoreAccum" || key === "drainFactor" || key === "boostFactor" ||
        key === "shieldHit" || key === "dividendUsed" || key === "comboNext" ||
        key === "comboLeft" || key === "cocoon") continue;
    if (typeof fx[key] === "number" && fx[key] > 0) {
      fx[key] = Math.max(0, fx[key] - dt);
    }
  }
}

// ─── MAIN UPDATE LOOP ─────────────────────────────────────────

function update(dt) {
  updateFx(dt);

  let timeRate = 1;
  if (fx.clockstop > 0) timeRate = 0;
  else if (fx.quicktime > 0) timeRate = 0.3;
  else if (fx.halfclock > 0) timeRate = 0.5;
  state.timeLeft -= dt * timeRate;

  if (state.messageTimer > 0) {
    state.messageTimer -= dt;
    if (state.messageTimer <= 0) messageEl.classList.add("hidden");
  }

  if (state.timeLeft <= 0) {
    state.timeLeft = 0;
    updateHUD();
    gameOver("Time's up");
    return;
  }

  updatePlayer(dt);
  if (!state.running) return;
  updateHunter(dt);
  if (!state.running) return;
  updateOrbs(dt);
  updateHUD();
}

// ─── PLAYER PHYSICS WITH INVERSE-SQUARE GRAVITY ───────────────

function updatePlayer(dt) {
  if (fx.cocoon > 0) {
    player.vx = 0; player.vz = 0;
    return;
  }

  let dx = 0, dz = 0;
  if (keys.has("ArrowLeft") || keys.has("KeyA")) dx -= 1;
  if (keys.has("ArrowRight") || keys.has("KeyD")) dx += 1;
  if (keys.has("ArrowUp") || keys.has("KeyW")) dz -= 1;
  if (keys.has("ArrowDown") || keys.has("KeyS")) dz += 1;
  if (joystick.active) { dx += joystick.dx; dz += joystick.dy; }
  const len = Math.hypot(dx, dz);
  if (len > 1) { dx /= len; dz /= len; }

  let acceleration = 1250 * fx.boostFactor;
  if (fx.turbo > 0) acceleration *= 1.8;
  if (fx.rocket > 0) acceleration *= 3;
  if (fx.flash > 0) acceleration *= 5;
  if (fx.cocoonBurst > 0) acceleration *= 2;

  player.vx += dx * acceleration * dt;
  player.vz += dz * acceleration * dt;

  const toCenterX = -player.x;
  const toCenterZ = -player.z;
  const centerDistance = Math.hypot(toCenterX, toCenterZ) || 1;

  const radX = toCenterX / centerDistance;
  const radZ = toCenterZ / centerDistance;
  const tanX = -radZ;
  const tanZ = radX;

  const vRadial = player.vx * radX + player.vz * radZ;
  const vTangential = player.vx * tanX + player.vz * tanZ;

  const config = getLevelConfig(state.level);

  // INVERSE-SQUARE GRAVITY: stronger near hole
  const minDist = 60;
  const effectiveDist = Math.max(centerDistance, minDist);
  const gravityScale = Math.pow(300 / effectiveDist, 2);
  const cappedScale = Math.min(gravityScale, 8);

  let gravityPower = cappedScale;
  if (fx.zeroGravity > 0) gravityPower = 0;
  else if (fx.feather > 0) gravityPower *= 0.35;
  else if (fx.heavy > 0) gravityPower *= 2;
  else if (fx.repel > 0) gravityPower *= -0.8;
  else if (fx.antigrav > 0) gravityPower *= -0.3;
  else if (fx.stable > 0) gravityPower *= 0.5;
  else if (fx.pullBoost > 0) gravityPower *= 1.5;

  if (fx.surge > 0) {
    gravityPower *= 0.5 + Math.sin(performance.now() / 300) * 0.8;
  }
  if (fx.zen > 0) gravityPower *= 0.7;

  const pullStrength = config.gravity * gravityPower;
  player.vx += radX * pullStrength * dt;
  player.vz += radZ * pullStrength * dt;

  // Angular momentum assist
  const orbitalRange = 480;
  if (centerDistance < orbitalRange && fx.stable <= 0) {
    const proximity = 1 - centerDistance / orbitalRange;
    let tangentialForce = 200 * proximity;
    if (vRadial > 0) tangentialForce += 160 * proximity * Math.min(1, vRadial / 250);
    tangentialForce += Math.abs(vTangential) * proximity * 0.45;
    if (fx.orbitBoost > 0) tangentialForce *= 2;
    let rotDir = Math.abs(vTangential) > 2 ? (vTangential > 0 ? 1 : -1) : 1;
    if (vRadial < 0) tangentialForce *= 0.55;
    player.vx += tanX * tangentialForce * rotDir * dt;
    player.vz += tanZ * tangentialForce * rotDir * dt;
  }

  let friction = 3.5;
  if (fx.drift > 0) friction = 1.0;
  if (fx.anchor > 0) friction = 6.5;
  if (fx.glide > 0) friction = 0;
  const damping = Math.max(0, 1 - friction * dt);
  player.vx *= damping;
  player.vz *= damping;

  player.x += player.vx * dt;
  player.z += player.vz * dt;

  player.r = 16;
  if (fx.tiny > 0) player.r *= 0.55;
  if (fx.giant > 0) player.r *= 1.5;

  const inset = player.r / Math.min(ARENA.rx, ARENA.rz);
  const boundary = clampToEllipse(player.x, player.z, inset);
  if (boundary.hit) {
    player.x = boundary.x; player.z = boundary.z;
    const reflected = reflectOffEllipse(player.vx, player.vz, player.x, player.z, 0.55);
    player.vx = reflected.x; player.vz = reflected.z;
  }

  player.invincible = Math.max(0, player.invincible - dt);

  let deathRadius = CENTER.death;
  if (fx.voidShrink > 0) deathRadius *= 0.5;
  const holeDistance = Math.hypot(player.x, player.z);
  if (holeDistance < deathRadius + player.r * 0.25) {
    if (isProtected() || fx.shieldHit) {
      if (fx.shieldHit) { fx.shieldHit = false; showMessage("Shield blocked hole"); }
      else showMessage("Protected from hole");
      resetPlayer();
    } else {
      loseLife("The singularity consumed you");
    }
  }

  // Update 3D position
  playerMesh.position.set(player.x, 20, player.z);
  playerMesh.scale.setScalar(player.r / 16);
}

// ─── HUNTER PHYSICS ────────────────────────────────────────────

function updateHunter(dt) {
  if (fx.solarStun > 0 || fx.freezeHunter > 0) {
    hunter.vx = 0; hunter.vz = 0;
    hunter.r = fx.shrinkHunter > 0 ? 8 : 15;
    hunterMesh.position.set(hunter.x, 20, hunter.z);
    hunterMesh.scale.setScalar(hunter.r / 15);
    return;
  }

  hunter.r = fx.shrinkHunter > 0 ? 8 : 15;

  const config = getLevelConfig(state.level);
  let targetX, targetZ;

  if (fx.decoyActive > 0) {
    targetX = decoy.x; targetZ = decoy.z;
  } else if (fx.mirrorHunter > 0 || fx.fearHunter > 0) {
    targetX = hunter.x + (hunter.x - player.x);
    targetZ = hunter.z + (hunter.z - player.z);
  } else if (fx.trapHunter > 0) {
    targetX = 0; targetZ = 0;
  } else {
    targetX = player.x; targetZ = player.z;
  }

  const dx = targetX - hunter.x;
  const dz = targetZ - hunter.z;
  const d = Math.hypot(dx, dz) || 1;

  let targetSpeed = config.hunterSpeed + Math.min(120, state.score * 0.03);
  targetSpeed *= fx.drainFactor;
  if (fx.slowHunter > 0) targetSpeed *= 0.25;
  if (fx.calmHunter > 0) targetSpeed *= 0.6;
  if (fx.dangerSpeed > 0) targetSpeed *= 1.45;
  if (fx.zen > 0) targetSpeed *= 0.5;
  if (fx.fearHunter > 0) targetSpeed *= 1.6;
  if (fx.blindHunter > 0) targetSpeed *= 0.4;

  const accel = config.hunterAccel;

  if (fx.confuseHunter > 0 || fx.blindHunter > 0 || fx.ghost > 0) {
    hunter.vx += rand(-450, 450) * dt;
    hunter.vz += rand(-450, 450) * dt;
  } else {
    hunter.vx += (dx / d) * accel * dt;
    hunter.vz += (dz / d) * accel * dt;
  }

  const dampH = Math.max(0, 1 - 2.6 * dt);
  hunter.vx *= dampH;
  hunter.vz *= dampH;

  const speed = Math.hypot(hunter.vx, hunter.vz);
  if (speed > targetSpeed) {
    hunter.vx = (hunter.vx / speed) * targetSpeed;
    hunter.vz = (hunter.vz / speed) * targetSpeed;
  }

  hunter.x += hunter.vx * dt;
  hunter.z += hunter.vz * dt;

  const hInset = hunter.r / Math.min(ARENA.rx, ARENA.rz);
  const hBound = clampToEllipse(hunter.x, hunter.z, hInset);
  if (hBound.hit) {
    hunter.x = hBound.x; hunter.z = hBound.z;
    const ref = reflectOffEllipse(hunter.vx, hunter.vz, hunter.x, hunter.z, 0.8);
    hunter.vx = ref.x; hunter.vz = ref.z;
  }

  let deathRadius = CENTER.death;
  if (fx.voidShrink > 0) deathRadius *= 0.5;
  const holeDist = Math.hypot(hunter.x, hunter.z);
  if (holeDist < deathRadius + hunter.r * 0.4) {
    addScore(15);
    showMessage("Hunter consumed +15");
    resetHunter();
    return;
  }

  const hitDist = Math.hypot(player.x - hunter.x, player.z - hunter.z);
  if (hitDist < player.r + hunter.r && player.invincible <= 0) {
    if (fx.phantom > 0) return;
    if (fx.shieldHit) {
      fx.shieldHit = false;
      showMessage("Shield blocked hunter");
      player.invincible = Math.max(player.invincible, 1);
      resetHunter();
      return;
    }
    if (fx.invincible > 0) {
      resetHunter();
      showMessage("Protected");
      return;
    }
    loseLife("The hunter caught you");
  }

  hunterMesh.position.set(hunter.x, 20, hunter.z);
  hunterMesh.scale.setScalar(hunter.r / 15);
}

// ─── ORB PHYSICS ───────────────────────────────────────────────

function updateOrbs(dt) {
  const magnetPower =
    fx.supermagnet > 0 ? 700 :
    fx.vortex > 0 ? 500 :
    fx.magnet > 0 ? 280 : 0;

  if (magnetPower > 0) {
    for (const orb of orbs) {
      const dx = player.x - orb.x, dz = player.z - orb.z;
      const d = Math.hypot(dx, dz);
      if (d > 1 && d < 560) {
        let mx = (dx / d) * magnetPower * dt;
        let mz = (dz / d) * magnetPower * dt;
        if (fx.vortex > 0) {
          const tx = -dz / d, tz = dx / d;
          mx += tx * magnetPower * 0.4 * dt;
          mz += tz * magnetPower * 0.4 * dt;
        }
        orb.x += mx;
        orb.z += mz;
        const oc = clampToEllipse(orb.x, orb.z, 0.05);
        if (oc.hit) { orb.x = oc.x; orb.z = oc.z; }
        orb.mesh.position.set(orb.x, 15, orb.z);
      }
    }
  }

  for (let i = 0; i < orbs.length; i++) {
    const orb = orbs[i];
    const d = Math.hypot(player.x - orb.x, player.z - orb.z);
    if (d < player.r + orb.r + 2) {
      collectOrbAt(i);
      return;
    }
  }

  // Animate orbs
  const t = performance.now() / 1000;
  for (const orb of orbs) {
    const pulse = 1 + Math.sin(t * 4 + orb.x * 0.01) * 0.18;
    orb.mesh.scale.setScalar(pulse);
  }
}

// ─── RENDERING ─────────────────────────────────────────────────

function render() {
  // Rotate accretion disk
  diskMesh.rotation.y += 0.005;

  // Pulse hole light
  holeLight.intensity = 2 + Math.sin(performance.now() / 500) * 0.5;

  // Update decoy visibility
  decoyMesh.visible = fx.decoyActive > 0;
  if (fx.decoyActive > 0) {
    decoyMesh.position.set(decoy.x, 20, decoy.z);
    decoyMesh.material.opacity = 0.4 + Math.sin(performance.now() / 200) * 0.15;
  }

  // Player visual effects
  if (player.invincible > 0 && Math.floor(performance.now() / 120) % 2 === 0) {
    playerMesh.material.opacity = 0.35;
    playerMesh.material.transparent = true;
  } else {
    playerMesh.material.opacity = 1;
    playerMesh.material.transparent = false;
  }

  if (fx.phantom > 0) {
    playerMesh.material.opacity = 0.45;
    playerMesh.material.transparent = true;
  }

  // Hunter color based on status
  let hunterColor = 0xff3b3b;
  if (fx.freezeHunter > 0 || fx.solarStun > 0) hunterColor = 0x7df9ff;
  else if (fx.confuseHunter > 0 || fx.blindHunter > 0) hunterColor = 0x8a2be2;
  else if (fx.slowHunter > 0 || fx.calmHunter > 0) hunterColor = 0xff9f43;
  else if (fx.mirrorHunter > 0 || fx.fearHunter > 0) hunterColor = 0x39ff14;
  else if (fx.ghost > 0) hunterColor = 0x555555;
  else if (fx.dangerSpeed > 0) hunterColor = 0xff00e5;

  hunterMaterial.color.setHex(hunterColor);
  hunterMaterial.emissive.setHex(hunterColor);

  renderer.render(scene, camera);
}

// ─── GAME LOOP ─────────────────────────────────────────────────

let last = performance.now();

function loop(now) {
  const dt = Math.min((now - last) / 1000, 0.05);
  last = now;
  if (state.running) update(dt);
  render();
  requestAnimationFrame(loop);
}

requestAnimationFrame(loop);

// ─── CHEAT SYSTEM ──────────────────────────────────────────────

function activateCheat(rawCode) {
  if (!state.running) return;
  const code = String(rawCode || "").toLowerCase().trim();
  if (!CHEAT_CODES.includes(code)) return;

  switch (code) {
    case "nova": resetHunter(); showMessage("Hunter teleported"); break;
    case "freeze": fx.freezeHunter = 5; showMessage("Hunter frozen 5s"); break;
    case "snail": fx.slowHunter = 8; showMessage("Hunter crawling 8s"); break;
    case "calm": fx.calmHunter = 12; showMessage("Hunter calmed 12s"); break;
    case "exile": resetHunter(); fx.slowHunter = Math.max(fx.slowHunter, 3); showMessage("Hunter exiled"); break;
    case "shrinkhunter": fx.shrinkHunter = 10; showMessage("Hunter shrunk 10s"); break;
    case "confuse": fx.confuseHunter = 6; showMessage("Hunter confused 6s"); break;
    case "mirror": fx.mirrorHunter = 8; showMessage("Hunter fleeing 8s"); break;
    case "trap": fx.trapHunter = 6; showMessage("Hunter trapped 6s"); break;
    case "swap": {
      const tx = player.x, tz = player.z;
      player.x = hunter.x; player.z = hunter.z;
      hunter.x = tx; hunter.z = tz;
      player.vx = 0; player.vz = 0;
      hunter.vx = 0; hunter.vz = 0;
      player.invincible = Math.max(player.invincible, 1.5);
      showMessage("Positions swapped");
      break;
    }
    case "drain": fx.drainFactor = Math.max(0.15, fx.drainFactor - 0.15); showMessage(`Hunter drained (${Math.round(fx.drainFactor*100)}%)`); break;
    case "solar": {
      const sdx = hunter.x - player.x, sdz = hunter.z - player.z;
      const sd = Math.hypot(sdx, sdz) || 1;
      hunter.x += (sdx/sd)*400; hunter.z += (sdz/sd)*400;
      const sc = clampToEllipse(hunter.x, hunter.z, 0.1);
      hunter.x = sc.x; hunter.z = sc.z;
      hunter.vx = 0; hunter.vz = 0; fx.solarStun = 2;
      showMessage("Solar blast"); break;
    }
    case "blind": fx.blindHunter = 5; showMessage("Hunter blinded 5s"); break;
    case "fear": fx.fearHunter = 5; showMessage("Hunter terrified 5s"); break;
    case "turbo": fx.turbo = 8; showMessage("Turbo 8s"); break;
    case "rocket": fx.rocket = 4; showMessage("Rocket 4s"); break;
    case "flash": fx.flash = 1.5; showMessage("Flash 1.5s"); break;
    case "drift": fx.drift = 8; showMessage("Drift 8s"); break;
    case "anchor": fx.anchor = 8; showMessage("Anchor 8s"); break;
    case "glide": fx.glide = 6; showMessage("Glide 6s"); break;
    case "brake": player.vx = 0; player.vz = 0; showMessage("Full stop"); break;
    case "boost": fx.boostFactor = Math.min(3, fx.boostFactor * 1.1); showMessage(`Boost (${Math.round(fx.boostFactor*100)}%)`); break;
    case "blink": {
      let bdx = player.vx, bdz = player.vz;
      const blen = Math.hypot(bdx, bdz);
      if (blen > 1) { bdx /= blen; bdz /= blen; } else { bdx = 0; bdz = -1; }
      player.x += bdx*200; player.z += bdz*200;
      const bc = clampToEllipse(player.x, player.z, 0.1);
      player.x = bc.x; player.z = bc.z;
      player.invincible = Math.max(player.invincible, 0.5);
      showMessage("Blink"); break;
    }
    case "warp": { const pos = randomSafePosition(); player.x=pos.x; player.z=pos.z; player.vx=0; player.vz=0; player.invincible=Math.max(player.invincible,1); showMessage("Warped"); break; }
    case "tiny": fx.tiny = 10; showMessage("Tiny 10s"); break;
    case "giant": fx.giant = 10; showMessage("Giant 10s"); break;
    case "feather": fx.feather = 10; showMessage("Feather gravity 10s"); break;
    case "space": fx.zeroGravity = 4; showMessage("Zero gravity 4s"); break;
    case "heavy": fx.heavy = 6; showMessage("Heavy gravity + scoring 6s"); break;
    case "repel": fx.repel = 5; showMessage("Repel gravity 5s"); break;
    case "surge": fx.surge = 8; showMessage("Gravity surging 8s"); break;
    case "void": fx.voidShrink = 10; showMessage("Black hole shrunk 10s"); break;
    case "orbit": fx.orbitBoost = 8; showMessage("Orbital boost 8s"); break;
    case "stable": fx.stable = 6; showMessage("Stable zone 6s"); break;
    case "antigrav": fx.antigrav = 5; showMessage("Anti-gravity 5s"); break;
    case "pull": fx.pullBoost = 8; showMessage("Gravity pull 1.5x 8s"); break;
    case "clockstop": fx.clockstop = 5; showMessage("Time frozen 5s"); break;
    case "halfclock": fx.halfclock = 10; showMessage("Time slowed 10s"); break;
    case "rewind": state.timeLeft = Math.min(999, state.timeLeft + 10); showMessage("+10 seconds"); break;
    case "future": state.timeLeft = Math.min(999, state.timeLeft + 25); showMessage("+25 seconds"); break;
    case "eternity": state.timeLeft = 99; showMessage("Time set to 99"); break;
    case "moment": state.timeLeft = Math.min(999, state.timeLeft + 5); showMessage("+5 seconds"); break;
    case "era": state.timeLeft = Math.min(999, state.timeLeft + 40); showMessage("+40 seconds"); break;
    case "zen": fx.zen = 6; showMessage("Zen mode 6s"); break;
    case "quicktime": fx.quicktime = 6; showMessage("Quick time 6s"); break;
    case "overtime": fx.overtime = 8; showMessage("Overtime: orbs give +3s for 8s"); break;
    case "haste": state.levelTarget = Math.max(1, state.levelTarget - 2); showMessage("Goal reduced"); checkLevelComplete(); break;
    case "bounty": state.levelTarget += 3; state.levelBonus += 150; showMessage("Goal +3, bonus +150"); break;
    case "skip": completeLevel(); return;
    case "warpone": state.level=1; startLevel("Warped to level 1"); return;
    case "warpfive": state.level=5; startLevel("Warped to level 5"); return;
    case "warpten": state.level=10; startLevel("Warped to level 10"); return;
    case "warpfifteen": state.level=15; startLevel("Warped to level 15"); return;
    case "warptwenty": state.level=20; startLevel("Warped to level 20"); return;
    case "warpthirty": state.level=30; startLevel("Warped to level 30"); return;
    case "warphundred": state.level=100; startLevel("Warped to level 100"); return;
    case "life": state.lives++; showMessage("+1 life"); break;
    case "twin": state.lives+=2; state.score=Math.max(0,state.score-50); showMessage("+2 lives, -50 score"); break;
    case "tax": if(state.score>=100){state.score-=100;state.lives++;showMessage("Tax: +1 life");}else{showMessage("Need 100 score");} break;
    case "medic": state.lives++; resetPlayer(); showMessage("Medic: +1 life, healed"); break;
    case "resurrect": state.lives+=3; state.score=Math.max(0,state.score-200); showMessage("+3 lives, -200 score"); break;
    case "tank": state.lives+=5; fx.dangerSpeed=Math.max(fx.dangerSpeed,10); showMessage("+5 lives, hunter enraged"); break;
    case "rich": addScore(150); showMessage("+150 score"); break;
    case "jackpot": addScore(400); fx.dangerSpeed=Math.max(fx.dangerSpeed,10); showMessage("+400 score, hunter enraged"); break;
    case "gamble": if(Math.random()<0.5){addScore(500);showMessage("Gamble won: +500");}else{showMessage("Gamble lost");loseLife("Gamble lost");return;} break;
    case "interest": fx.interest=10; showMessage("Interest: +5/s for 10s"); break;
    case "goldrush": fx.goldrush=12; showMessage("Gold rush: 2x orb score 12s"); break;
    case "lucky": fx.lucky=10; showMessage("Lucky: 2x orb progress 10s"); break;
    case "double": fx.double=10; showMessage("Double score 10s"); break;
    case "triple": fx.triple=5; showMessage("Triple score 5s"); break;
    case "combo": fx.comboLeft=5; fx.comboNext=1; showMessage("Combo: next 5 orbs give bonus"); break;
    case "fortune": { const amt=Math.floor(rand(50,500)); addScore(amt); showMessage(`Fortune: +${amt} score`); break; }
    case "payday": fx.payday=3; showMessage("Payday: +30/s for 3s"); break;
    case "dividend": { const div=state.levelOrbs*2; addScore(div); showMessage(`Dividend: +${div} score`); break; }
    case "orbplus": if(!addProgress(1)) showMessage("+1 orb progress"); break;
    case "orbstorm": if(!addProgress(3)) showMessage("+3 orb progress"); break;
    case "orbquake": if(!addProgress(6)) showMessage("+6 orb progress"); break;
    case "magnet": fx.magnet=8; showMessage("Magnet 8s"); break;
    case "supermagnet": fx.supermagnet=4; showMessage("Super magnet 4s"); break;
    case "scatter": scatterOrbs(); showMessage("Orbs scattered"); break;
    case "collect": { const res=collectNearestOrb(); if(res===null) showMessage("No orb"); else if(!res) showMessage("Collected nearest orb"); break; }
    case "shuffleorbs": shuffleOrbs(); showMessage("Orbs shuffled"); break;
    case "burst": for(let i=0;i<5;i++) spawnOrb(); showMessage("+5 orbs spawned"); break;
    case "ring": spawnOrbRing(); showMessage("Orb ring spawned"); break;
    case "vortex": fx.vortex=6; showMessage("Vortex 6s"); break;
    case "harvest": harvestOrbs(250); break;
    case "heal": resetPlayer(); fx.invincible=Math.max(fx.invincible,3); showMessage("Healed + shield 3s"); break;
    case "home": { const hp=randomEllipsePos(0.3,250); player.x=hp.x; player.z=hp.z; player.vx=0; player.vz=0; player.invincible=Math.max(player.invincible,1); showMessage("Home"); break; }
    case "shield": fx.shieldHit=true; showMessage("Shield: blocks 1 hit"); break;
    case "safe": fx.invincible=Math.max(fx.invincible,5); showMessage("Safe 5s"); break;
    case "immortal": fx.invincible=Math.max(fx.invincible,12); showMessage("Immortal 12s"); break;
    case "phantom": fx.phantom=8; showMessage("Phantom 8s"); break;
    case "ghost": fx.ghost=6; showMessage("Ghost 6s"); break;
    case "decoy": {
      fx.decoyActive=8;
      decoy.x=player.x+rand(-200,200); decoy.z=player.z+rand(-200,200);
      const dc=clampToEllipse(decoy.x,decoy.z,0.1);
      decoy.x=dc.x; decoy.z=dc.z;
      showMessage("Decoy deployed 8s"); break;
    }
    case "pulse": {
      const pdx=hunter.x-player.x, pdz=hunter.z-player.z;
      const pd=Math.hypot(pdx,pdz)||1;
      hunter.x+=(pdx/pd)*350; hunter.z+=(pdz/pd)*350;
      const pc=clampToEllipse(hunter.x,hunter.z,0.1);
      hunter.x=pc.x; hunter.z=pc.z;
      hunter.vx=0; hunter.vz=0;
      showMessage("Pulse"); break;
    }
    case "cocoon": fx.cocoon=2; fx.cocoonBurst=0; player.vx=0; player.vz=0; showMessage("Cocoon forming..."); break;
    case "chaos": activateCheat(POSITIVE_POOL[Math.floor(Math.random()*POSITIVE_POOL.length)]); return;
    case "mystery": { const pool=CHEAT_CODES.filter(c=>c!=="mystery"&&c!=="madness"&&c!=="omega"); activateCheat(pool[Math.floor(Math.random()*pool.length)]); return; }
    case "omega": for(let i=0;i<3;i++) activateCheat(POSITIVE_POOL[Math.floor(Math.random()*POSITIVE_POOL.length)]); return;
    case "madness": { const pool=CHEAT_CODES.filter(c=>c!=="madness"&&c!=="omega"&&c!=="mystery"); for(let i=0;i<5;i++) activateCheat(pool[Math.floor(Math.random()*pool.length)]); return; }
    case "godmode":
      fx.invincible=Math.max(fx.invincible,12); fx.turbo=Math.max(fx.turbo,8);
      fx.supermagnet=Math.max(fx.supermagnet,4); fx.goldrush=Math.max(fx.goldrush,12);
      fx.double=Math.max(fx.double,10); fx.lucky=Math.max(fx.lucky,10);
      fx.orbitBoost=Math.max(fx.orbitBoost,8); fx.feather=Math.max(fx.feather,10);
      state.levelBonus+=150; state.levelTarget=Math.max(1,state.levelTarget-2);
      fx.shieldHit=true; fx.interest=Math.max(fx.interest,10); fx.payday=Math.max(fx.payday,3);
      addScore(150); completeLevel(); showMessage("GODMODE ACTIVATED"); return;
  }
  updateHUD();
}
