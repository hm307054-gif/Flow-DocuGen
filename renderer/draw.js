import { headerLayout } from "./header.js";
import QR from "qrcode";

// Both the interactive preview and the isolated PDF worker use this layout.
export function pageOptions({ kind }) {
  return {
    size: "A4",
    layout: kind === "Certificate" ? "landscape" : "portrait",
    margin: 0,
  };
}
export function drawDocument(pdf, input) {
  const {
    kind,
    design = "Classic",
    title,
    recipient,
    issuer,
    header = issuer,
    logo,
    logoSize = 100,
    color,
    body,
    date,
    id,
    url,
    showQr = true,
    watermark,
  } = input;
  const cert = kind === "Certificate";
  const { width: w, height: h } = pdf.page;
  const ink = "#16263d",
    muted = "#52647c",
    gold = "#b68b47";
  function text(str, x, y, width, size, opts = {}) {
    pdf
      .fillColor(opts.color || ink)
      .font(opts.font || "Helvetica")
      .fontSize(size);
    const options = {
      width,
      align: opts.align || "left",
      lineGap: opts.gap ?? 3,
    };
    // Keep wide names and wrapped body text inside the reserved space.
    while (opts.max && pdf.heightOfString(str, options) > opts.max) {
      if (size <= 10) throw Error("Text does not fit");
      size = Math.max(10, size - 0.5);
      pdf.fontSize(size);
      if (size <= 11) options.lineGap = 2;
    }
    pdf.text(str, x, y, options);
  }
  function line(x, y, to, c = color) {
    pdf.moveTo(x, y).lineTo(to, y).lineWidth(0.8).stroke(c);
  }
  if (watermark) {
    pdf
      .save()
      .rotate(-30, { origin: [w / 2, h / 2] })
      .opacity(0.08);
    text(
      watermark,
      w * 0.08,
      h / 2 - 30,
      w * 0.84,
      Math.min(65, (w * 1.25) / watermark.length),
      { font: "Helvetica-Bold", align: "center", color },
    );
    pdf.restore();
  }
  const modern = design === "Modern",
    ribbon = design === "Ribbon";
  const image = logo
    ? pdf.openImage(
        Uint8Array.from(atob(logo.split(",")[1]), (ch) => ch.charCodeAt(0)),
      )
    : null;
  const layout = headerLayout({
    cert,
    ribbon,
    image,
    logoSize,
    pageWidth: w,
    textAdvance: pdf.font("Helvetica-Bold").fontSize(1).widthOfString(header),
  });
  function drawHeader() {
    const {
      centered,
      midY,
      x,
      y,
      width,
      height,
      padding,
      labelWidth,
      labelX,
      size,
    } = layout;
    if (image) {
      if (padding)
        pdf
          .roundedRect(
            x - padding,
            y - padding,
            width + 2 * padding,
            height + 2 * padding,
            padding,
          )
          .fill("#ffffff");
      pdf.image(image, x, y, { width, height });
    }
    if (header) {
      pdf.font("Helvetica-Bold").fontSize(size);
      const options = {
        width: labelWidth,
        align: centered ? "center" : "left",
      };
      const top = midY - pdf.heightOfString(header, options) / 2;
      pdf
        .fillColor(ribbon ? "#ffffff" : color)
        .text(header, labelX, top, options);
    }
  }
  if (modern) {
    pdf.rect(0, 0, 18, h).fill(color);
    pdf.rect(18, 0, w * 0.27, 11).fill(color);
    pdf
      .save()
      .opacity(0.12)
      .moveTo(w, h - 180)
      .lineTo(w, h)
      .lineTo(w - 200, h)
      .closePath()
      .fill(color)
      .restore();
  } else if (ribbon) {
    pdf.rect(0, 0, w, layout.band).fill(color);
    pdf.rect(0, 0, w, 6).fill(gold);
    pdf.rect(0, h - 9, w, 9).fill(color);
  }
  if (cert) {
    if (!modern && !ribbon) {
      pdf
        .rect(15, 15, w - 30, h - 30)
        .lineWidth(6)
        .stroke(color);
      pdf
        .rect(25, 25, w - 50, h - 50)
        .lineWidth(1)
        .stroke(gold);
      for (const x of [41, w - 41])
        for (const y of [41, h - 41]) {
          pdf.save().translate(x, y);
          for (let i = 0; i < 8; i++)
            pdf.rotate(45).ellipse(0, 6, 3, 11).stroke(gold);
          pdf.restore();
        }
    }
    const center = (str, y, size, opts = {}) =>
      text(str, 72, y, w - 144, size, { align: "center", ...opts });
    drawHeader();
    center(title, 124, Math.min(44, 1100 / title.length), {
      font: modern ? "Helvetica-Bold" : "Times-Bold",
      color,
      max: 80,
    });
    center("P R E S E N T E D   T O", 216, 10, { color: muted });
    center(recipient, 250, Math.min(38, 1040 / recipient.length), {
      font: "Times-Italic",
      max: 62,
    });
    line(180, 309, w - 180, gold);
    center(body, 334, 15, { max: 99, gap: 4 });
    pdf.save().translate(w / 2, 482);
    // Use absolute angles. Repeatedly rotating the current transform
    // accumulates rounding error on the fine strokes of the seal.
    pdf.lineWidth(0.5);
    for (let i = 1; i <= 36; i++)
      pdf.save().rotate(i * 10).ellipse(0, 0, 30, 36).stroke(gold).restore();
    pdf.circle(0, 0, 25).fill(color);
    pdf
      .moveTo(-10, 0)
      .lineTo(-3, 8)
      .lineTo(12, -9)
      .lineWidth(3)
      .stroke("#ffffff");
    pdf.restore();
  } else {
    if (!modern && !ribbon) pdf.rect(0, 0, w, 14).fill(color);
    drawHeader();
    text(title, 48, 111, w - 96, Math.min(31, 720 / title.length), {
      font: modern ? "Helvetica-Bold" : "Times-Bold",
      color,
      max: 70,
    });
    text("PREPARED FOR", 48, 194, w - 96, 9, { color: muted });
    text(recipient, 48, 214, w - 96, 18, { font: "Helvetica-Bold", max: 53 });
    line(48, 278, w - 48);
    text(body, 48, 307, w - 96, 13, { gap: 4, max: 380 });
  }
  const bottom = h - (cert ? 126 : 116);
  if (!cert) line(48, bottom - 20, w - 48, "#d2dae3");
  text("Issued by " + issuer, 55, bottom + 2, 274, 10, {
    font: "Helvetica-Bold",
    color,
    max: 32,
  });
  text("ISSUED  /  " + date, 55, bottom + 37, 280, 10, { color });
  text("ID  " + id, 55, bottom + 55, 280, 10, { color: muted });
  if (showQr) {
    const qr = QR.create(url, { errorCorrectionLevel: "M" }).modules;
    const s = 78 / qr.size,
      x = w - 150;
    pdf.rect(x - 9, bottom - 9, 96, 96).fill("#ffffff");
    for (let r = 0; r < qr.size; r++)
      for (let c = 0; c < qr.size; c++)
        if (qr.get(r, c))
          pdf.rect(x + c * s, bottom + r * s, s + 0.03, s + 0.03);
    pdf.fill("#101b30");
    text("Scan to verify", x - 104, bottom + 33, 92, 10, {
      align: "right",
      color: muted,
    });
  }
  if (pdf.bufferedPageRange().start !== 0) throw Error("Text does not fit");
}
