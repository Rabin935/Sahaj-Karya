import http from "http";
import { app } from "./app";
import { env } from "./config/env";
import { logger } from "./lib/logger";
import { attachRealtime } from "./realtime/socket";

const server = http.createServer(app);
attachRealtime(server);

server.listen(env.port, () => {
  logger.info(`Sahaj-Karya backend listening on http://localhost:${env.port} (${env.nodeEnv})`);
});
