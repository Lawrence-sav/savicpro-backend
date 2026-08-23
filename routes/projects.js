// routes/projects.js - Projects CRUD Operations
const express = require('express');
const prisma = require('../config/database');
const { authenticateToken } = require('../middleware/auth');
const upload = require('../middleware/upload');
const { deleteImage } = require('../utils/cloudinary');

const router = express.Router();

const toDatabaseDate = (value) => {
  if (!value) {
    return null;
  }

  return new Date(`${value}T00:00:00.000Z`);
};

const formatDateOnly = (value) => {
  if (!value) {
    return value;
  }

  return value.toISOString().slice(0, 10);
};

const formatProject = (project) => ({
  id: project.id,
  title: project.title,
  description: project.description,
  category: project.category,
  image_url: project.imageUrl,
  client_name: project.clientName,
  completed_date: formatDateOnly(project.completedDate),
  is_featured: project.isFeatured,
  created_at: project.createdAt,
  updated_at: project.updatedAt
});

// GET /api/projects - Get all projects (PUBLIC)
router.get('/', async (req, res) => {
  try {
    const { category, featured } = req.query;
    
    const where = {};

    if (category) {
      where.category = category;
    }

    if (featured === 'true') {
      where.isFeatured = true;
    }

    const projects = await prisma.project.findMany({
      where,
      orderBy: {
        createdAt: 'desc'
      }
    });

    res.json({
      success: true,
      count: projects.length,
      projects: projects.map(formatProject)
    });
  } catch (error) {
    console.error('Error fetching projects:', error);
    res.status(500).json({ error: 'Failed to fetch projects' });
  }
});

// GET /api/projects/:id - Get single project (PUBLIC)
router.get('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const project = await prisma.project.findUnique({
      where: { id: Number(id) }
    });

    if (!project) {
      return res.status(404).json({ error: 'Project not found' });
    }

    res.json({
      success: true,
      project: formatProject(project)
    });
  } catch (error) {
    console.error('Error fetching project:', error);
    res.status(500).json({ error: 'Failed to fetch project' });
  }
});

// POST /api/projects - Create new project (PROTECTED)
router.post('/', authenticateToken, upload.single('image'), async (req, res) => {
  try {
    const { title, description, category, client_name, completed_date, is_featured } = req.body;

    // Validation
    if (!title || !req.file) {
      return res.status(400).json({ error: 'Title and image are required' });
    }

    const imageUrl = req.file.path; // Cloudinary URL

    const project = await prisma.project.create({
      data: {
        title,
        description: description || null,
        category: category || null,
        imageUrl,
        clientName: client_name || null,
        completedDate: toDatabaseDate(completed_date),
        isFeatured: is_featured === 'true'
      }
    });

    res.status(201).json({
      success: true,
      message: 'Project created successfully',
      project: formatProject(project)
    });
  } catch (error) {
    console.error('Error creating project:', error);
    res.status(500).json({ error: 'Failed to create project' });
  }
});

// PUT /api/projects/:id - Update project (PROTECTED)
router.put('/:id', authenticateToken, upload.single('image'), async (req, res) => {
  try {
    const { id } = req.params;
    const { title, description, category, client_name, completed_date, is_featured } = req.body;

    // Check if project exists
    const existingProject = await prisma.project.findUnique({
      where: { id: Number(id) }
    });
    if (!existingProject) {
      return res.status(404).json({ error: 'Project not found' });
    }

    let imageUrl = existingProject.imageUrl;

    // If new image uploaded, delete old one and use new
    if (req.file) {
      // Extract public_id from old Cloudinary URL to delete
      const oldPublicId = imageUrl.split('/').slice(-2).join('/').split('.')[0];
      await deleteImage(oldPublicId);
      imageUrl = req.file.path;
    }

    const project = await prisma.project.update({
      where: { id: Number(id) },
      data: {
        title: title ?? null,
        description: description ?? null,
        category: category ?? null,
        imageUrl,
        clientName: client_name ?? null,
        completedDate: toDatabaseDate(completed_date),
        isFeatured: is_featured === 'true',
        updatedAt: new Date()
      }
    });

    res.json({
      success: true,
      message: 'Project updated successfully',
      project: formatProject(project)
    });
  } catch (error) {
    console.error('Error updating project:', error);
    res.status(500).json({ error: 'Failed to update project' });
  }
});

// DELETE /api/projects/:id - Delete project (PROTECTED)
router.delete('/:id', authenticateToken, async (req, res) => {
  try {
    const { id } = req.params;

    // Get project to delete image from Cloudinary
    const project = await prisma.project.findUnique({
      where: { id: Number(id) },
      select: { imageUrl: true }
    });
    
    if (!project) {
      return res.status(404).json({ error: 'Project not found' });
    }

    // Delete image from Cloudinary
    const publicId = project.imageUrl.split('/').slice(-2).join('/').split('.')[0];
    await deleteImage(publicId);

    // Delete from database
    await prisma.project.delete({
      where: { id: Number(id) }
    });

    res.json({
      success: true,
      message: 'Project deleted successfully'
    });
  } catch (error) {
    console.error('Error deleting project:', error);
    res.status(500).json({ error: 'Failed to delete project' });
  }
});

module.exports = router;
