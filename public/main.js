
import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js";

// ==========================================
// MINECRAFT NET — SURVIVAL FOUNDATION
// ==========================================

const socket = io();

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x87ceeb);
scene.fog = new THREE.Fog(0x87ceeb, 35, 95);

const camera = new THREE.PerspectiveCamera(
    75,
    innerWidth / innerHeight,
    0.1,
    150
);

const renderer = new THREE.WebGLRenderer({
    antialias: false
});

renderer.setSize(innerWidth, innerHeight);
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
renderer.shadowMap.enabled = true;
document.body.appendChild(renderer.domElement);

const clock = new THREE.Clock();

const sunlight = new THREE.DirectionalLight(0xffffff, 1.5);
sunlight.position.set(30, 60, 20);
scene.add(sunlight);

scene.add(new THREE.AmbientLight(0xffffff, 0.55));

// ==========================================
// PIXEL TEXTURES
// ==========================================

function makeTexture(base, spots) {
    const canvas = document.createElement("canvas");
    canvas.width = 16;
    canvas.height = 16;

    const ctx = canvas.getContext("2d");
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, 16, 16);

    for (let i = 0; i < 55; i++) {
        ctx.fillStyle = spots[Math.floor(Math.random() * spots.length)];
        const x = Math.floor(Math.random() * 16);
        const y = Math.floor(Math.random() * 16);
        ctx.fillRect(x, y, 1 + Math.floor(Math.random() * 3), 1 + Math.floor(Math.random() * 2));
    }

    const texture = new THREE.CanvasTexture(canvas);
    texture.magFilter = THREE.NearestFilter;
    texture.minFilter = THREE.NearestFilter;
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
}

const blockNames = [
    "grass", "dirt", "stone", "sand",
    "wood", "leaves", "water", "bedrock",
    "coal", "iron", "diamond"
];

const textureColors = {
    grass: ["#58a832", ["#478c29", "#75c441", "#397b20"]],
    dirt: ["#80502c", ["#6d4023", "#99633a", "#704526"]],
    stone: ["#777777", ["#666666", "#999999", "#555555"]],
    sand: ["#d8c17a", ["#cbb36a", "#e7d28c", "#c5ad68"]],
    wood: ["#80532c", ["#68401f", "#9b6938", "#754721"]],
    leaves: ["#327d25", ["#24651d", "#499b31", "#286b20"]],
    water: ["#286fc2", ["#1d5eae", "#478bd0", "#245ca0"]],
    bedrock: ["#333333", ["#222222", "#555555", "#444444"]],
    coal: ["#777777", ["#222222", "#333333", "#666666"]],
    iron: ["#999999", ["#b47b59", "#777777", "#aaaaaa"]],
    diamond: ["#777777", ["#45dce0", "#8fffff", "#555555"]]
};

const materials = {};

for (const name of blockNames) {
    materials[name] = new THREE.MeshLambertMaterial({
        map: makeTexture(...textureColors[name]),
        transparent: name === "water",
        opacity: name === "water" ? 0.75 : 1
    });
}

// ==========================================
// WORLD GENERATION
// ==========================================

const CHUNK = 16;
const WORLD_HEIGHT = 40;
const RENDER_DISTANCE = 2;

const edits = new Map();
const chunks = new Map();
const playerMeshes = new Map();

function hash(x, z) {
    let n = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
    return n - Math.floor(n);
}

function smoothNoise(x, z) {
    const ix = Math.floor(x);
    const iz = Math.floor(z);

    const fx = x - ix;
    const fz = z - iz;

    const a = hash(ix, iz);
    const b = hash(ix + 1, iz);
    const c = hash(ix, iz + 1);
    const d = hash(ix + 1, iz + 1);

    const u = fx * fx * (3 - 2 * fx);
    const v = fz * fz * (3 - 2 * fz);

    return THREE.MathUtils.lerp(
        THREE.MathUtils.lerp(a, b, u),
        THREE.MathUtils.lerp(c, d, u),
        v
    );
}

function terrainHeight(x, z) {
    const hills = smoothNoise(x * 0.045, z * 0.045);
    const details = smoothNoise(x * 0.13, z * 0.13);

    return Math.floor(7 + hills * 10 + details * 3);
}

function key(x, y, z) {
    return `${x},${y},${z}`;
}

function generatedBlock(x, y, z) {
    if (y < 0) return "bedrock";
    if (y === 0) return "bedrock";

    const height = terrainHeight(x, z);

    if (y > height) {
        // Tree trunks and leaves
        const treeX = Math.floor(x / 7) * 7 + 3;
        const treeZ = Math.floor(z / 7) * 7 + 3;

        const distance = Math.abs(x - treeX) + Math.abs(z - treeZ);
        const treeHeight = terrainHeight(treeX, treeZ);

        if (hash(treeX, treeZ) > 0.84) {
            if (x === treeX && z === treeZ &&
                y > treeHeight && y <= treeHeight + 4) {
                return "wood";
            }

            if (distance <= 2 &&
                y >= treeHeight + 3 &&
                y <= treeHeight + 5) {
                return "leaves";
            }

            if (distance <= 1 &&
                y === treeHeight + 6) {
                return "leaves";
            }
        }

        return null;
    }

    // Underground caves
    if (y < height - 2) {
        const cave = smoothNoise(x * 0.16 + y, z * 0.16 - y);

        if (cave > 0.78 && y > 3) return null;
    }

    if (y === height) {
        return height < 10 ? "sand" : "grass";
    }

    if (y >= height - 3) return "dirt";

    const ore = hash(
        Math.floor(x / 3) + y * 17,
        Math.floor(z / 3) - y * 9
    );

    if (y < 12 && ore > 0.985) return "diamond";
    if (y < 20 && ore > 0.965) return "iron";
    if (y < 25 && ore > 0.94) return "coal";

    return "stone";
}

function getBlock(x, y, z) {
    const k = key(x, y, z);

    if (edits.has(k)) return edits.get(k);

    return generatedBlock(x, y, z);
}

// ==========================================
// CHUNK MESH BUILDER
// ==========================================

const faces = [
    { d: [1, 0, 0], v: [[1,0,0],[1,1,0],[1,1,1],[1,0,1]] },
    { d: [-1, 0, 0], v: [[0,0,1],[0,1,1],[0,1,0],[0,0,0]] },
    { d: [0, 1, 0], v: [[0,1,1],[1,1,1],[1,1,0],[0,1,0]] },
    { d: [0, -1, 0], v: [[0,0,0],[1,0,0],[1,0,1],[0,0,1]] },
    { d: [0, 0, 1], v: [[1,0,1],[1,1,1],[0,1,1],[0,0,1]] },
    { d: [0, 0, -1], v: [[0,0,0],[0,1,0],[1,1,0],[1,0,0]] }
];

function buildChunk(cx, cz) {
    const chunkKey = `${cx},${cz}`;

    if (chunks.has(chunkKey)) {
        scene.remove(chunks.get(chunkKey));
        chunks.delete(chunkKey);
    }

    const positions = [];
    const uvs = [];
    const indices = [];
    const groups = [];

    let currentMaterial = -1;
    let groupStart = 0;

    function finishGroup() {
        if (currentMaterial !== -1) {
            groups.push({
                start: groupStart,
                count: indices.length - groupStart,
                materialIndex: currentMaterial
            });
        }
    }

    for (let x = cx * CHUNK; x < (cx + 1) * CHUNK; x++) {
        for (let z = cz * CHUNK; z < (cz + 1) * CHUNK; z++) {
            const height = Math.min(WORLD_HEIGHT, terrainHeight(x, z) + 7);

            for (let y = 0; y <= height; y++) {
                const block = getBlock(x, y, z);
                if (!block) continue;

                const materialIndex = blockNames.indexOf(block);
                if (materialIndex < 0) continue;

                for (const face of faces) {
                    const neighbor = getBlock(
                        x + face.d[0],
                        y + face.d[1],
                        z + face.d[2]
                    );

                    if (neighbor && neighbor !== "water") continue;

                    if (materialIndex !== currentMaterial) {
                        finishGroup();
                        currentMaterial = materialIndex;
                        groupStart = indices.length;
                    }

                    const start = positions.length / 3;

                    for (const vertex of face.v) {
                        positions.push(
                            x + vertex[0],
                            y + vertex[1],
                            z + vertex[2]
                        );
                    }

                    uvs.push(
                        0,0, 0,1, 1,1, 1,0
                    );

                    indices.push(
                        start, start + 1, start + 2,
                        start, start + 2, start + 3
                    );
                }
            }
        }
    }

    finishGroup();

    const geometry = new THREE.BufferGeometry();

    geometry.setAttribute(
        "position",
        new THREE.Float32BufferAttribute(positions, 3)
    );

    geometry.setAttribute(
        "uv",
        new THREE.Float32BufferAttribute(uvs, 2)
    );

    geometry.setIndex(indices);
    geometry.addGroups(groups);

    geometry.computeVertexNormals();

    const mesh = new THREE.Mesh(geometry, blockNames.map(n => materials[n]));
    mesh.frustumCulled = true;

    scene.add(mesh);
    chunks.set(chunkKey, mesh);
}

function updateChunks() {
    const pcx = Math.floor(player.position.x / CHUNK);
    const pcz = Math.floor(player.position.z / CHUNK);

    for (let x = pcx - RENDER_DISTANCE; x <= pcx + RENDER_DISTANCE; x++) {
        for (let z = pcz - RENDER_DISTANCE; z <= pcz + RENDER_DISTANCE; z++) {
            const k = `${x},${z}`;
            if (!chunks.has(k)) buildChunk(x, z);
        }
    }

    for (const [k, mesh] of chunks) {
        const [x, z] = k.split(",").map(Number);

        if (
            Math.abs(x - pcx) > RENDER_DISTANCE + 1 ||
            Math.abs(z - pcz) > RENDER_DISTANCE + 1
        ) {
            scene.remove(mesh);
            mesh.geometry.dispose();
            chunks.delete(k);
        }
    }
}

// ==========================================
// PLAYER
// ==========================================

const player = {
    position: new THREE.Vector3(0, 25, 0),
    velocity: new THREE.Vector3(),
    yaw: 0,
    pitch: 0,
    health: 20,
    hunger: 20,
    grounded: false
};

camera.position.copy(player.position);
scene.add(camera);

let username = "Player";
let playing = false;
let selectedBlock = "grass";

const menu = document.getElementById("menu");
const hud = document.getElementById("hud");
const playButton = document.getElementById("playButton");

playButton.addEventListener("click", () => {
    username = document.getElementById("username").value.trim() || "Player";

    menu.style.display = "none";
    hud.style.display = "block";
    playing = true;

    socket.emit("join", username);
    renderer.domElement.requestPointerLock();
    updateChunks();
});

document.addEventListener("pointerlockchange", () => {
    if (document.pointerLockElement !== renderer.domElement) {
        playing = false;
    } else {
        playing = true;
    }
});

document.addEventListener("mousemove", event => {
    if (!playing) return;

    player.yaw -= event.movementX * 0.002;
    player.pitch -= event.movementY * 0.002;

    player.pitch = THREE.MathUtils.clamp(
        player.pitch,
        -Math.PI / 2 + 0.01,
        Math.PI / 2 - 0.01
    );
});

// ==========================================
// CONTROLS
// ==========================================

const keys = {};

document.addEventListener("keydown", event => {
    keys[event.code] = true;

    if (event.code.startsWith("Digit")) {
        const number = Number(event.code.replace("Digit", ""));
        if (number >= 1 && number <= 9) {
            const slots = [
                "grass", "dirt", "stone", "wood",
                "leaves", "sand", "coal", "iron", "diamond"
            ];

            selectedBlock = slots[number - 1];
            updateHotbar(number - 1);
        }
    }

    if (event.code === "KeyF") eatFood();
});

document.addEventListener("keyup", event => {
    keys[event.code] = false;
});

const hotbar = document.getElementById("hotbar");

function updateHotbar(index) {
    if (!hotbar) return;

    [...hotbar.children].forEach((slot, i) => {
        slot.classList.toggle("selected", i === index);
    });
}

// ==========================================
// BLOCK COLLISION
// ==========================================

function solidAt(x, y, z) {
    return getBlock(
        Math.floor(x),
        Math.floor(y),
        Math.floor(z)
    ) !== null;
}

function collides(position) {
    const r = 0.3;
    const h = 1.8;

    for (const dx of [-r, r]) {
        for (const dz of [-r, r]) {
            if (
                solidAt(position.x + dx, position.y, position.z + dz) ||
                solidAt(position.x + dx, position.y + h, position.z + dz)
            ) return true;
        }
    }

    return false;
}

function movePlayer(delta) {
    const speed = keys.ShiftLeft ? 8 : 5;

    const forward = new THREE.Vector3(
        -Math.sin(player.yaw), 0, -Math.cos(player.yaw)
    );

    const right = new THREE.Vector3(
        Math.cos(player.yaw), 0, -Math.sin(player.yaw)
    );

    const movement = new THREE.Vector3();

    if (keys.KeyW) movement.add(forward);
    if (keys.KeyS) movement.sub(forward);
    if (keys.KeyD) movement.add(right);
    if (keys.KeyA) movement.sub(right);

    if (movement.lengthSq() > 0) {
        movement.normalize().multiplyScalar(speed * delta);
    }

    player.velocity.y -= 20 * delta;

    if (keys.Space && player.grounded) {
        player.velocity.y = 8;
        player.grounded = false;
    }

    const nextX = player.position.clone();
    nextX.x += movement.x;

    if (!collides(nextX)) player.position.x = nextX.x;

    const nextZ = player.position.clone();
    nextZ.z += movement.z;

    if (!collides(nextZ)) player.position.z = nextZ.z;

    const nextY = player.position.clone();
    nextY.y += player.velocity.y * delta;

    if (!collides(nextY)) {
        player.position.y = nextY.y;
        player.grounded = false;
    } else {
        if (player.velocity.y < 0) player.grounded = true;
        player.velocity.y = 0;
    }

    if (player.position.y < -10) {
        player.position.set(0, 25, 0);
        player.health = 20;
    }

    camera.position.set(
        player.position.x,
        player.position.y + 1.62,
        player.position.z
    );

    camera.rotation.order = "YXZ";
    camera.rotation.y = player.yaw;
    camera.rotation.x = player.pitch;
}

// ==========================================
// MINING AND BUILDING
// ==========================================

const raycaster = new THREE.Raycaster();
raycaster.far = 6;

function getTarget() {
    raycaster.setFromCamera(new THREE.Vector2(0, 0), camera);

    const objects = [...chunks.values()];
    const hits = raycaster.intersectObjects(objects);

    if (!hits.length) return null;

    const hit = hits[0];
    const point = hit.point.clone();
    const normal = hit.face.normal.clone();

    const blockPosition = point.clone().addScaledVector(normal, -0.01);
    const placePosition = point.clone().addScaledVector(normal, 0.01);

    return {
        x: Math.floor(blockPosition.x),
        y: Math.floor(blockPosition.y),
        z: Math.floor(blockPosition.z),
        px: Math.floor(placePosition.x),
        py: Math.floor(placePosition.y),
        pz: Math.floor(placePosition.z)
    };
}

function changeBlock(x, y, z, block) {
    edits.set(key(x, y, z), block);

    socket.emit("blockChange", { x, y, z, block });

    const cx = Math.floor(x / CHUNK);
    const cz = Math.floor(z / CHUNK);

    buildChunk(cx, cz);

    if (x % CHUNK === 0) buildChunk(cx - 1, cz);
    if (x % CHUNK === CHUNK - 1) buildChunk(cx + 1, cz);
    if (z % CHUNK === 0) buildChunk(cx, cz - 1);
    if (z % CHUNK === CHUNK - 1) buildChunk(cx, cz + 1);
}

document.addEventListener("mousedown", event => {
    if (!playing || document.pointerLockElement !== renderer.domElement) return;

    const target = getTarget();
    if (!target) return;

    if (event.button === 0) {
        changeBlock(target.x, target.y, target.z, null);
    }

    if (event.button === 2) {
        if (target.py < 1 || target.py >= 48) return;

        changeBlock(
            target.px,
            target.py,
            target.pz,
            selectedBlock
        );
    }
});

document.addEventListener("contextmenu", event => event.preventDefault());

// ==========================================
// MULTIPLAYER
// ==========================================

function createPlayerMesh(id, name) {
    if (playerMeshes.has(id)) return;

    const body = new THREE.Mesh(
        new THREE.BoxGeometry(0.65, 1.7, 0.4),
        new THREE.MeshLambertMaterial({ color: 0x3d78c5 })
    );

    const head = new THREE.Mesh(
        new THREE.BoxGeometry(0.55, 0.55, 0.55),
        new THREE.MeshLambertMaterial({ color: 0xd9a77c })
    );

    head.position.y = 1.12;
    body.add(head);

    body.userData.username = name || "Player";

    scene.add(body);
    playerMeshes.set(id, body);
}

socket.on("currentPlayers", players => {
    for (const id in players) {
        if (id === socket.id) continue;

        const p = players[id];
        createPlayerMesh(id, p.username);

        const mesh = playerMeshes.get(id);
        mesh.position.set(p.x, p.y, p.z);
    }
});

socket.on("newPlayer", p => {
    if (p.id === socket.id) return;
    createPlayerMesh(p.id, p.username);
});

socket.on("playerUpdated", p => {
    if (p.id === socket.id) return;

    createPlayerMesh(p.id, p.username);
});

socket.on("playerMoved", p => {
    const mesh = playerMeshes.get(p.id);
    if (!mesh) return;

    mesh.position.set(p.x, p.y, p.z);
});

socket.on("playerLeft", id => {
    const mesh = playerMeshes.get(id);

    if (mesh) {
        scene.remove(mesh);
        playerMeshes.delete(id);
    }
});

socket.on("worldEdits", entries => {
    for (const [k, block] of entries) {
        edits.set(k, block);
    }

    for (const chunk of chunks.keys()) {
        const [x, z] = chunk.split(",").map(Number);
        buildChunk(x, z);
    }
});

socket.on("blockChanged", data => {
    edits.set(key(data.x, data.y, data.z), data.block);

    const cx = Math.floor(data.x / CHUNK);
    const cz = Math.floor(data.z / CHUNK);

    buildChunk(cx, cz);
});

// ==========================================
// SURVIVAL HUD
// ==========================================

function createSurvivalHUD() {
    if (document.getElementById("survivalHUD")) return;

    const panel = document.createElement("div");
    panel.id = "survivalHUD";

    panel.style.cssText = `
        position:fixed;
        top:85px;
        left:15px;
        color:white;
        font-size:22px;
        text-shadow:2px 2px black;
        pointer-events:none;
    `;

    panel.innerHTML = `
        <div id="healthText">❤❤❤❤❤❤❤❤❤❤</div>
        <div id="hungerText">🍗🍗🍗🍗🍗🍗🍗🍗🍗🍗</div>
    `;

    hud.appendChild(panel);
}

function updateSurvivalHUD() {
    const health = document.getElementById("healthText");
    const hunger = document.getElementById("hungerText");

    if (health) {
        health.textContent =
            "❤".repeat(Math.ceil(player.health / 2)) +
            "♡".repeat(10 - Math.ceil(player.health / 2));
    }

    if (hunger) {
        hunger.textContent =
            "🍗".repeat(Math.ceil(player.hunger / 2)) +
            "·".repeat(10 - Math.ceil(player.hunger / 2));
    }
}

let hungerTimer = 0;

function eatFood() {
    if (player.hunger >= 20) return;

    player.hunger = Math.min(20, player.hunger + 4);
    updateSurvivalHUD();
}

// ==========================================
// GAME LOOP
// ==========================================

let networkTimer = 0;
let chunkTimer = 0;

function animate() {
    requestAnimationFrame(animate);

    const delta = Math.min(clock.getDelta(), 0.05);

    if (playing) {
        movePlayer(delta);

        networkTimer += delta;
        chunkTimer += delta;
        hungerTimer += delta;

        if (networkTimer > 0.08) {
            socket.emit("move", {
                x: player.position.x,
                y: player.position.y,
                z: player.position.z
            });

            networkTimer = 0;
        }

        if (chunkTimer > 0.5) {
            updateChunks();
            chunkTimer = 0;
        }

        if (hungerTimer > 30) {
            player.hunger = Math.max(0, player.hunger - 1);

            if (player.hunger === 0) {
                player.health = Math.max(0, player.health - 1);
            }

            if (player.health === 0) {
                player.health = 20;
                player.hunger = 20;
                player.position.set(0, 25, 0);
            }

            updateSurvivalHUD();
            hungerTimer = 0;
        }

        const coordinates = document.getElementById("coordinates");

        if (coordinates) {
            coordinates.textContent =
                `X: ${Math.floor(player.position.x)} ` +
                `Y: ${Math.floor(player.position.y)} ` +
                `Z: ${Math.floor(player.position.z)}`;
        }
    }

    renderer.render(scene, camera);
}

createSurvivalHUD();
updateSurvivalHUD();
updateChunks();
animate();

// ==========================================
// RESIZE
// ==========================================

window.addEventListener("resize", () => {
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(innerWidth, innerHeight);
});
