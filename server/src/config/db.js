import mongoose from 'mongoose';

/**
 * Connect to MongoDB using configured MONGODB_URI.
 * @param {string} [uri]
 */
export async function connectDB(uri = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/presidency_maps') {
  mongoose.set('strictQuery', true);
  await mongoose.connect(uri, {
    serverSelectionTimeoutMS: 15000
  });
  return mongoose.connection;
}
