import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { connect } from "node:net";
export function render(data, socket) {
  return new Promise((done, fail) => {
    const entry = fileURLToPath(new URL("./pdf.js", import.meta.url));
    const child = socket
      ? connect(socket)
      : spawn(
          process.execPath,
          [
            "--max-old-space-size=128",
            "--permission",
            "--allow-fs-read=" + resolve("node_modules"),
            "--allow-fs-read=" + entry,
            "--allow-fs-read=" +
              fileURLToPath(new URL("./draw.js", import.meta.url)),
            "--allow-fs-read=" +
              fileURLToPath(new URL("./header.js", import.meta.url)),
            entry,
          ],
          {
            env: { SystemRoot: process.env.SystemRoot || "" },
            windowsHide: true,
          },
        );
    const timer = setTimeout(() => {
      stop();
      fail(Error("Renderer timeout"));
    }, 15000);
    function stop() {
      if (socket) child.destroy();
      else child.kill();
    }
    const input = socket ? child : child.stdin,
      output = socket ? child : child.stdout;
    const chunks = [];
    let n = 0;
    output.on("data", (b) => {
      n += b.length;
      if (n > 3000000) stop();
      else chunks.push(b);
    });
    child.stderr?.resume();
    child.on("error", fail);
    input.on("error", fail);
    output.on("error", fail);
    child.on("close", (code) => {
      clearTimeout(timer);
      const bytes = Buffer.concat(chunks);
      if (
        code ||
        n > 3000000 ||
        !bytes.toString("ascii", 0, 5).startsWith("%PDF-") ||
        !bytes.subarray(-12).includes("%%EOF")
      )
        fail(Error("Rendering failed"));
      else done(bytes);
    });
    input.end(JSON.stringify(data));
  });
}
