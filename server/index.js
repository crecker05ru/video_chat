const express = require('express');
const http = require('http');
const WebSocket = require('ws');
const cors = require('cors');
const path = require('path');

const app = express();
const server = http.createServer(app);

app.use(cors());
app.use(express.static(path.join(__dirname, '../client/dist')));

// Создание WebSocket сервера
const wss = new WebSocket.Server({ server });

// Хранилище комнат и пользователей
const rooms = new Map();
const users = new Map();

// Максимальное количество пользователей в комнате
const MAX_USERS_PER_ROOM = 50;

// Генерация уникального ID
let socketIdCounter = 0;

// Обработка WebSocket соединений
wss.on('connection', (ws) => {
  const socketId = `socket_${++socketIdCounter}`
  ws._id = socketId
  
  console.log(`User connected: ${socketId}`);

  ws.on('message', (message) => {
    try {
      const data = JSON.parse(message);
      handleMessage(ws, data);
    } catch (error) {
      console.error('Error parsing message:', error);
    }
  });

  ws.on('close', () => {
    handleDisconnect(ws);
  });

  // Отправка приветственного сообщения
  ws.send(JSON.stringify({ 
    type: 'connected',
    socketId: socketId 
  }));
});

function handleMessage(ws, data) {
  const { type, ...payload } = data;

  switch (type) {
    case 'join-room':
      handleJoinRoom(ws, payload);
      break;
    case 'offer':
      handleOffer(ws, payload);
      break;
    case 'answer':
      handleAnswer(ws, payload);
      break;
    case 'ice-candidate':
      handleIceCandidate(ws, payload);
      break;
    default:
      console.log('Unknown message type:', type);
  }
}

function handleJoinRoom(ws, data) {
  const { roomId, userId, userName } = data;
  
  if (!rooms.has(roomId)) {
    rooms.set(roomId, new Set());
  }
  
  const room = rooms.get(roomId);
  
  // Проверка лимита пользователей
  if (room.size >= MAX_USERS_PER_ROOM) {
    ws.send(JSON.stringify({ type: 'room-full' }));
    return;
  }
  
  // Сохранение информации о пользователе
  users.set(ws, { userId, userName, roomId, socketId: ws._id });
  room.add(ws);
  
  // Уведомление других пользователей о новом участнике
  room.forEach(client => {
    if (client !== ws && client.readyState === WebSocket.OPEN) {
      client.send(JSON.stringify({
        type: 'user-joined',
        socketId: ws._id,
        userId,
        userName
      }));
    }
  });
  
  // Отправка списка существующих пользователей новому участнику
  const existingUsers = Array.from(room)
    .filter(client => client !== ws && client.readyState === WebSocket.OPEN)
    .map(client => ({
      socketId: client._id,
      userId: users.get(client)?.userId,
      userName: users.get(client)?.userName
    }));
  
  ws.send(JSON.stringify({
    type: 'existing-users',
    users: existingUsers
  }));
  
  console.log(`User ${userName} (${ws._id}) joined room ${roomId}`);
}

function handleOffer(ws, data) {
  const { target, offer } = data;
  const user = users.get(ws);
  if (!user) return;
  
  const room = rooms.get(user.roomId);
  if (!room) return;
  
  room.forEach(client => {
    if (client._id === target && client.readyState === WebSocket.OPEN) {
      client.send(JSON.stringify({
        type: 'offer',
        offer,
        sender: ws._id
      }));
    }
  });
}

function handleAnswer(ws, data) {
  const { target, answer } = data;
  const user = users.get(ws);
  if (!user) return;
  
  const room = rooms.get(user.roomId);
  if (!room) return;
  
  room.forEach(client => {
    if (client._id === target && client.readyState === WebSocket.OPEN) {
      client.send(JSON.stringify({
        type: 'answer',
        answer,
        sender: ws._id
      }));
    }
  });
}

function handleIceCandidate(ws, data) {
  const { target, candidate } = data;
  const user = users.get(ws);
  if (!user) return;
  
  const room = rooms.get(user.roomId);
  if (!room) return;
  
  room.forEach(client => {
    if (client._id === target && client.readyState === WebSocket.OPEN) {
      client.send(JSON.stringify({
        type: 'ice-candidate',
        candidate,
        sender: ws._id
      }));
    }
  });
}

function handleDisconnect(ws) {
  const user = users.get(ws);
  if (user) {
    const room = rooms.get(user.roomId);
    if (room) {
      room.delete(ws);
      
      // Уведомление других пользователей об отключении
      room.forEach(client => {
        if (client.readyState === WebSocket.OPEN) {
          client.send(JSON.stringify({
            type: 'user-left',
            socketId: ws._id
          }));
        }
      });
      
      // Удаление комнаты если она пустая
      if (room.size === 0) {
        rooms.delete(user.roomId);
      }
    }
    
    users.delete(ws);
    console.log(`User ${user.userName} (${ws._id}) disconnected`);
  }
}

const PORT = process.env.PORT || 3001;
server.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});