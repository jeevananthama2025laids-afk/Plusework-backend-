const express = require('express');
const cookieParser = require('cookie-parser');
const request = require('supertest');
const bcrypt = require('bcryptjs');

jest.mock('../src/models/User', () => ({
  findOne: jest.fn(),
  findById: jest.fn(),
  create: jest.fn()
}));
jest.mock('../src/models/Task', () => ({
  find: jest.fn()
}));

const User = require('../src/models/User');
const Task = require('../src/models/Task');
const authRoutes = require('../src/routes/authRoutes');
const taskRoutes = require('../src/routes/taskRoutes');

const app = express();
app.use(express.json());
app.use(cookieParser());
app.use('/api/auth', authRoutes);
app.use('/api/tasks', taskRoutes);
app.use((error, _req, res, _next) => {
  res.status(error.status || (error.name === 'ZodError' ? 400 : 500)).json({
    message: error.message
  });
});

const userId = '64b000000000000000000001';
const anotherUserId = '64b000000000000000000002';
let users;
let tasks;

function makeTaskQuery(result) {
  const query = {
    populate: jest.fn(() => query),
    sort: jest.fn(() => Promise.resolve(result)),
    then: (resolve, reject) => Promise.resolve(result).then(resolve, reject)
  };
  return query;
}

describe('PulseWorks authentication, dashboard, and analytics APIs', () => {
  beforeAll(() => {
    process.env.JWT_SECRET = 'pulseworks-api-test-secret';
  });

  beforeEach(() => {
    users = new Map();
    tasks = [
      { _id: 'task-1', title: 'Prepare release', assignedTo: userId, status: 'Pending', priority: 'High' },
      { _id: 'task-2', title: 'Review metrics', assignedTo: userId, status: 'Completed', priority: 'Low' },
      { _id: 'task-3', title: 'Other user task', assignedTo: anotherUserId, status: 'In Progress', priority: 'Medium' }
    ];
    jest.clearAllMocks();

    User.findOne.mockImplementation(({ email }) => {
      const result = Promise.resolve([...users.values()].find((user) => user.email === email));
      return {
        select: jest.fn(() => result),
        then: result.then.bind(result)
      };
    });
    User.create.mockImplementation(async (data) => {
      const user = { ...data, _id: userId, role: 'MEMBER', isActive: true };
      users.set(user.email, user);
      return user;
    });
    User.findById.mockImplementation(async (id) => [...users.values()].find((user) => user._id === String(id)));
    Task.find.mockImplementation((filter = {}) => {
      const result = tasks.filter((task) => !filter.assignedTo || task.assignedTo === String(filter.assignedTo));
      return makeTaskQuery(result);
    });
  });

  test('registers a valid user and rejects invalid registration data', async () => {
    const response = await request(app).post('/api/auth/register').send({
      name: 'Taylor User',
      email: 'taylor@example.com',
      password: 'secure-pass-123'
    });

    expect(response.status).toBe(201);
    expect(response.body.user).toMatchObject({ name: 'Taylor User', email: 'taylor@example.com' });
    expect(response.headers['set-cookie'][0]).toContain('token=');
    expect(users.has('taylor@example.com')).toBe(true);

    const invalid = await request(app).post('/api/auth/register').send({
      name: 'T',
      email: 'not-an-email',
      password: 'short'
    });
    expect(invalid.status).toBe(400);
  });

  test('sets cross-site secure auth cookies in production', async () => {
    const previousNodeEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';

    try {
      const response = await request(app).post('/api/auth/register').send({
        name: 'Taylor User',
        email: 'taylor@example.com',
        password: 'secure-pass-123'
      });

      expect(response.status).toBe(201);
      expect(response.headers['set-cookie'][0]).toContain('SameSite=None');
      expect(response.headers['set-cookie'][0]).toContain('Secure');
    } finally {
      process.env.NODE_ENV = previousNodeEnv;
    }
  });

  test('rejects duplicate registrations', async () => {
    users.set('taylor@example.com', { _id: userId, email: 'taylor@example.com' });

    const response = await request(app).post('/api/auth/register').send({
      name: 'Taylor User',
      email: 'taylor@example.com',
      password: 'secure-pass-123'
    });

    expect(response.status).toBe(409);
  });

  test('logs in with valid credentials and rejects an incorrect password', async () => {
    const password = await bcrypt.hash('secure-pass-123', 4);
    users.set('taylor@example.com', {
      _id: userId,
      name: 'Taylor User',
      email: 'taylor@example.com',
      password,
      role: 'MEMBER',
      isActive: true
    });

    const valid = await request(app).post('/api/auth/login').send({
      email: 'taylor@example.com',
      password: 'secure-pass-123'
    });
    expect(valid.status).toBe(200);
    expect(valid.headers['set-cookie'][0]).toContain('token=');

    const invalid = await request(app).post('/api/auth/login').send({
      email: 'taylor@example.com',
      password: 'wrong-password'
    });
    expect(invalid.status).toBe(401);
  });

  test('rejects malformed login requests', async () => {
    const response = await request(app).post('/api/auth/login').send({
      email: 'invalid',
      password: ''
    });
    expect(response.status).toBe(400);
  });

  test('returns only the authenticated user’s dashboard tasks', async () => {
    const agent = request.agent(app);
    await agent.post('/api/auth/register').send({
      name: 'Taylor User',
      email: 'taylor@example.com',
      password: 'secure-pass-123'
    });

    const response = await agent.get('/api/tasks');
    expect(response.status).toBe(200);
    expect(response.body.map((task) => task._id)).toEqual(['task-1', 'task-2']);
    expect(Task.find).toHaveBeenCalledWith({ assignedTo: userId });
  });

  test('requires authentication for the dashboard API', async () => {
    const response = await request(app).get('/api/tasks');
    expect(response.status).toBe(401);
  });

  test('returns user-scoped analytics and rejects invalid authentication', async () => {
    const agent = request.agent(app);
    await agent.post('/api/auth/register').send({
      name: 'Taylor User',
      email: 'taylor@example.com',
      password: 'secure-pass-123'
    });

    const response = await agent.get('/api/tasks/analytics');
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      total: 2,
      pending: 1,
      inProgress: 0,
      completed: 1
    });
    expect(response.body.byPriority).toEqual([
      { priority: 'Low', count: 1 },
      { priority: 'Medium', count: 0 },
      { priority: 'High', count: 1 }
    ]);

    const invalid = await request(app)
      .get('/api/tasks/analytics')
      .set('Cookie', 'token=not-a-valid-token');
    expect(invalid.status).toBe(401);
  });
});
