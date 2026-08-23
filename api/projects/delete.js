// /api/projects/delete.js
// Deletes project from Supabase and Cloudinary

import { v2 as cloudinary } from 'cloudinary';
import { createClient } from '@supabase/supabase-js';

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_KEY
);

export default async function handler(req, res) {
  // CORS
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'DELETE') {
    return res.status(405).json({
      success: false,
      error: 'Method not allowed. Use DELETE.',
    });
  }

  try {
    const { projectId, cloudinaryId } = req.body;

    if (!projectId || !cloudinaryId) {
      return res.status(400).json({
        success: false,
        error: 'Missing projectId or cloudinaryId',
      });
    }

    // 1. Delete from Cloudinary
    try {
      await cloudinary.uploader.destroy(cloudinaryId);
    } catch (cloudinaryError) {
      console.error('Cloudinary delete error:', cloudinaryError);
      // Continue anyway - we still want to delete from database
    }

    // 2. Delete from Supabase
    const { error } = await supabase
      .from('projects')
      .delete()
      .eq('id', projectId);

    if (error) {
      console.error('Supabase delete error:', error);
      return res.status(500).json({
        success: false,
        error: 'Failed to delete from database',
      });
    }

    return res.status(200).json({
      success: true,
      message: 'Project deleted successfully',
    });

  } catch (error) {
    console.error('Unexpected error:', error);
    return res.status(500).json({
      success: false,
      error: 'An unexpected error occurred',
    });
  }
}

export const config = {
  api: {
    bodyParser: true,
  },
};