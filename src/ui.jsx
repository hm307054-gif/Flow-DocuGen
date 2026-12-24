import React, { useState, useEffect, useRef } from "react";
import {
  X,
  Check,
  ShieldCheck,
  Copy,
  ArrowRight,
  ArrowLeft,
  ScanLine,
  UploadCloud,
  FileCheck2,
  AlertCircle,
  LockKeyhole,
} from "lucide-react";
import { presets, dateLabel } from "../shared.js";
import { headerLayout } from "../renderer/header.js";
let refresh;
export async function api(
  path,
  body,
  method = body ? "POST" : "GET",
  retry = true,
) {
  const res = await fetch("/api/" + path, {
    method,
    headers: body ? { "Content-Type": "application/json" } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  if (
    res.status === 401 &&
    retry &&
    !["login", "register", "refresh"].includes(path)
  ) {
    try {
      if (!refresh) {
        // Tabs share the rotating cookie. Serialize renewals across open tabs.
        const renew = () => api("refresh", {}, "POST", false);
        refresh = (
          navigator.locks
            ? navigator.locks.request("flow-session-renewal", renew)
            : renew()
        ).finally(() => (refresh = null));
      }
      await refresh;
      return api(path, body, method, false);
    } catch {
      window.dispatchEvent(new Event("expired"));
      throw Error("Please sign in again.");
    }
  }
  const data = await res.json();
  if (!res.ok)
    throw Object.assign(Error(data.error || "Request failed."), {
      status: res.status,
    });
  return data;
}
export function Brand() {
  return (
    <div className="brand">
      <img src="/flow.svg" alt="" />
      Flow<span>DocuGen</span>
    </div>
  );
}
export function Button({ icon: Icon, children, kind = "", ...props }) {
  return (
    <button className={"btn " + kind} {...props}>
      {Icon && <Icon size={17} />}
      {children}
    </button>
  );
}
export function Field({ label, hint, ...props }) {
  return (
    <label>
      {label}
      <input required {...props} />
      {hint && <small>{hint}</small>}
    </label>
  );
}
export function ErrorBox({ error }) {
  return error ? (
    <p className="error" role="alert">
      <AlertCircle size={17} />
      {error}
    </p>
  ) : null;
}
export function Modal({ title, children, close, wide, className = "" }) {
  const ref = useRef();
  const headingId = React.useId();
  useEffect(() => {
    ref.current.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby={headingId}
      className={wide ? "wide" : className}
      onCancel={(e) => {
        e.stopPropagation();
        close();
      }}
    >
      <div className="row between modalHead">
        <h2 id={headingId}>{title}</h2>
        <button aria-label="Close" className="icon" onClick={close}>
          <X />
        </button>
      </div>
      {children}
    </dialog>
  );
}
export function CopyLink({ url }) {
  const [copied, set] = useState(false);
  return (
    <div className="row copy">
      <input readOnly value={url} onFocus={(e) => e.target.select()} />
      <Button
        type="button"
        icon={copied ? Check : Copy}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(url);
            set(true);
          } catch {
            alert("Select the link and copy it manually.");
          }
        }}
      >
        {copied ? "Copied" : "Copy"}
      </Button>
    </div>
  );
}
const advances = __HEADER_ADVANCES__;
function measureHeader(text) {
  let width = 0;
  for (let i = 0; i < text.length; i++) {
    width += advances[text[i]] ?? advances["?"];
    if (i) width += advances[text[i - 1] + text[i]] ?? 0;
  }
  return width / 1000;
}
// All logo sources are PNGs. The first 24 bytes include the IHDR dimensions.
// Read them synchronously so a new crop never uses the previous image's size.
function logoDimensions(logo) {
  if (!logo) return null;
  const start = logo.indexOf(",") + 1;
  const bytes = Uint8Array.from(atob(logo.slice(start, start + 32)), (ch) =>
    ch.charCodeAt(0),
  );
  const data = new DataView(bytes.buffer);
  return { width: data.getUint32(16), height: data.getUint32(20) };
}
function PaperHeader({ t, header }) {
  const image = React.useMemo(() => logoDimensions(t.logo), [t.logo]);
  const layout = headerLayout({
    cert: t.kind === "Certificate",
    ribbon: t.design === "Ribbon",
    image,
    logoSize: t.logoSize,
    textAdvance: measureHeader(header),
  });
  const unit = (n) => (100 * n) / layout.pageWidth + "cqw";
  return (
    <strong style={{ height: unit(layout.band), "--band-trim": unit(6) }}>
      {t.logo && (
        <img
          src={t.logo}
          alt=""
          style={{
            left: unit(layout.x),
            top: unit(layout.y),
            width: unit(layout.width),
            height: unit(layout.height),
            "--mat": unit(layout.padding),
          }}
        />
      )}
      {header && (
        <span
          style={{
            top: unit(layout.midY),
            left: unit(layout.labelX),
            width: unit(layout.labelWidth),
            fontSize: unit(layout.size),
            textAlign: layout.centered ? "center" : "left",
            whiteSpace: layout.wrap ? "pre-wrap" : "pre",
          }}
        >
          {header}
        </span>
      )}
    </strong>
  );
}
// The certificate frame is a visual reference for the logo's top margin.
const certificateFrame = (
  <svg
    className="certificateFrame"
    viewBox="0 0 841.89 595.28"
    fill="none"
    stroke="#b68b47"
    aria-hidden="true"
  >
    <rect
      x="15"
      y="15"
      width="811.89"
      height="565.28"
      stroke="currentColor"
      strokeWidth="6"
    />
    <rect x="25" y="25" width="791.89" height="545.28" strokeWidth="1" />
    {["41 41", "800.89 41", "41 554.28", "800.89 554.28"].map((point) => (
      <g key={point} transform={"translate(" + point + ")"} strokeWidth="1">
        {Array.from({ length: 8 }, (_, i) => (
          <ellipse
            key={i}
            cy="6"
            rx="3"
            ry="11"
            transform={"rotate(" + i * 45 + ")"}
          />
        ))}
      </g>
    ))}
  </svg>
);
export function Paper({
  t = presets[0],
  recipient = "Alex Morgan",
  issuer = "Northfield Academy",
  header = t.header ?? issuer,
  body,
  watermark,
}) {
  const cert = t.kind === "Certificate";
  return (
    <div
      className={
        "paper c" +
        ["#19386a", "#086659", "#753e70", "#9a4c28"].indexOf(t.color) +
        (cert ? " cert" : "") +
        " " +
        (t.design || "Classic")
      }
      aria-hidden="true"
    >
      {watermark && <i>{watermark}</i>}
      {cert && (!t.design || t.design === "Classic") && certificateFrame}
      <div className="paperInner">
        <b>{t.title}</b>
        <em>{cert ? "P R E S E N T E D   T O" : "PREPARED FOR"}</em>
        <span>{recipient}</span>
        {body ? (
          <div className="paperText">{body}</div>
        ) : (
          <>
            <div className="rule" />
            <div className="rule short" />
            {!cert && (
              <>
                <br />
                <div className="rule" />
                <div className="rule" />
                <div className="rule short" />
              </>
            )}
          </>
        )}
        <div className="seal">
          <Check />
        </div>
        <div className="qr" />
        <div className="sig">
          Issued by
          <br />
          {issuer}
        </div>
      </div>
      <PaperHeader t={t} header={header} />
    </div>
  );
}
export function Auth({ onReady }) {
  const invite = location.pathname.startsWith("/join/")
    ? location.pathname.split("/")[2]
    : null;
  const [create, setCreate] = useState(
      !!invite || localStorage.getItem("returning") !== "yes",
    ),
    [error, E] = useState(""),
    [busy, B] = useState(false),
    [mfa, M] = useState(false);
  async function submit(e) {
    e.preventDefault();
    B(true);
    E("");
    try {
      const data = Object.fromEntries(new FormData(e.currentTarget));
      if (invite) data.invite = invite;
      const res = await api(create ? "register" : "login", data);
      if (res.mfa) {
        M(true);
        return;
      }
      localStorage.setItem("returning", "yes");
      history.replaceState(null, "", "/");
      await onReady();
    } catch (err) {
      E(err.message);
    } finally {
      B(false);
    }
  }
  return (
    <main className="auth">
      <section className="showcase">
        <Brand />
        <div className="pitch">
          <div className="eyebrow">DOCUMENT SECURITY</div>
          <h1>
            Issue with confidence.
            <br />
            <span>Verify in seconds.</span>
          </h1>
          <div className="art">
            <Paper />
            <div className="proof">
              <ShieldCheck size={28} />
              <div>
                Document verified<small>File matches the original</small>
              </div>
            </div>
          </div>
        </div>
        <div className="row foot">
          <LockKeyhole size={15} />
          Encrypted storage &nbsp; · &nbsp; Digital signatures &nbsp; · &nbsp;
          QR verification
        </div>
      </section>
      <section className="access">
        <div className="mobileBrand">
          <Brand />
        </div>
        <form onSubmit={submit} className="stack">
          <div>
            <h1>
              {invite
                ? "Join your team"
                : create
                  ? "Create your workspace"
                  : "Welcome back"}
            </h1>
            <p>
              {create
                ? "Start issuing verifiable PDFs for your organization."
                : "Sign in to manage your documents."}
            </p>
          </div>
          {create && !invite && (
            <Field
              name="organization"
              label="Organization name"
              placeholder="Northfield Academy"
              maxLength={50}
            />
          )}
          <Field
            name="email"
            label="Email address"
            type="email"
            autoComplete="email"
            placeholder="you@organization.com"
            readOnly={mfa}
          />
          <Field
            name="password"
            label="Password"
            type="password"
            autoComplete={create ? "new-password" : "current-password"}
            placeholder={
              create ? "At least 12 characters" : "Enter your password"
            }
            minLength={create ? 12 : 1}
            readOnly={mfa}
          />
          {mfa && (
            <Field
              label="Authenticator code"
              name="code"
              inputMode="numeric"
              autoFocus
              autoComplete="one-time-code"
              maxLength={6}
            />
          )}
          <ErrorBox error={error} />
          <Button disabled={busy}>
            {busy
              ? "Please wait…"
              : create
                ? invite
                  ? "Join workspace"
                  : "Create workspace"
                : "Sign in"}{" "}
            <ArrowRight size={18} />
          </Button>
          {!invite && (
            <center>
              {create ? "Already have an account?" : "New to Flow DocuGen?"}{" "}
              <button
                className="link"
                type="button"
                onClick={() => {
                  setCreate(!create);
                  E("");
                  M(false);
                }}
              >
                {create ? "Sign in" : "Create workspace"}
              </button>
            </center>
          )}
          <a className="verifyEntry" href="/verify">
            <ScanLine size={19} /> Verify a document
          </a>
        </form>
      </section>
    </main>
  );
}
export function Verify() {
  const initial = location.pathname.split("/")[2] || "";
  // Ignore any late lookup or file read after the user changes their selection.
  const revision = useRef(0);
  const [code, set] = useState(initial),
    [doc, D] = useState(null),
    [error, E] = useState(""),
    [match, F] = useState(null);
  function reset(value) {
    revision.current++;
    set(value);
    E("");
    D(null);
    F(null);
    history.replaceState(null, "", "/verify");
  }
  async function lookup(id) {
    const attempt = ++revision.current;
    E("");
    D(null);
    F(null);
    try {
      const key = id.trim().replace(/\/$/, "").split("/").pop();
      if (!/^[a-zA-Z0-9_-]{22}$/.test(key))
        throw Error("Enter the 22-character document ID printed on the PDF.");
      const data = await api("public/" + key);
      if (attempt !== revision.current) return;
      history.replaceState(null, "", "/verify/" + key);
      set(key);
      D(data);
    } catch (err) {
      if (attempt === revision.current) E(err.message);
    }
  }
  useEffect(() => {
    if (initial) lookup(initial);
  }, []);
  async function compare(e) {
    const attempt = ++revision.current;
    const f = e.target.files[0];
    // Re-selecting the same file must fetch the latest revocation status.
    e.target.value = "";
    F(null);
    E("");
    if (!f) return;
    if (f.size > 10000000) {
      E("Choose a PDF under 10 MB.");
      return;
    }
    try {
      const digest = await crypto.subtle.digest(
        "SHA-256",
        await f.arrayBuffer(),
      );
      if (attempt !== revision.current) return;
      const current = await api("public/" + doc.id);
      if (attempt !== revision.current) return;
      D(current);
      F(
        Array.from(new Uint8Array(digest), (x) =>
          x.toString(16).padStart(2, "0"),
        ).join("") === current.digest,
      );
    } catch (err) {
      if (attempt === revision.current) {
        D(null);
        E("Could not confirm the current record. " + err.message);
      }
    }
  }
  return (
    <main className="verifyPage">
      <header className="row between">
        <Brand />
        <a className="row" href="/">
          <ArrowLeft size={16} />
          Workspace
        </a>
      </header>
      <section className="box stack">
        <div className="bigIcon">
          <ScanLine />
        </div>
        <h1>Verify a document</h1>
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault();
            lookup(code);
          }}
        >
          <input
            aria-label="Document ID"
            placeholder="Document ID or verification URL"
            required
            value={code}
            onChange={(e) => reset(e.target.value)}
          />
          <Button>Look up</Button>
        </form>
        <ErrorBox error={error} />
        {doc ? (
          <>
            <div className={doc.revoked ? "error" : "success"}>
              <FileCheck2 />
              {doc.revoked ? "Revoked by issuer" : "Issuance record found"}
            </div>
            <dl>
              {Object.entries({
                "Issued by": doc.issuer,
                ...(doc.workspace && doc.workspace !== doc.issuer
                  ? { Workspace: doc.workspace }
                  : {}),
                Recipient: doc.recipient,
                Type: doc.kind,
                Issued: dateLabel(doc.created),
                "Document ID": doc.id,
              }).map(([k, v]) => (
                <div key={k}>
                  <dt>{k}</dt>
                  <dd>{v}</dd>
                </div>
              ))}
            </dl>
            <div>
              <h3>Check the original file</h3>
              <p>
                A QR code alone cannot confirm the file is unchanged. Compare
                your PDF here in your browser. It stays on this device.
              </p>
            </div>
            <label className="drop">
              <UploadCloud />
              Choose PDF
              <input type="file" accept=".pdf" onChange={compare} />
            </label>
            {match !== null && (
              <div
                role="status"
                className={match && !doc.revoked ? "success" : "error"}
              >
                {match
                  ? doc.revoked
                    ? "File matches, but the document is revoked."
                    : "Exact match with the issued PDF."
                  : "File does not match the issued PDF."}
              </div>
            )}
            <small>
              Issuer names are supplied by workspace members. Confirm the issuer
              independently.
            </small>
          </>
        ) : (
          <p>
            Enter the ID printed beside the issue date, or scan the QR code on a
            Flow DocuGen PDF.
          </p>
        )}
      </section>
    </main>
  );
}
