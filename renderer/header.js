// A4 coordinates in points, measured from the top left. Both the browser
// preview and the PDF use the same logo box and Helvetica Bold text advance.
export function headerLayout({
  cert,
  ribbon,
  image,
  logoSize = 100,
  textAdvance,
  pageWidth = cert ? 841.89 : 595.28,
}) {
  const centered = cert || ribbon;
  const midY = ribbon ? (cert ? 54 : 50) : cert ? 76 : 62;
  const available = pageWidth - (cert ? 144 : 96);
  const scale = image
    ? Math.min(
        (textAdvance ? 130 : available * 0.76) / image.width,
        (textAdvance ? 48 : 56) / image.height,
      ) *
      (logoSize / 100)
    : 0;
  const width = image ? image.width * scale : 0;
  const height = image ? image.height * scale : 0;
  const gap = image && textAdvance ? 14 : 0;
  const space = available - width - gap;
  let size = cert ? 16 : 15;
  while (size > 10 && textAdvance * size + 1 > space) size -= 0.5;
  const labelWidth = textAdvance ? Math.min(space, textAdvance * size + 1) : 0;
  const x = centered ? (pageWidth - width - gap - labelWidth) / 2 : 48;
  return {
    pageWidth,
    centered,
    midY,
    size,
    labelWidth,
    labelX: x + width + gap,
    wrap: textAdvance * size > space,
    x,
    y: midY - height / 2,
    width,
    height,
    band: ribbon ? (cert ? 102 : 94) : 0,
    padding: ribbon ? 4 : 0,
  };
}
