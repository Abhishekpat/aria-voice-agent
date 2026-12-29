// Runs the app on Vercel, which starts the server itself. vercel.json sends /api and /ws here.
import { createApp } from "../server/app.ts";

const { server } = await createApp();
export default server;
