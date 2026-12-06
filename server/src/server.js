import 'dotenv/config';
import http from 'http';
import { connectDB } from './config/db.js';
import { seedIfEmpty } from './seed/seedDatabase.js';
import { createApp } from './app.js';
import { initSocketHub } from './services/socketHub.js';

const PORT = Number(process.env.PORT) || 5005;

async function startServer() {
  await connectDB();
  const seedStatus = await seedIfEmpty();
  if (seedStatus.seeded) {
    console.log('Database auto-seeded:', seedStatus.counts);
  }

  const { app, allowedOrigins } = createApp();
  const server = http.createServer(app);
  initSocketHub(server, allowedOrigins);

  server.listen(PORT, () => {
    console.log(`Presidency Maps backend listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Presidency Maps server:', err);
  process.exit(1);
});
