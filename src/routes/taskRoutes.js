const express = require('express');
const { z } = require('zod');
const Task = require('../models/Task');
const auth = require('../middleware/auth');

const router = express.Router();
router.use(auth);

const taskSchema = z.object({
  title: z.string().trim().min(3).max(120),
  description: z.string().max(5000).optional().default(''),
  status: z.enum(['Pending', 'In Progress', 'Completed']),
  priority: z.enum(['Low', 'Medium', 'High']),
  dueDate: z.coerce.date(),
  assignedTo: z.string().min(1)
});

router.get('/', async (req, res, next) => {
  try {
    const query = {};
    if (req.user.role !== 'ADMIN') query.assignedTo = req.user._id;
    if (req.query.status) query.status = req.query.status;
    if (req.query.search) query.title = { $regex: req.query.search, $options: 'i' };
    const tasks = await Task.find(query)
      .populate('assignedTo', 'name email role')
      .populate('createdBy', 'name email')
      .sort({ dueDate: 1, createdAt: -1 });
    res.json(tasks);
  } catch (error) { next(error); }
});

router.get('/analytics', async (req, res, next) => {
  try {
    const match = req.user.role === 'ADMIN' ? {} : { assignedTo: req.user._id };
    const tasks = await Task.find(match);
    const count = (status) => tasks.filter((task) => task.status === status).length;
    res.json({
      total: tasks.length,
      pending: count('Pending'),
      inProgress: count('In Progress'),
      completed: count('Completed'),
      byPriority: ['Low', 'Medium', 'High'].map((priority) => ({
        priority, count: tasks.filter((task) => task.priority === priority).length
      })),
      byStatus: ['Pending', 'In Progress', 'Completed'].map((status) => ({
        status, count: count(status)
      }))
    });
  } catch (error) { next(error); }
});

router.post('/', async (req, res, next) => {
  try {
    const data = taskSchema.parse(req.body);
    const task = await Task.create({ ...data, createdBy: req.user._id });
    await task.populate(['assignedTo', 'createdBy']);
    res.status(201).json(task);
  } catch (error) { next(error); }
});

router.get('/:id', async (req, res, next) => {
  try {
    const task = await Task.findById(req.params.id).populate('assignedTo createdBy', 'name email role');
    if (!task) return res.status(404).json({ message: 'Task not found' });
    if (req.user.role !== 'ADMIN' && String(task.assignedTo._id) !== String(req.user._id)) {
      return res.status(403).json({ message: 'Not authorized to view this task' });
    }
    res.json(task);
  } catch (error) { next(error); }
});

router.put('/:id', async (req, res, next) => {
  try {
    const data = taskSchema.partial().parse(req.body);
    const task = await Task.findById(req.params.id);
    if (!task) return res.status(404).json({ message: 'Task not found' });
    if (req.user.role !== 'ADMIN' && String(task.assignedTo) !== String(req.user._id)) {
      return res.status(403).json({ message: 'Not authorized to update this task' });
    }
    Object.assign(task, data);
    await task.save();
    await task.populate(['assignedTo', 'createdBy']);
    res.json(task);
  } catch (error) { next(error); }
});

router.delete('/:id', async (req, res, next) => {
  try {
    if (req.user.role !== 'ADMIN') return res.status(403).json({ message: 'Admin role required' });
    const task = await Task.findByIdAndDelete(req.params.id);
    if (!task) return res.status(404).json({ message: 'Task not found' });
    res.status(204).end();
  } catch (error) { next(error); }
});

module.exports = router;
