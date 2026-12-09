
const express = require("express");
const http = require("http");
const { Server } = require("socket.io");

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static("public"));

const players = {};
const worldEdits = new Map();

const BLOCKS = [
    "grass", "dirt", "stone", "sand",
    "wood", "leaves", "water", "bedrock"
];

io.on("connection", socket => {
    players[socket.id] = {
        id: socket.id,
        username: "Player",
        x: 0,
        y: 24,
        z: 0
    };

    socket.emit("currentPlayers", players);
    socket.emit("worldEdits", [...worldEdits.entries()]);
    socket.broadcast.emit("newPlayer", players[socket.id]);

    socket.on("join", username => {
        if (typeof username !== "string") return;

        players[socket.id].username =
            username.trim().slice(0, 20) || "Player";

        io.emit("playerUpdated", players[socket.id]);
    });

    socket.on("move", position => {
        if (!position) return;

        const { x, y, z } = position;

        if (![x, y, z].every(Number.isFinite)) return;
        if (Math.abs(x) > 100000 || Math.abs(z) > 100000) return;
        if (y < -10 || y > 100) return;

        Object.assign(players[socket.id], { x, y, z });

        socket.broadcast.emit("playerMoved", {
            id: socket.id, x, y, z
        });
    });

    socket.on("blockChange", data => {
        if (!data || !players[socket.id]) return;

        const { x, y, z, block } = data;

        if (![x, y, z].every(Number.isInteger)) return;
        if (Math.abs(x) > 100000 || Math.abs(z) > 100000) return;
        if (y < 1 || y >= 48) return;
        if (block !== null && !BLOCKS.includes(block)) return;

        const player = players[socket.id];
        const dx = x - player.x;
        const dy = y - (player.y + 1);
        const dz = z - player.z;

        if (dx * dx + dy * dy + dz * dz > 100) return;

        const key = `${x},${y},${z}`;

        worldEdits.set(key, block);

        io.emit("blockChanged", { x, y, z, block });
    });

    socket.on("disconnect", () => {
        delete players[socket.id];
        io.emit("playerLeft", socket.id);
    });
});

const PORT = process.env.PORT || 3000;

server.listen(PORT, "0.0.0.0", () => {
    console.log("MINECRAFT NET running on port " + PORT);
});
