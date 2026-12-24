import PDF from "pdfkit";
import { drawDocument, pageOptions } from "./draw.js";
import { randomBytes } from "node:crypto";
if (
  !process.permission ||
  ["net", "fs.write", "child", "worker"].some((k) => process.permission.has(k))
)
  throw Error("Renderer requires restricted process permissions");
let input = "";
// A multibyte character may straddle two writes to the worker.
process.stdin.setEncoding("utf8");
for await (const b of process.stdin) input += b;
const document = JSON.parse(input);
const { password } = document;
const pdf = new PDF({
  ...pageOptions(document),
  ...(password
    ? {
        pdfVersion: "1.7ext3",
        userPassword: password,
        ownerPassword: randomBytes(20).toString("hex"),
        permissions: { printing: "highResolution" },
      }
    : {}),
});
pdf.info = { Title: "Issued document", CreationDate: new Date() };
pdf.pipe(process.stdout);
drawDocument(pdf, document);
pdf.end();
