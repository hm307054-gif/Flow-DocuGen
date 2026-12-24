import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { dateLabel, merge, fields, samples } from "../shared.js";

export const fieldLabel = (k) =>
  k[0].toUpperCase() + k.slice(1).replaceAll("_", " ");
export const defaults = (keys) =>
  Object.fromEntries(keys.map((k) => [k, samples[k] || fieldLabel(k)]));

// A stable string lets unrelated form changes leave the PDF untouched.
export function pageSource(
  t,
  { header, issuer, values, watermark, reservation, index = 0 },
) {
  const date = reservation?.date ?? dateLabel(Date.now());
  const id = reservation?.ids[index];
  const data = { ...defaults(fields(t)), date, issuer };
  for (const [key, value] of Object.entries(values ?? {})) {
    if (Object.hasOwn(data, key) && value.trim()) data[key] = value.trim();
  }
  return JSON.stringify({
    kind: t.kind,
    design: t.design,
    color: t.color,
    title: t.title.trim() || "Document heading",
    header,
    logo: t.logo,
    logoSize: t.logoSize,
    showQr: t.showQr ?? true,
    issuer,
    recipient: data.recipient,
    body: merge(t, data).trim(),
    watermark: watermark?.trim(),
    date,
    id: id ?? "SAMPLE",
    url: id
      ? reservation.origin + "/verify/" + id
      : location.origin + "/verify",
  });
}

// Keep one raster per form, including when the enlarged view is open.
export function useDocumentPage(source, thumbnail = false) {
  const [result, setResult] = useState(null);
  useEffect(() => {
    if (!source) return;
    const control = new AbortController();
    const { signal } = control;
    const timer = setTimeout(
      async () => {
        try {
          const { renderPreview } = await import("./renderPreview.js");
          signal.throwIfAborted();
          const page = await renderPreview(
            JSON.parse(source),
            thumbnail ? 0.65 : 2,
            signal,
          );
          if (!signal.aborted) setResult({ source, page });
        } catch (err) {
          if (signal.aborted) return;
          const overflow = err.message === "Text does not fit";
          if (!overflow) console.error("PDF preview failed", err);
          setResult({
            source,
            error: overflow
              ? "Shorten the text to fit one page."
              : "Could not load the PDF preview. Please reload and try again.",
          });
        }
      },
      thumbnail ? 0 : 120,
    );
    return () => {
      clearTimeout(timer);
      control.abort();
    };
  }, [source, thumbnail]);
  return source === result?.source ? result : null;
}

export function Thumbnail({ t, issuer, header = t.header ?? issuer }) {
  const container = useRef(null);
  const [visible, setVisible] = useState(false);
  const source = pageSource(t, { header, issuer });
  const result = useDocumentPage(visible ? source : null, true);
  useEffect(() => {
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: "180px" },
    );
    observer.observe(container.current);
    return () => observer.disconnect();
  }, []);
  return (
    <DocumentPage
      source={source}
      result={result}
      container={container}
      thumbnail
    />
  );
}

export function DocumentPage({ source, result, thumbnail = false, container }) {
  const canvas = useRef(null);
  const input = JSON.parse(source);
  const cert = input.kind === "Certificate";
  const ready = !!result?.page;
  const error = result?.error;
  useLayoutEffect(() => {
    if (!result?.page) return;
    const view = canvas.current;
    const { page } = result;
    view.width = page.width;
    view.height = page.height;
    view.getContext("2d", { willReadFrequently: true }).drawImage(page, 0, 0);
  }, [result]);
  return (
    <div
      ref={container}
      className={
        "paper pdfPage " + (cert ? "cert " : "") + (input.design || "Classic")
      }
      aria-busy={!ready && !error}
      data-ready={ready}
      aria-hidden={thumbnail || undefined}
    >
      <canvas
        ref={canvas}
        role="img"
        aria-label={[
          input.header,
          input.title,
          input.recipient,
          input.body,
          "Issued by " + input.issuer,
          input.date,
          input.id,
          input.showQr ? "QR code" : "No QR code",
          input.watermark,
        ]
          .filter(Boolean)
          .join(". ")}
      />
      {!ready && (
        <span className="pageStatus" role={error ? "alert" : "status"}>
          {error || "Preparing preview…"}
        </span>
      )}
    </div>
  );
}
