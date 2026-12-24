import { createServer } from "node:net";
import { rmSync } from "node:fs";
import { render } from "./run.js";
const path = "/run/flow/render.sock";
rmSync(path, { force: true });
process.umask(0o077);
const server = createServer({ allowHalfOpen: true }, (s) => {
  let data = "";
  s.setTimeout(20000, () => s.destroy());
  s.on("error", () => s.destroy());
  s.setEncoding("utf8");
  s.on("data", (b) => {
    data += b;
    if (data.length > 100000) s.destroy();
  });
  s.on("end", async () => {
    try {
      s.end(await render(JSON.parse(data)));
    } catch {
      s.destroy();
    }
  });
});
server.maxConnections = 2;
server.listen(path);
