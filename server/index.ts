// Starts everything: the database, the web pages, the API and the call socket.
import { createServer } from "node:http";
import { config, missingKeys } from "./config.ts";
import { Database } from "./db.ts";
import { handleHttp } from "./http.ts";
import { CallServer } from "./calls.ts";

const db = await Database.open({ localDir: ".data", ...(config.databaseUrl && { url: config.databaseUrl }) });
const calls = new CallServer(db);
const server = createServer((request, response) => void handleHttp(request, response, db, calls));
calls.attach(server);

server.listen(config.port, () => {
  console.log(`Aria is ready on http://localhost:${config.port}`);
  console.log(`Database: ${config.databaseUrl ? "hosted Postgres" : "embedded, in .data/"}`);
  if (missingKeys().length > 0) console.warn(`Calls are off until .env has: ${missingKeys().join(", ")}`);
});

/** Hosts send SIGTERM before a restart. Live calls are saved first. */
for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.once(signal, () => void calls.stop().then(() => db.close()).finally(() => process.exit(0)));
}
