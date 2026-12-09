const express = require('express');
const User = require('../models/User');
const auth = require('../middleware/auth');

const router = express.Router();
router.use(auth);

router.get('/', async (req, res) => {
  if (req.user.role !== 'ADMIN') return res.status(403).json({ message: 'Admin role required' });
  const users = await User.find().select('-password').sort({ name: 1 });
  res.json(users);
});

router.patch('/:id', async (req, res) => {
  if (req.user.role !== 'ADMIN') return res.status(403).json({ message: 'Admin role required' });
  const allowed = {};
  if (['ADMIN', 'MEMBER'].includes(req.body.role)) allowed.role = req.body.role;
  if (typeof req.body.isActive === 'boolean') allowed.isActive = req.body.isActive;
  const user = await User.findByIdAndUpdate(req.params.id, allowed, { new: true }).select('-password');
  if (!user) return res.status(404).json({ message: 'User not found' });
  res.json(user);
});

module.exports = router;
