

import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js";

// ============================================
// MINECRAFT NET — COMPLETE WORLD CLIENT
// ============================================

const CHUNK = 16;
const HEIGHT = 48;
const RADIUS = 2;
const REACH = 6;

const BLOCKS = [
    "grass", "dirt", "stone", "sand",
    "wood", "leaves", "water", "bedrock",
    "glass"
];

const COLORS = {
    grass: 0x65a83f,
    dirt: 0x80502f,
    stone: 0x888888,
    sand: 0xd8c58c,
    wood: 0x80502b,
    leaves: 0x347d36,
    water: 0x367fbd,
    bedrock: 0x303030,
    glass: 0xa9dce5
};

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x87ceeb);
scene.fog = new THREE.Fog(0x87ceeb, 45, 115);

const camera = new THREE.PerspectiveCamera(
    75, innerWidth / innerHeight, 0.1, 200
);

camera.rotation.order = "YXZ";

const renderer = new THREE.WebGLRenderer({
    antialias: false,
    powerPreference: "high-performance"
});

renderer.setSize(innerWidth, innerHeight);
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
renderer.outputColorSpace = THREE.SRGBColorSpace;
document.body.appendChild(renderer.domElement);

const skyLight = new THREE.HemisphereLight(0xc8e5ff, 0x53613a, 1.8);
scene.add(skyLight);

const sun = new THREE.DirectionalLight(0xffffff, 2);
sun.position.set(40, 80, 30);
scene.add(sun);

// ============================================
// WORLD DATA
// ============================================

const chunks = new Map();
const edits = new Map();
const players = new Map();

const socket = typeof io === "function" ? io() : null;

let started = false;
let username = "Player";

const player = new THREE.Vector3(0, 25, 0);
const velocity = new THREE.Vector3();

let yaw = 0;
let pitch = 0;
let grounded = false;
let selectedBlock = "grass";
let elapsed = 0;
let networkClock = 0;

const keys = {};

function key(x, y, z) {
    return `${x},${y},${z}`;
}

function hash(x, z) {
    let n = Math.imul(x, 374761393) + Math.imul(z, 668265263);
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function noise(x, z) {
    const ix = Math.floor(x);
    const iz = Math.floor(z);

    const fx = x - ix;
    const fz = z - iz;

    const a = hash(ix, iz);
    const b = hash(ix + 1, iz);
    const c = hash(ix, iz + 1);
    const d = hash(ix + 1, iz + 1);

    const sx = fx * fx * (3 - 2 * fx);
    const sz = fz * fz * (3 - 2 * fz);

    return THREE.MathUtils.lerp(
        THREE.MathUtils.lerp(a, b, sx),
        THREE.MathUtils.lerp(c, d, sx),
        sz
    );
}

function heightAt(x, z) {
    const hills = noise(x / 35, z / 35);
    const detail = noise(x / 12, z / 12);
    const mountains = noise(x / 85, z / 85);

    return Math.floor(
        6 + hills * 13 + detail * 4 + mountains * 12
    );
}

function treeAt(x, z) {
    const tx = Math.floor(x / 7) * 7 + 3;
    const tz = Math.floor(z / 7) * 7 + 3;

    if (hash(tx, tz) < 0.82) return null;

    return {
        x: tx,
        z: tz,
        ground: heightAt(tx, tz)
    };
}

function getBlock(x, y, z) {
    x = Math.floor(x);
    y = Math.floor(y);
    z = Math.floor(z);

    if (y < 0) return "bedrock";
    if (y >= HEIGHT) return null;

    const k = key(x, y, z);

    if (edits.has(k)) return edits.get(k);

    const h = heightAt(x, z);

    if (y <= h) {
        if (y === h) return h < 10 ? "sand" : "grass";
        if (y > h - 4) return h < 10 ? "sand" : "dirt";
        return "stone";
    }

    const tree = treeAt(x, z);

    if (tree) {
        const dx = x - tree.x;
        const dz = z - tree.z;

        if (dx === 0 && dz === 0 &&
            y > tree.ground && y <= tree.ground + 4) {
            return "wood";
        }

        if (
            Math.abs(dx) <= 2 &&
            Math.abs(dz) <= 2 &&
            y >= tree.ground + 3 &&
            y <= tree.ground + 6 &&
            Math.abs(dx) + Math.abs(dz) < 4
        ) {
            return "leaves";
        }
    }

    return null;
}

// ============================================
// CHUNK MESH GENERATION
// ============================================

const faces = [
    {
        d: [1, 0, 0],
        c: [[1,0,0],[1,1,0],[1,1,1],[1,0,1]],
        shade: 0.82
    },
    {
        d: [-1, 0, 0],
        c: [[0,0,1],[0,1,1],[0,1,0],[0,0,0]],
        shade: 0.82
    },
    {
        d: [0, 1, 0],
        c: [[0,1,1],[1,1,1],[1,1,0],[0,1,0]],
        shade: 1
    },
    {
        d: [0, -1, 0],
        c: [[0,0,0],[1,0,0],[1,0,1],[0,0,1]],
        shade: 0.62
    },
    {
        d: [0, 0, 1],
        c: [[1,0,1],[1,1,1],[0,1,1],[0,0,1]],
        shade: 0.9
    },
    {
        d: [0, 0, -1],
        c: [[0,0,0],[0,1,0],[1,1,0],[1,0,0]],
        shade: 0.9
    }
];

function chunkKey(x, z) {
    return `${x},${z}`;
}

function buildChunk(cx, cz) {
    const id = chunkKey(cx, cz);

    const previous = chunks.get(id);

    if (previous) {
        scene.remove(previous);
        previous.geometry.dispose();
    }

    const positions = [];
    const colors = [];
    const indices = [];

    let vertex = 0;

    const minX = cx * CHUNK;
    const minZ = cz * CHUNK;

    for (let x = minX; x < minX + CHUNK; x++) {
        for (let z = minZ; z < minZ + CHUNK; z++) {
            const top = Math.min(HEIGHT - 1, heightAt(x, z) + 7);

            for (let y = 0; y <= top; y++) {
                const block = getBlock(x, y, z);

                if (!block) continue;

                const base = new THREE.Color(COLORS[block]);

                for (const face of faces) {
                    const [dx, dy, dz] = face.d;

                    if (getBlock(x + dx, y + dy, z + dz)) {
                        continue;
                    }

                    for (const corner of face.c) {
                        positions.push(
                            x + corner[0],
                            y + corner[1],
                            z + corner[2]
                        );

                        colors.push(
                            base.r * face.shade,
                            base.g * face.shade,
                            base.b * face.shade
                        );
                    }

                    indices.push(
                        vertex, vertex + 1, vertex + 2,
                        vertex, vertex + 2, vertex + 3
                    );

                    vertex += 4;
                }
            }
        }
    }

    const geometry = new THREE.BufferGeometry();

    geometry.setAttribute(
        "position",
        new THREE.Float32BufferAttribute(positions, 3)
    );

    geometry.setAttribute(
        "color",
        new THREE.Float32BufferAttribute(colors, 3)
    );

    geometry.setIndex(indices);
    geometry.computeVertexNormals();

    const mesh = new THREE.Mesh(
        geometry,
        new THREE.MeshLambertMaterial({
            vertexColors: true
        })
    );

    mesh.userData.chunk = { cx, cz };

    scene.add(mesh);
    chunks.set(id, mesh);
}

function updateChunks() {
    const cx = Math.floor(player.x / CHUNK);
    const cz = Math.floor(player.z / CHUNK);

    for (let x = cx - RADIUS; x <= cx + RADIUS; x++) {
        for (let z = cz - RADIUS; z <= cz + RADIUS; z++) {
            if (!chunks.has(chunkKey(x, z))) {
                buildChunk(x, z);
            }
        }
    }

    for (const [id, mesh] of chunks) {
        const [x, z] = id.split(",").map(Number);

        if (
            Math.abs(x - cx) > RADIUS + 1 ||
            Math.abs(z - cz) > RADIUS + 1
        ) {
            scene.remove(mesh);
            mesh.geometry.dispose();
            chunks.delete(id);
        }
    }
}

function rebuildAround(x, z) {
    const cx = Math.floor(x / CHUNK);
    const cz = Math.floor(z / CHUNK);

    for (let dx = -1; dx <= 1; dx++) {
        for (let dz = -1; dz <= 1; dz++) {
            const id = chunkKey(cx + dx, cz + dz);

            if (chunks.has(id)) {
                buildChunk(cx + dx, cz + dz);
            }
        }
    }
}

// ============================================
// PLAYER PHYSICS
// ============================================

function collides(x, y, z) {
    const radius = 0.3;
    const bodyHeight = 1.8;

    for (let bx = Math.floor(x - radius);
        bx <= Math.floor(x + radius); bx++) {

        for (let bz = Math.floor(z - radius);
            bz <= Math.floor(z + radius); bz++) {

            for (let by = Math.floor(y);
                by <= Math.floor(y + bodyHeight); by++) {

                if (getBlock(bx, by, bz)) return true;
            }
        }
    }

    return false;
}

function move(dt) {
    const forward = new THREE.Vector3(
        -Math.sin(yaw), 0, -Math.cos(yaw)
    );

    const right = new THREE.Vector3(
        Math.cos(yaw), 0, -Math.sin(yaw)
    );

    const direction = new THREE.Vector3();

    if (keys.KeyW) direction.add(forward);
    if (keys.KeyS) direction.sub(forward);
    if (keys.KeyD) direction.add(right);
    if (keys.KeyA) direction.sub(right);

    if (direction.lengthSq() > 0) direction.normalize();

    const speed = keys.ShiftLeft || keys.ShiftRight ? 9 : 5;

    const nx = player.x + direction.x * speed * dt;
    const nz = player.z + direction.z * speed * dt;

    if (!collides(nx, player.y, player.z)) player.x = nx;
    if (!collides(player.x, player.y, nz)) player.z = nz;

    velocity.y -= 22 * dt;

    const ny = player.y + velocity.y * dt;

    if (!collides(player.x, ny, player.z)) {
        player.y = ny;
        grounded = false;
    } else {
        if (velocity.y < 0) grounded = true;
        velocity.y = 0;
    }

    if (player.y < -5) {
        player.set(0, heightAt(0, 0) + 3, 0);
        velocity.y = 0;
    }

    camera.position.set(player.x, player.y + 1.62, player.z);
    camera.rotation.set(pitch, yaw, 0);
}

// ============================================
// MINING AND BLOCK PLACEMENT
// ============================================

const raycaster = new THREE.Raycaster();
raycaster.far = REACH;

function getTarget() {
    raycaster.setFromCamera(new THREE.Vector2(0, 0), camera);

    const hits = raycaster.intersectObjects(
        [...chunks.values()], false
    );

    return hits.length ? hits[0] : null;
}

function changeBlock(place) {
    const hit = getTarget();
    if (!hit) return;

    const p = hit.point;
    const n = hit.face.normal;

    const offset = place ? 0.01 : -0.01;

    const x = Math.floor(p.x + n.x * offset);
    const y = Math.floor(p.y + n.y * offset);
    const z = Math.floor(p.z + n.z * offset);

    if (y <= 0 || y >= HEIGHT) return;

    if (place) {
        if (
            Math.abs(x - player.x) < 1 &&
            Math.abs(z - player.z) < 1 &&
            y >= player.y &&
            y <= player.y + 2
        ) return;

        edits.set(key(x, y, z), selectedBlock);
    } else {
        if (!getBlock(x, y, z)) return;
        edits.set(key(x, y, z), null);
    }

    rebuildAround(x, z);

    if (socket) {
        socket.emit("blockChange", {
            x, y, z,
            block: place ? selectedBlock : null
        });
    }
}

// ============================================
// MULTIPLAYER
// ============================================

function createPlayer(data) {
    if (!data || !socket || data.id === socket.id) return;

    if (players.has(data.id)) {
        updatePlayer(data);
        return;
    }

    const body = new THREE.Group();

    const skin = new THREE.MeshLambertMaterial({
        color: 0xd9a47a
    });

    const shirt = new THREE.MeshLambertMaterial({
        color: 0x3576d1
    });

    const head = new THREE.Mesh(
        new THREE.BoxGeometry(0.65, 0.65, 0.65),
        skin
    );

    head.position.y = 1.42;

    const torso = new THREE.Mesh(
        new THREE.BoxGeometry(0.7, 0.85, 0.4),
        shirt
    );

    torso.position.y = 0.75;

    body.add(head, torso);
    scene.add(body);

    players.set(data.id, body);
    updatePlayer(data);
}

function updatePlayer(data) {
    const model = players.get(data.id);
    if (!model) return;

    model.position.set(data.x, data.y, data.z);
}

function removePlayer(id) {
    const model = players.get(id);

    if (model) {
        scene.remove(model);
        players.delete(id);
    }
}

if (socket) {
    socket.on("currentPlayers", list => {
        for (const id in list) {
            createPlayer(list[id]);
        }
    });

    socket.on("newPlayer", createPlayer);

    socket.on("playerUpdated", data => {
        createPlayer(data);
    });

    socket.on("playerMoved", data => {
        if (!players.has(data.id)) createPlayer(data);
        updatePlayer(data);
    });

    socket.on("playerLeft", removePlayer);

    socket.on("worldEdits", entries => {
        for (const [k, block] of entries) {
            edits.set(k, block);
        }

        for (const mesh of chunks.values()) {
            const { cx, cz } = mesh.userData.chunk;
            buildChunk(cx, cz);
        }
    });

    socket.on("blockChanged", data => {
        if (!data) return;

        edits.set(key(data.x, data.y, data.z), data.block);
        rebuildAround(data.x, data.z);
    });
}

// ============================================
// USER INTERFACE
// ============================================

function selectSlot(number) {
    const slot = document.querySelectorAll(".slot")[number - 1];

    if (!slot) return;

    document.querySelectorAll(".slot").forEach(item => {
        item.classList.remove("selected");
    });

    slot.classList.add("selected");
    selectedBlock = BLOCKS[number - 1];
}

function updateHUD() {
    const coords = document.getElementById("coordinates");

    if (coords) {
        coords.textContent =
            `X: ${Math.floor(player.x)}  Y: ${Math.floor(player.y)}  Z: ${Math.floor(player.z)}`;
    }
}

// ============================================
// CONTROLS
// ============================================

window.addEventListener("keydown", event => {
    keys[event.code] = true;

    if (event.code.startsWith("Digit")) {
        selectSlot(Number(event.code.slice(5)));
    }

    if (event.code === "Space" && grounded) {
        velocity.y = 8;
        grounded = false;
    }
});

window.addEventListener("keyup", event => {
    keys[event.code] = false;
});

renderer.domElement.addEventListener("click", () => {
    if (started && document.pointerLockElement !== renderer.domElement) {
        renderer.domElement.requestPointerLock();
    }
});

document.addEventListener("mousemove", event => {
    if (document.pointerLockElement !== renderer.domElement) return;

    yaw -= event.movementX * 0.002;
    pitch -= event.movementY * 0.002;

    pitch = THREE.MathUtils.clamp(pitch, -1.5, 1.5);
});

renderer.domElement.addEventListener("mousedown", event => {
    if (!started || document.pointerLockElement !== renderer.domElement) return;

    if (event.button === 0) changeBlock(false);
    if (event.button === 2) changeBlock(true);
});

renderer.domElement.addEventListener("contextmenu", event => {
    event.preventDefault();
});

// ============================================
// START GAME
// ============================================

document.getElementById("playButton")?.addEventListener("click", () => {
    const input = document.getElementById("username");

    username = input?.value.trim().slice(0, 20) || "Player";

    document.getElementById("menu").style.display = "none";
    document.getElementById("hud").style.display = "block";

    player.set(0, heightAt(0, 0) + 2, 0);

    started = true;

    if (socket) socket.emit("join", username);

    renderer.domElement.requestPointerLock();
});

// ============================================
// MAIN LOOP
// ============================================

let previousTime = performance.now();

function animate(now) {
    requestAnimationFrame(animate);

    const dt = Math.min((now - previousTime) / 1000, 0.05);
    previousTime = now;

    if (started) {
        move(dt);
        updateChunks();
        updateHUD();

        networkClock += dt;

        if (socket && networkClock > 0.08) {
            socket.emit("move", {
                x: player.x,
                y: player.y,
                z: player.z
            });

            networkClock = 0;
        }

        elapsed += dt * 0.015;

        const daylight = 0.6 + Math.sin(elapsed) * 0.3;
        sun.intensity = Math.max(0.15, daylight * 2);
    }

    renderer.render(scene, camera);
}

window.addEventListener("resize", () => {
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(innerWidth, innerHeight);
});

updateChunks();
requestAnimationFrame(animate);
