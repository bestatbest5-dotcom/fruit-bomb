const http = require("http");
const fs = require("fs");
const WebSocket = require("ws");

const PORT = 3000;
const MAX_PLAYERS = 8;

const players = {};
const sockets = {};

let hostId = null;
let gameStarted = false;

let currentRound = 0;
let totalRounds = 5;

let bombDuration = 10;
let bombTime = 10;
let bombHolder = null;

let roundTimer = null;
let roundEndTimer = null;

let tempWalls = [];

const FRUITS = {
    apple: ["🍎", "Apple"],
    banana: ["🍌", "Banana"],
    watermelon: ["🍉", "Watermelon"],
    strawberry: ["🍓", "Strawberry"],
    orange: ["🍊", "Orange"],
    pineapple: ["🍍", "Pineapple"],
    kiwi: ["🥝", "Kiwi"],
    grape: ["🍇", "Grape"],
    coconut: ["🥥", "Coconut"],
    peach: ["🍑", "Peach"],
    cherry: ["🍒", "Cherry"],
    mango: ["🥭", "Mango"]
};

const ABILITIES = {
    sprint: ["⚡", "Sprint"],
    invisibility: ["👻", "Invisibility"],
    invert: ["🔄", "Invert"],
    freeze: ["🧊", "Freeze"],
    shield: ["🛡️", "Shield"],
    dash: ["💨", "Dash"],
    teleport: ["🌀", "Teleport"],
    magnet: ["🧲", "Magnet"],
    swap: ["🪄", "Swap"],
    wall: ["🧱", "Wall"],
    secondChance: ["🍀", "Second Chance"]
};

const walls = [
    { x: 300, y: 130, w: 400, h: 35 },
    { x: 120, y: 380, w: 300, h: 35 },
    { x: 180, y: 200, w: 35, h: 180 },
    { x: 780, y: 170, w: 35, h: 250 },
    { x: 460, y: 260, w: 80, h: 80 }
];

const server = http.createServer((req, res) => {

    if (req.url === "/") {

        fs.readFile("index.html", (err, data) => {

            if (err) {

                res.writeHead(500);
                res.end("index.html missing");

                return;
            }

            res.writeHead(200, {
                "Content-Type": "text/html"
            });

            res.end(data);
        });

        return;
    }

    res.writeHead(404);
    res.end("Not found");
});

const wss = new WebSocket.Server({
    server
});

function send(ws, data) {

    if (
        ws &&
        ws.readyState === WebSocket.OPEN
    ) {

        ws.send(JSON.stringify(data));

    }
}

function broadcast(data) {

    const message =
        JSON.stringify(data);

    wss.clients.forEach(ws => {

        if (
            ws.readyState === WebSocket.OPEN
        ) {

            ws.send(message);

        }

    });
}

function alivePlayers() {

    return Object.keys(players)
        .filter(id => players[id].alive)
        .map(Number);

}

function playerCount() {

    return Object.keys(players).length;

}

function allWalls() {

    return [
        ...walls,
        ...tempWalls
    ];

}

function collides(x, y) {

    for (const wall of allWalls()) {

        if (
            x < wall.x + wall.w &&
            x + 40 > wall.x &&
            y < wall.y + wall.h &&
            y + 40 > wall.y
        ) {

            return true;

        }

    }

    return false;
}

function movePlayer(player, x, y) {

    if (!collides(x, player.y)) {

        player.x = x;

    }

    if (!collides(player.x, y)) {

        player.y = y;

    }

}

function randomPosition() {

    for (let i = 0; i < 100; i++) {

        const x =
            Math.random() * 920;

        const y =
            Math.random() * 520;

        if (!collides(x, y)) {

            return { x, y };

        }

    }

    return {
        x: 50,
        y: 50
    };
}

function broadcastLobby() {

    broadcast({

        type: "lobby",

        hostId: hostId,

        players: Object.values(players).map(p => ({

            id: p.id,
            name: p.name,
            fruit: p.fruit,
            ability: p.ability

        })),

        settings: {

            rounds: totalRounds,
            bombTime: bombDuration

        }

    });

}

function broadcastPositions() {

    broadcast({

        type: "positions",

        players: Object.values(players).map(p => ({

            id: p.id,
            x: p.x,
            y: p.y,
            alive: p.alive,
            invisible:
                Date.now() < p.invisibleUntil

        })),

        bombHolder: bombHolder,

        tempWalls: tempWalls

    });

}

function resetRoundPlayer(player) {

    const pos =
        randomPosition();

    player.x = pos.x;
    player.y = pos.y;

    player.alive = true;

    player.abilityUsed = false;

    player.shield = false;

    player.secondChance = false;

    player.speedUntil = 0;

    player.invisibleUntil = 0;

    player.invertUntil = 0;

    player.freezeUntil = 0;

}

function startGame() {

    if (gameStarted) {
        return;
    }

    if (playerCount() < 2) {

        broadcast({

            type: "error",

            message:
                "Need at least 2 players."

        });

        return;

    }

    gameStarted = true;

    currentRound = 0;

    Object.values(players).forEach(p => {

        p.wins = 0;
        p.deaths = 0;
        p.longest = 0;
        p.bombTime = 0;
        p.abilitiesUsed = 0;

    });

    startRound();

}

function startRound() {

    clearInterval(roundTimer);
    clearTimeout(roundEndTimer);

    tempWalls = [];

    if (currentRound >= totalRounds) {

        finishGame();

        return;

    }

    currentRound++;

    Object.values(players).forEach(
        resetRoundPlayer
    );

    const alive =
        alivePlayers();

    bombHolder =
        alive[
            Math.floor(
                Math.random() *
                alive.length
            )
        ];

    bombTime =
        bombDuration;

    broadcast({

        type: "round_start",

        round: currentRound,

        totalRounds: totalRounds,

        bombHolder: bombHolder,

        bombTime: bombTime

    });

    broadcastPositions();

    roundTimer =
        setInterval(() => {

            bombTime -= 0.1;

            if (
                bombHolder &&
                players[bombHolder]
            ) {

                players[bombHolder]
                    .bombTime += 0.1;

            }

            if (bombTime <= 0) {

                bombTime = 0;

                clearInterval(
                    roundTimer
                );

                explode();

                return;

            }

            broadcast({

                type: "bomb_timer",

                time: bombTime

            });

            checkBombTransfer();

        }, 100);

}

function checkBombTransfer() {

    if (!bombHolder) {
        return;
    }

    const holder =
        players[bombHolder];

    if (
        !holder ||
        !holder.alive
    ) {

        return;

    }

    for (
        const id of alivePlayers()
    ) {

        if (id === bombHolder) {
            continue;
        }

        const p =
            players[id];

        const distance =
            Math.hypot(
                p.x - holder.x,
                p.y - holder.y
            );

        if (distance < 42) {

            bombHolder = id;

            broadcast({

                type:
                    "bomb_transfer",

                bombHolder:
                    bombHolder

            });

            return;

        }

    }

}

function explode() {

    if (!bombHolder) {
        return;
    }

    const player =
        players[bombHolder];

    if (!player) {
        return;
    }

    const id =
        bombHolder;

    if (player.shield) {

        player.shield = false;

        bombHolder = null;

        broadcast({

            type: "saved",

            playerId: id,

            kind: "shield"

        });

        setTimeout(
            startRound,
            1500
        );

        return;
    }

    if (player.secondChance) {

        player.secondChance = false;

        bombHolder = null;

        broadcast({

            type: "saved",

            playerId: id,

            kind: "secondChance"

        });

        setTimeout(
            startRound,
            1500
        );

        return;
    }

    player.alive = false;

    player.deaths++;

    bombHolder = null;

    broadcast({

        type: "explosion",

        playerId: id

    });

    broadcastPositions();

    const alive =
        alivePlayers();

    if (alive.length === 1) {

        players[alive[0]].wins++;

    }

    roundEndTimer =
        setTimeout(
            startRound,
            1800
        );

}

function useAbility(player) {

    if (
        !gameStarted ||
        !player.alive ||
        player.abilityUsed
    ) {

        return;

    }

    player.abilityUsed = true;

    player.abilitiesUsed++;

    const time =
        Date.now();

    switch (player.ability) {

        case "sprint":

            player.speedUntil =
                time + 3000;

            break;

        case "invisibility":

            player.invisibleUntil =
                time + 3000;

            break;

        case "invert":

            if (players[bombHolder]) {

                players[bombHolder]
                    .invertUntil =
                    time + 3000;

            }

            break;

        case "freeze":

            if (players[bombHolder]) {

                players[bombHolder]
                    .freezeUntil =
                    time + 2000;

            }

            break;

        case "shield":

            player.shield = true;

            break;

        case "secondChance":

            player.secondChance = true;

            break;

        case "dash": {

            const dx =
                player.lastDX || 0;

            const dy =
                player.lastDY || -1;

            movePlayer(

                player,

                player.x + dx * 140,

                player.y + dy * 140

            );

            break;

        }

        case "teleport": {

            const pos =
                randomPosition();

            player.x = pos.x;
            player.y = pos.y;

            break;

        }

        case "magnet": {

            if (
                players[bombHolder] &&
                bombHolder !== player.id
            ) {

                const holder =
                    players[bombHolder];

                const dx =
                    player.x - holder.x;

                const dy =
                    player.y - holder.y;

                const distance =
                    Math.hypot(dx, dy) || 1;

                if (distance < 400) {

                    holder.x =
                        player.x -
                        dx / distance * 65;

                    holder.y =
                        player.y -
                        dy / distance * 65;

                }

            }

            break;

        }

        case "swap": {

            if (
                players[bombHolder] &&
                bombHolder !== player.id
            ) {

                const holder =
                    players[bombHolder];

                const x =
                    player.x;

                const y =
                    player.y;

                player.x =
                    holder.x;

                player.y =
                    holder.y;

                holder.x = x;
                holder.y = y;

            }

            break;

        }

        case "wall": {

            const wall = {

                x:
                    Math.min(
                        900,
                        player.x + 50
                    ),

                y:
                    player.y,

                w: 90,

                h: 25

            };

            tempWalls.push(wall);

            setTimeout(() => {

                tempWalls =
                    tempWalls.filter(
                        w => w !== wall
                    );

                broadcastPositions();

            }, 5000);

            break;

        }

    }

    broadcast({

        type: "ability_used",

        playerId: player.id,

        ability: player.ability

    });

    broadcastPositions();

}

function finishGame() {

    clearInterval(roundTimer);
    clearTimeout(roundEndTimer);

    gameStarted = false;

    bombHolder = null;

    const results =
        Object.values(players)
            .map(p => ({

                id: p.id,
                name: p.name,
                fruit: p.fruit,

                wins: p.wins,
                deaths: p.deaths,

                longest: p.longest,
                bombTime: p.bombTime,

                abilities:
                    p.abilitiesUsed

            }));

    results.sort(
        (a, b) =>
            b.wins - a.wins ||
            a.deaths - b.deaths
    );

    const winner =
        results[0];

    broadcast({

        type: "game_over",

        winnerId:
            winner?.id ?? null,

        results: results

    });

}

wss.on("connection", ws => {

    let id = null;

    for (
        let i = 1;
        i <= MAX_PLAYERS;
        i++
    ) {

        if (!sockets[i]) {

            id = i;

            break;

        }

    }

    if (!id) {

        send(ws, {
            type: "server_full"
        });

        ws.close();

        return;

    }

    sockets[id] = ws;

    players[id] = {

        id: id,

        name:
            `Player ${id}`,

        fruit:
            "apple",

        ability:
            "sprint",

        x: 50,

        y: 50,

        alive: true,

        wins: 0,

        deaths: 0,

        longest: 0,

        bombTime: 0,

        abilitiesUsed: 0,

        abilityUsed: false,

        shield: false,

        secondChance: false,

        speedUntil: 0,

        invisibleUntil: 0,

        invertUntil: 0,

        freezeUntil: 0,

        lastDX: 0,

        lastDY: -1

    };

    if (hostId === null) {

        hostId = id;

    }

    send(ws, {

        type: "welcome",

        playerId: id,

        hostId: hostId

    });

    broadcastLobby();

    ws.on("message", raw => {

        let data;

        try {

            data =
                JSON.parse(raw);

        } catch {

            return;

        }

        const player =
            players[id];

        if (!player) {
            return;
        }

        if (
            data.type ===
            "set_name"
        ) {

            player.name =
                String(
                    data.name ||
                    ""
                )
                .slice(0, 16);

            if (!player.name) {

                player.name =
                    `Player ${id}`;

            }

            broadcastLobby();

        }

        if (
            data.type ===
            "set_fruit"
        ) {

            if (
                FRUITS[data.fruit]
            ) {

                player.fruit =
                    data.fruit;

                broadcastLobby();

            }

        }

        if (
            data.type ===
            "set_ability"
        ) {

            if (
                ABILITIES[
                    data.ability
                ]
            ) {

                player.ability =
                    data.ability;

                broadcastLobby();

            }

        }

        if (
            data.type ===
            "settings"
        ) {

            if (
                id !== hostId ||
                gameStarted
            ) {

                return;

            }

            totalRounds =
                Math.max(
                    1,
                    Math.min(
                        20,
                        Number(
                            data.rounds
                        ) || 5
                    )
                );

            bombDuration =
                Math.max(
                    3,
                    Math.min(
                        30,
                        Number(
                            data.bombTime
                        ) || 10
                    )
                );

            broadcastLobby();

        }

        if (
            data.type ===
            "start_game"
        ) {

            if (
                id === hostId
            ) {

                startGame();

            }

        }

        if (
            data.type ===
            "ability"
        ) {

            useAbility(player);

        }

        if (
            data.type ===
            "move"
        ) {

            if (
                !gameStarted ||
                !player.alive
            ) {

                return;

            }

            if (
                Date.now() <
                player.freezeUntil
            ) {

                return;

            }

            let dx =
                Number(data.dx) || 0;

            let dy =
                Number(data.dy) || 0;

            const length =
                Math.hypot(dx, dy) || 1;

            dx /= length;
            dy /= length;

            player.lastDX = dx;
            player.lastDY = dy;

            if (
                Date.now() <
                player.invertUntil
            ) {

                dx *= -1;
                dy *= -1;

            }

            let speed = 4.5;

            if (
                Date.now() <
                player.speedUntil
            ) {

                speed *= 2;

            }

            movePlayer(

                player,

                player.x + dx * speed,

                player.y + dy * speed

            );

            broadcastPositions();

        }

    });

    ws.on("close", () => {

        delete sockets[id];
        delete players[id];

        if (
            hostId === id
        ) {

            const remaining =
                Object.keys(players);

            hostId =
                remaining.length
                    ? Number(
                        remaining[0]
                    )
                    : null;

        }

        if (
            playerCount() < 2 &&
            gameStarted
        ) {

            gameStarted = false;

            clearInterval(
                roundTimer
            );

            clearTimeout(
                roundEndTimer
            );

        }

        broadcastLobby();

    });

});

server.listen(PORT, () => {

    console.log("");
    console.log(
        "🍓 FRUIT BOMB DELIVERY"
    );

    console.log(
        `🌐 http://localhost:${PORT}`
    );

    console.log(
        "👥 2-8 PLAYERS"
    );

    console.log(
        "🏆 1-20 ROUNDS"
    );

    console.log("");

});