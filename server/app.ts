// Builds the whole app: the database, the web pages, the API and the call socket.
import { createServer } from "node:http";
import { CallServer } from "./calls.ts";
import { config } from "./config.ts";
import { Database } from "./db.ts";
import { handleHttp } from "./http.ts";

export async function createApp() {
  const db = await Database.open({ localDir: ".data", ...(config.databaseUrl && { url: config.databaseUrl }) });
  const calls = new CallServer(db);
  const server = createServer((request, response) => void handleHttp(request, response, db, calls));
  calls.attach(server);
  return { server, calls, db };
}
