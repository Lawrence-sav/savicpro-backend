// routes/auth.js - Authentication Routes
const express = require('express');
const bcrypt = require('bcryptjs');
const prisma = require('../config/database');
const { generateToken } = require('../middleware/auth');

const router = express.Router();

const formatAdmin = (admin) => ({
  id: admin.id,
  username: admin.username,
  email: admin.email
});

// POST /api/auth/register - Create first admin (run once)
router.post('/register', async (req, res) => {
  try {
    const { username, email, password } = req.body;

    // Validation
    if (!username || !email || !password) {
      return res.status(400).json({ error: 'All fields required' });
    }

    // Check if admin already exists
    const existingAdmin = await prisma.adminUser.findFirst({
      where: {
        OR: [
          { email },
          { username }
        ]
      }
    });

    if (existingAdmin) {
      return res.status(409).json({ error: 'Admin already exists' });
    }

    // Hash password
    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash(password, salt);

    // Create admin
    const admin = await prisma.adminUser.create({
      data: {
        username,
        email,
        passwordHash
      },
      select: {
        id: true,
        username: true,
        email: true
      }
    });

    const token = generateToken(admin.id, username);

    res.status(201).json({
      message: 'Admin created successfully',
      admin: formatAdmin(admin),
      token
    });
  } catch (error) {
    console.error('Registration error:', error);
    res.status(500).json({ error: 'Server error during registration' });
  }
});

// POST /api/auth/login - Admin login (accepts email OR username)
router.post('/login', async (req, res) => {
  try {
    const { username, email, password } = req.body;

    // Validation - accept either email or username
    if ((!username && !email) || !password) {
      return res.status(400).json({ error: 'Email/Username and password required' });
    }

    // Find admin by username OR email
    let admin;
    if (email) {
      admin = await prisma.adminUser.findUnique({
        where: { email }
      });
    } else {
      admin = await prisma.adminUser.findUnique({
        where: { username }
      });
    }

    if (!admin) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    // Verify password
    const validPassword = await bcrypt.compare(password, admin.passwordHash);
    if (!validPassword) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    // Generate token
    const token = generateToken(admin.id, admin.username);

    res.json({
      message: 'Login successful',
      token,
      admin: formatAdmin(admin)
    });
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ error: 'Server error during login' });
  }
});

module.exports = router;
