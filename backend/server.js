const config = require('./config/env');
const { connectDB } = require('./config/db');
const { runSafeArchitectureMigration } = require('./utils/migrateArchitecture');
const app = require('./app');

async function startServer() {
  try {
    await connectDB();
    await runSafeArchitectureMigration();
    console.log('Connected to MongoDB for SAARTH.');

    app.listen(config.port, () => {
      console.log(`SAARTH server running on http://localhost:${config.port}`);
    });
  } catch (err) {
    console.error('Failed to start SAARTH server:', err);
    process.exit(1);
  }
}

startServer();
