import { execFile } from "node:child_process";
import { createApp } from "../server/app.js";
const origin = "http://localhost:4120";
const open = () =>
  execFile("explorer.exe", [origin], { windowsHide: true }, () => {});
const running = await fetch(origin + "/health", {
  signal: AbortSignal.timeout(1500),
})
  .then(async (r) => r.ok && (await r.json()).service === "flow-docugen")
  .catch(() => false);
if (running) open();
else {
  const { app, close } = await createApp({
    DATA_DIR: ".flow",
    PUBLIC_URL: origin,
  });
  const server = app.listen(4120, "127.0.0.1", () => {
    console.log("Open " + origin);
    open();
  });
  process.once("SIGINT", () =>
    server.close(async () => {
      await close();
      process.exit(0);
    }),
  );
}
