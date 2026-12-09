const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { z } = require('zod');
const User = require('../models/User');
const auth = require('../middleware/auth');

const router = express.Router();

function tokenCookieOptions() {
  const isProduction = process.env.NODE_ENV === 'production';
  return {
    httpOnly: true,
    sameSite: isProduction ? 'none' : 'lax',
    secure: isProduction
  };
}

function setToken(res, id) {
  const token = jwt.sign({ id }, process.env.JWT_SECRET, { expiresIn: '7d' });
  res.cookie('token', token, {
    ...tokenCookieOptions(),
    maxAge: 7 * 24 * 60 * 60 * 1000
  });
}

router.post('/register', async (req, res, next) => {
  try {
    const data = z.object({
      name: z.string().trim().min(2).max(80),
      email: z.string().email(),
      password: z.string().min(8).max(72)
    }).parse(req.body);
    if (await User.findOne({ email: data.email.toLowerCase() })) {
      return res.status(409).json({ message: 'Email already registered' });
    }
    const user = await User.create({
      ...data,
      email: data.email.toLowerCase(),
      password: await bcrypt.hash(data.password, 12)
    });
    setToken(res, user._id);
    res.status(201).json({ user: { id: user._id, name: user.name, email: user.email, role: user.role } });
  } catch (error) { next(error); }
});

router.post('/login', async (req, res, next) => {
  try {
    const data = z.object({ email: z.string().email(), password: z.string().min(1) }).parse(req.body);
    const user = await User.findOne({ email: data.email.toLowerCase() }).select('+password');
    if (!user || !(await bcrypt.compare(data.password, user.password)) || !user.isActive) {
      return res.status(401).json({ message: 'Invalid email or password' });
    }
    setToken(res, user._id);
    res.json({ user: { id: user._id, name: user.name, email: user.email, role: user.role } });
  } catch (error) { next(error); }
});

router.post('/logout', (_req, res) => {
  res.clearCookie('token', tokenCookieOptions());
  res.json({ message: 'Logged out' });
});

router.get('/me', auth, (req, res) => {
  res.json({ user: { id: req.user._id, name: req.user.name, email: req.user.email, role: req.user.role } });
});

module.exports = router;
