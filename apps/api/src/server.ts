import { getEnv } from "./config/env.js";
import { buildApp } from "./app.js";

async function start() {
  const env = getEnv();
  const ctx = await buildApp({ env });

  const shutdown = async () => {
    await ctx.close();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);

  await ctx.app.listen({ port: env.PORT, host: env.HOST });
}

start().catch((err) => {
  console.error("FASTIFY BOOT FAILED:", err);
  process.exit(1);
});