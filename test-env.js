require('dotenv').config();

console.log('✅ Environment Variables Loaded:');
console.log('PORT:', process.env.PORT);
console.log('DB_HOST:', process.env.DB_HOST);
console.log('JWT_SECRET:', process.env.JWT_SECRET ? '✅ Set' : '❌ Missing');
console.log('CLOUDINARY_CLOUD_NAME:', process.env.CLOUDINARY_CLOUD_NAME);

if (!process.env.JWT_SECRET || !process.env.CLOUDINARY_CLOUD_NAME) {
  console.error('❌ Missing required environment variables!');
} else {
  console.log('🎉 All environment variables configured correctly!');
}