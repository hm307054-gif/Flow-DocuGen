import React, { useMemo, useState } from "react";
import ReactCrop from "react-image-crop";
import "react-image-crop/dist/ReactCrop.css";
import "./logo.css";
import { Check, RotateCcw } from "lucide-react";
import { logoSizeRange } from "../shared.js";
import { Button, ErrorBox, Modal, Paper } from "./ui";

const fullImage = { unit: "%", x: 0, y: 0, width: 100, height: 100 };
const clamp = (v, min, max) => Math.max(min, Math.min(v, max));

// Scale relative to the selected area, so a small mark in a large upload
// keeps its detail. Only this raster copy is sent with the form.
function makeLogo(image, { x, y, width, height }) {
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");
  let scale = Math.min(1, 512 / width, 160 / height);
  for (;;) {
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    context.imageSmoothingQuality = "high";
    context.drawImage(
      image,
      x,
      y,
      width,
      height,
      0,
      0,
      canvas.width,
      canvas.height,
    );
    const logo = canvas.toDataURL("image/png");
    if (logo.length <= 44000) return logo;
    scale *= 0.8;
  }
}

export async function readLogo(file) {
  if (
    !["image/png", "image/jpeg", "image/webp"].includes(file.type) ||
    file.size > 5 * 1024 * 1024
  )
    throw Error("Choose a PNG, JPG or WebP image up to 5 MB.");
  const image = await createImageBitmap(file).catch(() => {
    throw Error("Could not read this image. Choose another logo.");
  });
  try {
    const logo = makeLogo(image, {
      x: 0,
      y: 0,
      width: image.width,
      height: image.height,
    });
    const source = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(Error("Could not open the original logo."));
      reader.readAsDataURL(file);
    });
    return { logo, source };
  } finally {
    image.close();
  }
}

// Keep the selection proportional on viewport changes. Round the edges only
// when converting to source pixels, including crops at the far right/bottom.
function pixels(crop, w, h) {
  const x = clamp(Math.round((w * crop.x) / 100), 0, w - 1);
  const y = clamp(Math.round((h * crop.y) / 100), 0, h - 1);
  return {
    x,
    y,
    width: clamp(Math.round((w * (crop.x + crop.width)) / 100) - x, 1, w - x),
    height: clamp(Math.round((h * (crop.y + crop.height)) / 100) - y, 1, h - y),
  };
}

function CropNumber({ label, value, min, max, change }) {
  const [draft, setDraft] = useState(null);
  return (
    <label>
      {label}
      <input
        type="number"
        min={min}
        max={max}
        value={draft ?? value}
        onChange={(e) => {
          setDraft(e.target.value);
          if (e.target.value !== "")
            change(clamp(Math.round(e.target.valueAsNumber), min, max));
        }}
        onBlur={() => setDraft(null)}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
        }}
      />
    </label>
  );
}

export function LogoEditor({ template, header, original, close, apply }) {
  const source = original?.source ?? template.logo;
  const [crop, setCrop] = useState(original?.crop ?? fullImage);
  const [size, setSize] = useState(template.logoSize ?? 100);
  const [image, setImage] = useState(null);
  const [error, setError] = useState("");
  const w = image?.naturalWidth,
    h = image?.naturalHeight;
  const area = useMemo(() => image && pixels(crop, w, h), [image, crop, w, h]);
  const logo = useMemo(() => {
    if (!area || crop === (original?.crop ?? fullImage)) return template.logo;
    return makeLogo(image, area);
  }, [image, area, crop, original, template.logo]);

  function setEdge(key, value) {
    const next = { ...area, [key]: value };
    // Allow left/top to be entered first, even with the full image selected.
    next.width = Math.min(next.width, w - next.x);
    next.height = Math.min(next.height, h - next.y);
    setCrop({
      unit: "%",
      x: (next.x * 100) / w,
      y: (next.y * 100) / h,
      width: (next.width * 100) / w,
      height: (next.height * 100) / h,
    });
  }

  return (
    <Modal title="Crop and resize logo" className="logoDialog" close={close}>
      <div className="logoEditor">
        <div className="row between">
          <small>Drag the handles to crop. Drag inside to move.</small>
          <button
            type="button"
            className="row link"
            onClick={() => {
              setCrop(fullImage);
              setSize(100);
            }}
          >
            <RotateCcw size={14} /> Reset
          </button>
        </div>
        <div className="cropStage">
          <ReactCrop
            crop={crop}
            keepSelection
            ruleOfThirds
            minWidth={1}
            minHeight={1}
            style={{ "--crop-aspect": image ? w / h : 1 }}
            onChange={(_, percent) => {
              if (percent.width && percent.height) setCrop(percent);
            }}
          >
            <img
              src={source}
              alt="Logo to crop"
              draggable={false}
              onLoad={(e) => setImage(e.currentTarget)}
              onError={() =>
                setError("Could not open this logo. Try replacing the image.")
              }
            />
          </ReactCrop>
        </div>
        {area && (
          <details className="cropDetails">
            <summary>
              Exact crop{" "}
              <span>
                {area.width} × {area.height} px
              </span>
            </summary>
            <div className="cropInputs">
              {[
                ["x", "Left", 0, w - 1],
                ["y", "Top", 0, h - 1],
                ["width", "Width", 1, w - area.x],
                ["height", "Height", 1, h - area.y],
              ].map(([key, label, min, max]) => (
                <CropNumber
                  key={key}
                  label={label}
                  value={area[key]}
                  min={min}
                  max={max}
                  change={(v) => setEdge(key, v)}
                />
              ))}
            </div>
          </details>
        )}
        <div className="sizeRow">
          <label htmlFor="logo-size">Logo size</label>
          <input
            id="logo-size"
            type="range"
            {...logoSizeRange}
            value={size}
            aria-valuetext={size + "%"}
            onChange={(e) => setSize(e.target.valueAsNumber)}
          />
          <output htmlFor="logo-size">{size}%</output>
        </div>
        <div className="headerSample" aria-label="Header preview" role="img">
          <Paper t={{ ...template, logo, logoSize: size }} header={header} />
        </div>
        <ErrorBox error={error} />
        <div className="row logoActions">
          <button type="button" className="link" onClick={close}>
            Cancel
          </button>
          <Button
            type="button"
            icon={Check}
            disabled={!area || !!error}
            onClick={() => apply({ logo, logoSize: size }, { source, crop })}
          >
            Apply changes
          </Button>
        </div>
      </div>
    </Modal>
  );
}
