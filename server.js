require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const { z } = require('zod');
const http = require('http');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const allowedOrigins = new Set([
  process.env.CLIENT_ORIGIN || 'http://localhost:5173',
  'http://localhost:5173',
  'http://127.0.0.1:5173'
]);
const corsOptions = {
  origin(origin, callback) {
    if (!origin || allowedOrigins.has(origin)) return callback(null, true);
    callback(new Error('Origin not allowed by CORS'));
  },
  credentials: true
};
const io = new Server(server, { cors: corsOptions });

app.use(helmet());
app.use(cors(corsOptions));
app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());
app.use('/api/', rateLimit({ windowMs: 15 * 60 * 1000, max: 300 }));

app.use('/api/auth', require('./src/routes/authRoutes'));
app.use('/api/tasks', require('./src/routes/taskRoutes'));
app.use('/api/users', require('./src/routes/userRoutes'));

app.get('/api/health', (_req, res) => res.json({ status: 'ok' }));

app.use((error, _req, res, _next) => {
  if (error instanceof z.ZodError) {
    return res.status(400).json({ message: error.issues[0]?.message || 'Invalid input', errors: error.issues });
  }
  if (error?.name === 'CastError') return res.status(400).json({ message: 'Invalid identifier' });
  console.error(error);
  res.status(error.status || 500).json({ message: error.message || 'Internal server error' });
});

io.on('connection', (socket) => {
  socket.on('join', (room) => socket.join(room));
  socket.on('disconnect', () => {});
});

async function start() {
  await mongoose.connect(process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/pulseworks');
  const port = Number(process.env.PORT) || 5000;
  server.listen(port, () => console.log(`PulseWorks API listening on http://localhost:${port}`));
}

start().catch((error) => {
  console.error('Failed to start API:', error.message);
  process.exit(1);
});
