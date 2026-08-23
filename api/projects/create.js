// /api/projects/create.js
// This serverless function handles: File Upload → Cloudinary → Supabase

import { v2 as cloudinary } from 'cloudinary';
import { createClient } from '@supabase/supabase-js';
import formidable from 'formidable';
import fs from 'fs';

// ============================================
// CONFIGURATION
// ============================================

// Configure Cloudinary
cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

// Configure Supabase
const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_KEY // Use service key, NOT anon key
);

// File validation constants
const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10MB
const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

// ============================================
// HELPER: Parse multipart form data
// ============================================
const parseForm = (req) => {
  return new Promise((resolve, reject) => {
    const form = formidable({
      maxFileSize: MAX_FILE_SIZE,
      keepExtensions: true,
    });

    form.parse(req, (err, fields, files) => {
      if (err) reject(err);
      else resolve({ fields, files });
    });
  });
};

// ============================================
// MAIN HANDLER
// ============================================
export default async function handler(req, res) {
  // ============================================
  // 1. HANDLE CORS (Preflight)
  // ============================================
  res.setHeader('Access-Control-Allow-Origin', '*'); // Change to your domain in production
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  // ============================================
  // 2. ONLY ALLOW POST REQUESTS
  // ============================================
  if (req.method !== 'POST') {
    return res.status(405).json({
      success: false,
      error: 'Method not allowed. Use POST.',
    });
  }

  try {
    // ============================================
    // 3. PARSE FORM DATA
    // ============================================
    const { fields, files } = await parseForm(req);

    const title = fields.title?.[0] || fields.title;
    const category = fields.category?.[0] || fields.category;
    const imageFile = files.image?.[0] || files.image;

    // ============================================
    // 4. VALIDATE REQUIRED FIELDS
    // ============================================
    if (!title || !category || !imageFile) {
      return res.status(400).json({
        success: false,
        error: 'Missing required fields: title, category, and image are required.',
      });
    }

    // ============================================
    // 5. VALIDATE FILE TYPE
    // ============================================
    if (!ALLOWED_TYPES.includes(imageFile.mimetype)) {
      return res.status(400).json({
        success: false,
        error: `Invalid file type. Allowed types: ${ALLOWED_TYPES.join(', ')}`,
      });
    }

    // ============================================
    // 6. VALIDATE FILE SIZE
    // ============================================
    if (imageFile.size > MAX_FILE_SIZE) {
      return res.status(400).json({
        success: false,
        error: `File too large. Maximum size is ${MAX_FILE_SIZE / 1024 / 1024}MB.`,
      });
    }

    // ============================================
    // 7. UPLOAD TO CLOUDINARY
    // ============================================
    let cloudinaryResult;
    try {
      cloudinaryResult = await cloudinary.uploader.upload(imageFile.filepath, {
        upload_preset: 'project_uploads', // ← Your preset name
        folder: 'projects/', // Optional if already in preset
        resource_type: 'image',
      });
    } catch (cloudinaryError) {
      console.error('Cloudinary upload error:', cloudinaryError);
      return res.status(500).json({
        success: false,
        error: 'Failed to upload image to Cloudinary. Please try again.',
      });
    } finally {
      // Clean up temporary file
      fs.unlinkSync(imageFile.filepath);
    }

    // ============================================
    // 8. SAVE TO SUPABASE
    // ============================================
    const { data: project, error: supabaseError } = await supabase
      .from('projects')
      .insert([
        {
          title: title,
          category: category,
          image_url: cloudinaryResult.secure_url,
          cloudinary_id: cloudinaryResult.public_id, // Save for future deletions
        },
      ])
      .select()
      .single();

    if (supabaseError) {
      console.error('Supabase insert error:', supabaseError);

      // OPTIONAL: Delete the Cloudinary image if database save fails
      try {
        await cloudinary.uploader.destroy(cloudinaryResult.public_id);
      } catch (cleanupError) {
        console.error('Failed to cleanup Cloudinary image:', cleanupError);
      }

      return res.status(500).json({
        success: false,
        error: 'Failed to save project to database. Please try again.',
      });
    }

    // ============================================
    // 9. SUCCESS RESPONSE
    // ============================================
    return res.status(201).json({
      success: true,
      data: {
        id: project.id,
        title: project.title,
        category: project.category,
        image_url: project.image_url,
        created_at: project.created_at,
      },
      message: 'Project created successfully!',
    });

  } catch (error) {
    // ============================================
    // 10. CATCH-ALL ERROR HANDLER
    // ============================================
    console.error('Unexpected error:', error);
    return res.status(500).json({
      success: false,
      error: 'An unexpected error occurred. Please try again.',
    });
  }
}

// ============================================
// DISABLE NEXT.JS BODY PARSER (for multipart forms)
// ============================================
export const config = {
  api: {
    bodyParser: false,
  },
};