
const express = require("express");
const http = require("http");
const { Server } = require("socket.io");

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static("public"));

const players = {};

io.on("connection", socket => {
    players[socket.id] = {
        id: socket.id,
        username: "Player",
        x: 0,
        y: 5,
        z: 0
    };

    socket.emit("currentPlayers", players);
    socket.broadcast.emit("newPlayer", players[socket.id]);

    socket.on("join", username => {
        if (typeof username !== "string") return;
        players[socket.id].username = username.slice(0, 20);
        io.emit("playerUpdated", players[socket.id]);
    });

    socket.on("move", position => {
        if (!position) return;

        const { x, y, z } = position;
        if (![x, y, z].every(Number.isFinite)) return;

        if (Math.abs(x) > 500 || Math.abs(z) > 500 ||
            Math.abs(y) > 100) return;

        Object.assign(players[socket.id], { x, y, z });

        socket.broadcast.emit("playerMoved", {
            id: socket.id, x, y, z
        });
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
