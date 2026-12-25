import { WebSocketServer, WebSocket } from 'ws';

const GAME_TIME = 50;
const TOTAL_FOOD = 5;

export function setupGameWebSocket(server) {

    const wss = new WebSocketServer({ server });

    let waitingPlayer = null;

    const players = new Map();

    // Enviar mensajes a un jugador
    function send(ws, data) {
        if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify(data));
        }
    }

    // Enviar mensajes a toda la sala
    function broadcast(room, data) {
        room.players.forEach(player => {
            send(player, data);
        });
    }

    // Crear una sala
    function createRoom(player1, player2) {

        const room = {
            players: [player1, player2],

            positions: {
                kika: { x: -300, y: 200 },
                kiko: { x: -300, y: 700 }
            },

            food: new Set(),

            teacup: {
                x: 850,
                y: 910
            },

            finished: {
                kika: false,
                kiko: false
            },

            time: GAME_TIME,

            interval: null,

            paused: false,

            gameOver: false
        };

        players.set(player1, {
            room,
            character: 'kika',
            opponent: player2
        });

        players.set(player2, {
            room,
            character: 'kiko',
            opponent: player1
        });

        send(player1, {
            type: 'start',
            character: 'kika'
        });

        send(player2, {
            type: 'start',
            character: 'kiko'
        });

        startTimer(room);

        return room;
    }

    // Temporizador de la partida
    function startTimer(room) {

        room.interval = setInterval(() => {

            if (room.gameOver) return;

            room.time--;

            broadcast(room, {
                type: 'timer',
                time: room.time
            });

            if (room.time <= 0) {

                room.gameOver = true;

                broadcast(room, {
                    type: 'gameOver',
                    winner: false,
                    reason: 'time'
                });

                closeRoom(room);
            }

        }, 1000);
    }

    // Terminar una sala
    function closeRoom(room) {

        clearInterval(room.interval);

        room.players.forEach(ws => {
            players.delete(ws);
        });
    }

    // Comprobar victoria
    function checkVictory(room) {

        if (
            room.food.size === TOTAL_FOOD &&
            room.finished.kika &&
            room.finished.kiko
        ) {

            room.gameOver = true;

            broadcast(room, {
                type: 'gameOver',
                winner: true,
                score: room.time
            });

            closeRoom(room);
        }
    }

    // Conexiones
    wss.on('connection', (ws) => {

        console.log('Jugador conectado');

        if (
            waitingPlayer &&
            waitingPlayer.readyState === WebSocket.OPEN
        ) {

            const player1 = waitingPlayer;
            const player2 = ws;

            waitingPlayer = null;

            createRoom(player1, player2);

            console.log('Partida creada');

        } else {

            waitingPlayer = ws;

            send(ws, {
                type: 'waiting'
            });
        }

        // Recibir mensajes
        ws.on('message', (message) => {

            const player = players.get(ws);

            if (!player) return;

            const { room, character, opponent } = player;

            if (room.gameOver) return;

            let data;

            try {
                data = JSON.parse(message.toString());
            } catch {
                return;
            }

            switch (data.type) {

                // Movimiento de personajes
                case 'move':

                    if (
                        !Number.isFinite(data.x) ||
                        !Number.isFinite(data.y)
                    ) return;

                    room.positions[character] = {
                        x: data.x,
                        y: data.y
                    };

                    send(opponent, {
                        type: 'playerMoved',
                        character,
                        x: data.x,
                        y: data.y,
                        flipX: data.flipX === true
                    });

                    break;

                // Recoger alimentos
                case 'foodCollected':

                    const validFood = [
                        'pasta',
                        'tomato',
                        'carrot',
                        'meat',
                        'cheese'
                    ];

                    if (!validFood.includes(data.food)) return;

                    if (!room.food.has(data.food)) {

                        room.food.add(data.food);

                        broadcast(room, {
                            type: 'foodCollected',
                            food: data.food,
                            total: room.food.size
                        });

                        checkVictory(room);
                    }

                    break;

                // Mover la taza
                case 'teacupMove':

                    if (
                        !Number.isFinite(data.x) ||
                        !Number.isFinite(data.y)
                    ) return;

                    // Solo Kiko puede sincronizar la taza
                    if (character !== 'kiko') return;

                    room.teacup = {
                        x: data.x,
                        y: data.y
                    };

                    send(opponent, {
                        type: 'teacupMove',
                        x: data.x,
                        y: data.y
                    });

                    break;

                // Llegar a la olla final
                case 'reachedFinal':

                    if (room.food.size !== TOTAL_FOOD) return;

                    room.finished[character] = true;

                    checkVictory(room);

                    break;

                // Salir de la olla final
                case 'leftFinal':

                    room.finished[character] = false;

                    break;
            }
        });

        // Desconexión
        ws.on('close', () => {

            console.log('Jugador desconectado');

            if (waitingPlayer === ws) {
                waitingPlayer = null;
            }

            const player = players.get(ws);

            if (player) {

                send(player.opponent, {
                    type: 'opponentLeft'
                });

                closeRoom(player.room);
            }
        });
    });
}