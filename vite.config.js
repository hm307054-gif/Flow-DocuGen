import { defineConfig } from "vite";
import PDF from "pdfkit";
import { readFileSync, readdirSync } from "node:fs";

// Ship only the standard font widths and kerning used by the header. Measuring
// with the local browser font would move a centered logo on different devices.
function headerAdvances() {
  const pdf = new PDF({ autoFirstPage: false })
    .font("Helvetica-Bold")
    .fontSize(1000);
  const chars = Array.from({ length: 224 }, (_, i) =>
    String.fromCharCode(i + 32),
  );
  chars.push(..."€‘’“”–—•");
  const widths = Object.fromEntries(
    chars.map((ch) => [ch, pdf.widthOfString(ch)]),
  );
  for (const a of chars)
    for (const b of chars) {
      const adjustment = pdf.widthOfString(a + b) - widths[a] - widths[b];
      if (adjustment) widths[a + b] = adjustment;
    }
  pdf.end();
  return widths;
}
export default defineConfig({
  plugins: [
    {
      name: "local-pdf-fonts",
      generateBundle() {
        const dir = "node_modules/pdfjs-dist/standard_fonts/";
        for (const fileName of readdirSync(dir)) {
          if (
            !/^(LICENSE_|LiberationSans-(Regular|Bold)\.|FoxitSerif(Bold|Italic)\.)/.test(
              fileName,
            )
          )
            continue;
          this.emitFile({
            type: "asset",
            fileName: "standard_fonts/" + fileName,
            source: readFileSync(dir + fileName),
          });
        }
      },
    },
  ],
  define: { __HEADER_ADVANCES__: JSON.stringify(headerAdvances()) },
  build: { assetsInlineLimit: 0 },
  server: {
    fs: {
      deny: [
        ".env",
        ".env.*",
        "*.{crt,pem,p12,pfx,key,sqlite,enc}",
        "**/.git/**",
        "**/.flow/**",
      ],
    },
  },
});
