const path = require("path");
require("dotenv").config({ path: path.join(__dirname, "..", ".env") });
const mongoose = require("mongoose");
const { MarketplaceEventWorker } = require("../services/MarketplaceEventWorker");

async function main() {
  const mongoUri = process.env.DATABASE_URI;
  if (!mongoUri) {
    throw new Error("DATABASE_URI is required to start eventBufferWorker");
  }

  await mongoose.connect(mongoUri, {
    useNewUrlParser: true,
    useUnifiedTopology: true,
  });

  const worker = new MarketplaceEventWorker();
  worker.start();
  console.log(`[EventBufferWorker] Started standalone worker ${worker.workerId}`);

  const shutdown = async (signal) => {
    console.log(`[EventBufferWorker] Received ${signal}, draining in-flight events...`);
    const drain = await worker.stop();
    console.log("[EventBufferWorker] Drain complete:", drain);
    await mongoose.connection.close(false);
    process.exit(0);
  };

  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
}

main().catch((err) => {
  console.error("[EventBufferWorker] Fatal error:", err);
  process.exit(1);
});
