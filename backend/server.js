require('dotenv').config({ quiet: true });

const app = require('./app');
const { connectDB } = require('./config/db');
const ensureSecrets = require('./config/secrets');
const { getStorage } = require('./config/storage');

const port = Number(process.env.PORT) || 5000;

const startServer = async () => {
  ensureSecrets();
  getStorage();
  await connectDB();

  app.listen(port, () => {
    console.log(`TrueCert backend listening on port ${port}`);
  });
};

startServer().catch((error) => {
  console.error('Failed to start backend server:', error.message);
  process.exit(1);
});
