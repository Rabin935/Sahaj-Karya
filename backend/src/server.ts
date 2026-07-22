import { app } from "./app";
import { env } from "./config/env";
import { logger } from "./lib/logger";

app.listen(env.port, () => {
  logger.info(`Sahaj-Karya backend listening on http://localhost:${env.port} (${env.nodeEnv})`);
});
