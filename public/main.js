
import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js";

// ========================================
// MINECRAFT NET - SURVIVAL WORLD
// ========================================

const socket = window.io();
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x87ceeb);
scene.fog = new THREE.Fog(0x87ceeb, 35, 95);

const camera = new THREE.PerspectiveCamera(
    75,
    window.innerWidth / window.innerHeight,
    0.1,
    150
);

const renderer = new THREE.WebGLRenderer({ antialias: false });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
document.body.appendChild(renderer.domElement);

const sun = new THREE.DirectionalLight(0xffffff, 1.4);
sun.position.set(-30, 60, 20);
scene.add(sun);
scene.add(new THREE.AmbientLight(0xffffff, 0.55));

// ========================================
// BLOCK TEXTURES
// ========================================

const BLOCKS = [
    "grass", "dirt", "stone", "sand",
    "wood", "leaves", "water", "bedrock"
];

const atlasCanvas = document.createElement("canvas");
atlasCanvas.width = 64;
atlasCanvas.height = 32;

const ctx = atlasCanvas.getContext("2d");
const colors = [
    ["#55a832", "#438c28"],
    ["#87552e", "#684024"],
    ["#888888", "#696969"],
    ["#e5d28b", "#c5b477"],
    ["#95602e", "#70431f"],
    ["#328b36", "#246c2b"],
    ["#378bd1", "#2465a5"],
    ["#333333", "#222222"]
];

for (let i = 0; i < BLOCKS.length; i++) {
    const ox = (i % 4) * 16;
    const oy = Math.floor(i / 4) * 16;

    ctx.fillStyle = colors[i][0];
    ctx.fillRect(ox, oy, 16, 16);

    for (let p = 0; p < 45; p++) {
        const x = ox + Math.floor(Math.random() * 16);
        const y = oy + Math.floor(Math.random() * 16);
        ctx.fillStyle = colors[i][Math.random() > 0.5 ? 0 : 1];
        ctx.fillRect(x, y, 1 + Math.floor(Math.random() * 3), 1 + Math.floor(Math.random() * 2));
    }
}

const atlas = new THREE.CanvasTexture(atlasCanvas);
atlas.magFilter = THREE.NearestFilter;
atlas.minFilter = THREE.NearestFilter;
atlas.colorSpace = THREE.SRGBColorSpace;

const blockMaterial = new THREE.MeshLambertMaterial({
    map: atlas,
    transparent: false
});

// ========================================
// WORLD GENERATION
// ========================================

const CHUNK_SIZE = 16;
const WORLD_HEIGHT = 32;
const RENDER_DISTANCE = 1;
const SEA_LEVEL = 10;

const chunks = new Map();
const worldEdits = new Map();

function hash(x, z) {
    let n = Math.imul(x, 374761393) + Math.imul(z, 668265263);
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function noise3(x, y, z) {
    const n = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719) * 43758.5453;
    return n - Math.floor(n);
}

function terrainHeight(x, z) {
    const hills =
        Math.sin(x * 0.055) * 3 +
        Math.cos(z * 0.065) * 3 +
        Math.sin((x + z) * 0.025) * 4;

    const rough = (hash(Math.floor(x / 3), Math.floor(z / 3)) - 0.5) * 3;

    return Math.max(5, Math.min(24, Math.floor(13 + hills + rough)));
}

function treeBase(x, z) {
    const h = terrainHeight(x, z);
    return h > SEA_LEVEL + 1 && hash(x, z) > 0.986;
}

function generatedBlock(x, y, z) {
    if (y < 0) return "bedrock";
    if (y >= WORLD_HEIGHT) return null;

    const height = terrainHeight(x, z);

    if (y > height) {
        if (y <= SEA_LEVEL) return "water";

        // Trees
        for (let tx = x - 2; tx <= x + 2; tx++) {
            for (let tz = z - 2; tz <= z + 2; tz++) {
                if (!treeBase(tx, tz)) continue;

                const base = terrainHeight(tx, tz);
                const trunkHeight = 4;

                if (x === tx && z === tz && y > base && y <= base + trunkHeight) {
                    return "wood";
                }

                const dx = Math.abs(x - tx);
                const dz = Math.abs(z - tz);
                const dy = y - (base + trunkHeight);

                if (
                    dy >= -1 && dy <= 2 &&
                    dx <= 2 && dz <= 2 &&
                    dx + dz + Math.abs(dy) <= 4
                ) {
                    return "leaves";
                }
            }
        }

        return null;
    }

    // Simple cave pockets
    if (y > 3 && y < height - 3 && noise3(x * 0.8, y * 0.8, z * 0.8) > 0.91) {
        return null;
    }

    if (y === height) {
        return height <= SEA_LEVEL + 1 ? "sand" : "grass";
    }

    if (y >= height - 3) {
        return height <= SEA_LEVEL + 1 ? "sand" : "dirt";
    }

    return "stone";
}

function getBlock(x, y, z) {
    const key = `${x},${y},${z}`;

    if (worldEdits.has(key)) {
        return worldEdits.get(key);
    }

    return generatedBlock(x, y, z);
}

// ========================================
// CHUNK MESHES
// ========================================

const faces = [
    { n: [1, 0, 0], c: [[1,0,0],[1,1,0],[1,1,1],[1,0,1]] },
    { n: [-1, 0, 0], c: [[0,0,1],[0,1,1],[0,1,0],[0,0,0]] },
    { n: [0, 1, 0], c: [[0,1,1],[1,1,1],[1,1,0],[0,1,0]] },
    { n: [0, -1, 0], c: [[0,0,0],[1,0,0],[1,0,1],[0,0,1]] },
    { n: [0, 0, 1], c: [[1,0,1],[1,1,1],[0,1,1],[0,0,1]] },
    { n: [0, 0, -1], c: [[0,0,0],[0,1,0],[1,1,0],[1,0,0]] }
];

function blockIndex(block) {
    return Math.max(0, BLOCKS.indexOf(block));
}

function buildChunk(cx, cz) {
    const key = `${cx},${cz}`;

    if (chunks.has(key)) {
        scene.remove(chunks.get(key));
        chunks.get(key).geometry.dispose();
        chunks.delete(key);
    }

    const positions = [];
    const normals = [];
    const uvs = [];
    const indices = [];

    const startX = cx * CHUNK_SIZE;
    const startZ = cz * CHUNK_SIZE;

    for (let x = startX; x < startX + CHUNK_SIZE; x++) {
        for (let z = startZ; z < startZ + CHUNK_SIZE; z++) {
            for (let y = 0; y < WORLD_HEIGHT; y++) {
                const block = getBlock(x, y, z);
                if (!block) continue;

                for (const face of faces) {
                    const [nx, ny, nz] = face.n;

                    if (getBlock(x + nx, y + ny, z + nz)) continue;

                    const tile = blockIndex(block);
                    const col = tile % 4;
                    const row = Math.floor(tile / 4);

                    const u0 = col / 4;
                    const u1 = (col + 1) / 4;
                    const v1 = 1 - row / 2;
                    const v0 = 1 - (row + 1) / 2;

                    const base = positions.length / 3;

                    for (const corner of face.c) {
                        positions.push(
                            x + corner[0],
                            y + corner[1],
                            z + corner[2]
                        );

                        normals.push(nx, ny, nz);
                    }

                    uvs.push(
                        u0, v0,
                        u0, v1,
                        u1, v1,
                        u1, v0
                    );

                    indices.push(
                        base, base + 1, base + 2,
                        base, base + 2, base + 3
                    );
                }
            }
        }
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
    geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
    geometry.setIndex(indices);

    const mesh = new THREE.Mesh(geometry, blockMaterial);
    mesh.frustumCulled = true;
    scene.add(mesh);
    chunks.set(key, mesh);
}

function updateChunks() {
    const cx = Math.floor(player.x / CHUNK_SIZE);
    const cz = Math.floor(player.z / CHUNK_SIZE);

    for (let x = cx - RENDER_DISTANCE; x <= cx + RENDER_DISTANCE; x++) {
        for (let z = cz - RENDER_DISTANCE; z <= cz + RENDER_DISTANCE; z++) {
            if (!chunks.has(`${x},${z}`)) buildChunk(x, z);
        }
    }

    for (const [key, mesh] of chunks) {
        const [x, z] = key.split(",").map(Number);

        if (Math.abs(x - cx) > RENDER_DISTANCE + 1 ||
            Math.abs(z - cz) > RENDER_DISTANCE + 1) {
            scene.remove(mesh);
            mesh.geometry.dispose();
            chunks.delete(key);
        }
    }
}

function rebuildAround(x, z) {
    const cx = Math.floor(x / CHUNK_SIZE);
    const cz = Math.floor(z / CHUNK_SIZE);

    buildChunk(cx, cz);

    if (x % CHUNK_SIZE === 0) buildChunk(cx - 1, cz);
    if (x % CHUNK_SIZE === CHUNK_SIZE - 1) buildChunk(cx + 1, cz);
    if (z % CHUNK_SIZE === 0) buildChunk(cx, cz - 1);
    if (z % CHUNK_SIZE === CHUNK_SIZE - 1) buildChunk(cx, cz + 1);
}

// ========================================
// PLAYER AND SURVIVAL
// ========================================

const player = {
    x: 0,
    y: terrainHeight(0, 0) + 1,
    z: 0,
    velocityY: 0,
    health: 20,
    hunger: 20,
    onGround: false
};

camera.position.set(player.x, player.y + 1.62, player.z);

let yaw = 0;
let pitch = 0;
let playing = false;

const keys = {};
const raycaster = new THREE.Raycaster();

let selectedBlock = 0;
const inventory = {
    grass: 0,
    dirt: 0,
    stone: 0,
    sand: 0,
    wood: 0,
    leaves: 0,
    water: 0,
    bedrock: 0
};

function isSolid(block) {
    return block && block !== "water" && block !== "leaves";
}

function collides(x, y, z) {
    const points = [
        [x, y + 0.15, z],
        [x, y + 1.7, z],
        [x + 0.25, y + 0.8, z],
        [x - 0.25, y + 0.8, z],
        [x, y + 0.8, z + 0.25],
        [x, y + 0.8, z - 0.25]
    ];

    return points.some(([px, py, pz]) =>
        isSolid(getBlock(Math.floor(px), Math.floor(py), Math.floor(pz)))
    );
}

// ========================================
// HUD
// ========================================

const hud = document.getElementById("hud");
const menu = document.getElementById("menu");

hud.style.display = "block";
hud.innerHTML = `
    <div id="brand">MINECRAFT NET</div>
    <div id="coordinates">X: 0 Y: 0 Z: 0</div>
    <div id="survivalStats">
        <div id="health">❤ ❤ ❤ ❤ ❤ ❤ ❤ ❤ ❤ ❤</div>
        <div id="hunger">🍗 🍗 🍗 🍗 🍗 🍗 🍗 🍗 🍗 🍗</div>
    </div>
    <div id="crosshair">+</div>
    <div id="hotbar"></div>
    <div id="help">WASD MOVE · SPACE JUMP · SHIFT SPRINT · LEFT CLICK BREAK · RIGHT CLICK PLACE · 1-9 SELECT</div>
`;

hud.style.display = "none";

const hotbar = document.getElementById("hotbar");
const slotElements = [];

for (let i = 0; i < 9; i++) {
    const slot = document.createElement("div");
    slot.className = "slot";
    slot.textContent = ["🟩","🟫","🪨","🟨","🪵","🍃","💧","⬛","🪨"][i];
    hotbar.appendChild(slot);
    slotElements.push(slot);
}

function updateHUD() {
    document.getElementById("coordinates").textContent =
        `X: ${Math.floor(player.x)} Y: ${Math.floor(player.y)} Z: ${Math.floor(player.z)}`;

    document.getElementById("health").textContent =
        "❤ ".repeat(Math.ceil(player.health / 2)) +
        "♡ ".repeat(10 - Math.ceil(player.health / 2));

    document.getElementById("hunger").textContent =
        "🍗 ".repeat(Math.ceil(player.hunger / 2)) +
        "▫ ".repeat(10 - Math.ceil(player.hunger / 2));

    slotElements.forEach((slot, i) => {
        slot.classList.toggle("selected", i === selectedBlock);
    });
}

// ========================================
// MULTIPLAYER
// ========================================

const otherPlayers = {};

function createRemotePlayer(data) {
    if (!data || data.id === socket.id) return;

    if (otherPlayers[data.id]) {
        scene.remove(otherPlayers[data.id]);
    }

    const geometry = new THREE.BoxGeometry(0.7, 1.8, 0.7);
    const material = new THREE.MeshLambertMaterial({ color: 0x3979d8 });
    const mesh = new THREE.Mesh(geometry, material);

    mesh.position.set(data.x, data.y + 0.9, data.z);
    scene.add(mesh);
    otherPlayers[data.id] = mesh;
}

socket.on("currentPlayers", players => {
    for (const id in players) createRemotePlayer(players[id]);
});

socket.on("newPlayer", createRemotePlayer);

socket.on("playerUpdated", createRemotePlayer);

socket.on("playerMoved", data => {
    const mesh = otherPlayers[data.id];
    if (mesh) mesh.position.set(data.x, data.y + 0.9, data.z);
});

socket.on("playerLeft", id => {
    if (otherPlayers[id]) {
        scene.remove(otherPlayers[id]);
        delete otherPlayers[id];
    }
});

socket.on("worldEdits", entries => {
    for (const [key, block] of entries) {
        worldEdits.set(key, block);
    }

    for (const key of worldEdits.keys()) {
        const [x, , z] = key.split(",").map(Number);
        rebuildAround(x, z);
    }
});

socket.on("blockChanged", data => {
    const key = `${data.x},${data.y},${data.z}`;
    worldEdits.set(key, data.block);
    rebuildAround(data.x, data.z);
});

// ========================================
// MINING AND BUILDING
// ========================================

function getTargetBlock() {
    raycaster.setFromCamera(new THREE.Vector2(0, 0), camera);

    const meshes = [...chunks.values()];
    const hits = raycaster.intersectObjects(meshes, false);

    if (!hits.length || hits[0].distance > 6) return null;
    return hits[0];
}

function breakBlock() {
    const hit = getTargetBlock();
    if (!hit || !hit.face) return;

    const normal = hit.face.normal.clone();
    const point = hit.point.clone().addScaledVector(normal, -0.01);

    const x = Math.floor(point.x);
    const y = Math.floor(point.y);
    const z = Math.floor(point.z);

    const block = getBlock(x, y, z);
    if (!block || block === "bedrock") return;

    inventory[block] = (inventory[block] || 0) + 1;

    worldEdits.set(`${x},${y},${z}`, null);
    socket.emit("blockChange", { x, y, z, block: null });

    rebuildAround(x, z);
}

function placeBlock() {
    const hit = getTargetBlock();
    if (!hit || !hit.face) return;

    const normal = hit.face.normal.clone();
    const point = hit.point.clone().addScaledVector(normal, 0.01);

    const x = Math.floor(point.x);
    const y = Math.floor(point.y);
    const z = Math.floor(point.z);

    const block = BLOCKS[selectedBlock];

    if (!block || block === "bedrock") return;
    if (getBlock(x, y, z)) return;
    if (Math.abs(x - player.x) < 1 &&
        Math.abs(z - player.z) < 1 &&
        y >= player.y && y <= player.y + 2) return;

    worldEdits.set(`${x},${y},${z}`, block);
    socket.emit("blockChange", { x, y, z, block });

    rebuildAround(x, z);
}

// ========================================
// CONTROLS
// ========================================

renderer.domElement.addEventListener("click", () => {
    if (playing && document.pointerLockElement !== renderer.domElement) {
        renderer.domElement.requestPointerLock();
    }
});

document.addEventListener("mousemove", event => {
    if (document.pointerLockElement !== renderer.domElement) return;

    yaw -= event.movementX * 0.002;
    pitch -= event.movementY * 0.002;
    pitch = Math.max(-1.5, Math.min(1.5, pitch));

    camera.rotation.order = "YXZ";
    camera.rotation.y = yaw;
    camera.rotation.x = pitch;
});

document.addEventListener("keydown", event => {
    keys[event.code] = true;

    if (event.code.startsWith("Digit")) {
        const number = Number(event.code.slice(5));
        if (number >= 1 && number <= 9) {
            selectedBlock = number - 1;
            updateHUD();
        }
    }

    if (event.code === "Space") event.preventDefault();
});

document.addEventListener("keyup", event => {
    keys[event.code] = false;
});

document.addEventListener("mousedown", event => {
    if (!playing || document.pointerLockElement !== renderer.domElement) return;

    if (event.button === 0) breakBlock();
    if (event.button === 2) placeBlock();
});

document.addEventListener("contextmenu", event => event.preventDefault());

// ========================================
// GAME START
// ========================================

document.getElementById("playButton").addEventListener("click", () => {
    const username =
        document.getElementById("username").value.trim().slice(0, 20) || "Player";

    socket.emit("join", username);

    menu.style.display = "none";
    hud.style.display = "block";
    playing = true;

    updateChunks();
    updateHUD();

    renderer.domElement.requestPointerLock();
});

document.addEventListener("pointerlockchange", () => {
    if (document.pointerLockElement !== renderer.domElement && playing) {
        // The game pauses movement until the player clicks the screen again.
    }
});

// ========================================
// SURVIVAL LOOP
// ========================================

let lastTime = performance.now();
let hungerTimer = 0;
let damageTimer = 0;
let networkTimer = 0;
let chunkTimer = 0;
let dayTime = 0;

function respawn() {
    player.health = 20;
    player.hunger = 20;
    player.x = 0;
    player.z = 0;
    player.y = terrainHeight(0, 0) + 1;
    player.velocityY = 0;
}

function updateSurvival(dt) {
    hungerTimer += dt;
    damageTimer += dt;

    if (hungerTimer > 35) {
        hungerTimer = 0;
        player.hunger = Math.max(0, player.hunger - 1);
    }

    if (player.hunger <= 0 && damageTimer > 2) {
        player.health = Math.max(0, player.health - 1);
        damageTimer = 0;
    }

    if (player.hunger >= 18 && player.health < 20 && damageTimer > 5) {
        player.health = Math.min(20, player.health + 1);
        damageTimer = 0;
    }

    if (player.health <= 0) respawn();

    updateHUD();
}

function updatePlayer(dt) {
    if (!playing || document.pointerLockElement !== renderer.domElement) return;

    const forward = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
    const right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));

    const direction = new THREE.Vector3();

    if (keys.KeyW) direction.add(forward);
    if (keys.KeyS) direction.sub(forward);
    if (keys.KeyD) direction.add(right);
    if (keys.KeyA) direction.sub(right);

    if (direction.lengthSq() > 0) direction.normalize();

    const speed = keys.ShiftLeft ? 8 : 5;
    const moveX = direction.x * speed * dt;
    const moveZ = direction.z * speed * dt;

    if (!collides(player.x + moveX, player.y, player.z)) {
        player.x += moveX;
    }

    if (!collides(player.x, player.y, player.z + moveZ)) {
        player.z += moveZ;
    }

    if (keys.Space && player.onGround) {
        player.velocityY = 8;
        player.onGround = false;
    }

    player.velocityY -= 22 * dt;

    const nextY = player.y + player.velocityY * dt;

    if (player.velocityY <= 0 &&
        isSolid(getBlock(Math.floor(player.x), Math.floor(nextY - 0.05), Math.floor(player.z)))) {
        player.y = Math.floor(nextY - 0.05) + 1;
        player.velocityY = 0;
        player.onGround = true;
    } else if (player.velocityY > 0 &&
        collides(player.x, nextY, player.z)) {
        player.velocityY = 0;
    } else {
        player.y = nextY;
        player.onGround = false;
    }

    if (player.y < -10) respawn();

    camera.position.set(player.x, player.y + 1.62, player.z);

    networkTimer += dt;
    if (networkTimer > 0.08) {
        socket.emit("move", {
            x: player.x,
            y: player.y,
            z: player.z
        });
        networkTimer = 0;
    }

    chunkTimer += dt;
    if (chunkTimer > 0.5) {
        updateChunks();
        chunkTimer = 0;
    }
}

function animate() {
    requestAnimationFrame(animate);

    const now = performance.now();
    const dt = Math.min((now - lastTime) / 1000, 0.05);
    lastTime = now;

    if (playing) {
        updatePlayer(dt);
        updateSurvival(dt);

        dayTime += dt * 0.015;
        const daylight = 0.5 + Math.sin(dayTime) * 0.35;

        sun.intensity = Math.max(0.15, daylight * 1.8);
        scene.background.setHSL(0.56, 0.55, Math.max(0.12, daylight * 0.65));
        scene.fog.color.copy(scene.background);
    }

    renderer.render(scene, camera);
}

window.addEventListener("resize", () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
});

updateChunks();
animate();
