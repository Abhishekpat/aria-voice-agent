// Runs the app on a laptop, or on any host that keeps a server running.
import { createApp } from "./app.ts";
import { config, missingKeys } from "./config.ts";

const { server, calls, db } = await createApp();

server.listen(config.port, () => {
  console.log(`Aria is ready on http://localhost:${config.port}`);
  console.log(`Database: ${config.databaseUrl ? "hosted Postgres" : "embedded, in .data/"}`);
  if (missingKeys().length > 0) console.warn(`Calls are off until .env has: ${missingKeys().join(", ")}`);
});

/** Hosts send SIGTERM before a restart. Live calls are saved first. */
for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.once(signal, () => void calls.stop().then(() => db.close()).finally(() => process.exit(0)));
}
