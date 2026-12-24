import React, { useState, useRef, useEffect } from "react";
import {
  Check,
  FilePlus2,
  Save,
  Upload,
  Crop,
  Download,
  ShieldCheck,
  Lock,
  Send,
  Trash2,
  ChevronLeft,
  ChevronRight,
  Maximize2,
} from "lucide-react";
import Papa from "papaparse";
import { LogoEditor, readLogo } from "./LogoEditor";
import { Button, Modal, Field, ErrorBox, api, CopyLink } from "./ui";
import {
  DocumentPage,
  useDocumentPage,
  pageSource,
  fieldLabel as labels,
  defaults,
} from "./DocumentPage";
import {
  kinds,
  palette,
  fields,
  designs,
  samples as sample,
} from "../shared.js";
export function BuildForm({ mode, initial, w, close, complete }) {
  const edit = mode !== "generate";
  const updating = mode === "edit";
  const bodyInput = useRef(null);
  const qrHint = React.useId();
  const logoInput = useRef(null);
  const csvRevision = useRef(0);
  const [readingLogo, setReadingLogo] = useState(false);
  const [logoError, setLogoError] = useState("");
  const [original, setOriginal] = useState(null);
  const [editingLogo, setEditingLogo] = useState(false);
  const [hideName, setHideName] = useState(false);
  const [visibility, setVisibility] = useState("personal");
  const [reservation, setReservation] = useState(null);
  const [revision, renew] = useState(0);
  const [previewError, setPreviewError] = useState("");
  const [expanded, setExpanded] = useState(false);
  const [zoom, setZoom] = useState(false);
  const [rowIndex, setRowIndex] = useState(0);
  useEffect(() => {
    if (edit) return;
    let cancelled = false;
    setPreviewError("");
    api("preview", {})
      .then((result) => {
        if (!cancelled) setReservation(result);
      })
      .catch((err) => {
        if (!cancelled) setPreviewError(err.message);
      });
    return () => {
      cancelled = true;
    };
  }, [edit, revision]);
  const [t, T] = useState(initial || w.templates[0]),
    [values, V] = useState({}),
    [batch, A] = useState(false),
    [rows, R] = useState([]),
    [watermark, W] = useState(""),
    [locked, L] = useState(false),
    [error, E] = useState(""),
    [busy, B] = useState(false);
  const keys = fields(t);
  const headerText = hideName ? "" : (t.header ?? w.organization);
  const branding = {
    header: headerText.trim(),
    logo: t.logo ?? null,
    logoSize: t.logoSize ?? 100,
    showQr: t.showQr ?? true,
  };
  const issuer = (t.issuer ?? w.organization).trim();
  const index = batch && rows.length ? rowIndex : 0;
  const current = batch ? rows[index] : values;
  const sampleValues =
    edit || !issuer || keys.some((k) => !current?.[k]?.trim());
  const source = pageSource(t, {
    header: branding.header,
    issuer: issuer || "Issuer name",
    values: current,
    watermark,
    reservation,
    index,
  });
  const result = useDocumentPage(edit || reservation ? source : null);
  const ready = !!result?.page;
  const rowPicker = batch && rows.length > 1 && (
    <div className="row previewRows">
      <button
        className="icon"
        type="button"
        aria-label="Previous row"
        disabled={!index}
        onClick={() => setRowIndex(index - 1)}
      >
        <ChevronLeft size={18} />
      </button>
      <span aria-live="polite">
        Row {index + 1} of {rows.length}
      </span>
      <button
        className="icon"
        type="button"
        aria-label="Next row"
        disabled={index === rows.length - 1}
        onClick={() => setRowIndex(index + 1)}
      >
        <ChevronRight size={18} />
      </button>
    </div>
  );
  const update = (k) => (e) => T({ ...t, [k]: e.target.value });
  async function uploadLogo(e) {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file) return;
    setReadingLogo(true);
    setLogoError("");
    try {
      const { logo, source } = await readLogo(file);
      setOriginal({ source });
      // Let the first logo replace the automatic name. Keep custom names
      // and respect the current layout when replacing an existing logo.
      if (!t.logo && branding.header === w.organization) setHideName(true);
      T((current) => ({ ...current, logo, logoSize: 100 }));
    } catch (err) {
      setLogoError(err.message);
    } finally {
      setReadingLogo(false);
    }
  }
  const documentFields = (
    <>
      {edit && (
        <Field
          label="Document heading"
          placeholder="Title printed on the PDF"
          maxLength={56}
          value={t.title}
          onChange={update("title")}
        />
      )}
      <Field
        label="Header text"
        required={false}
        maxLength={50}
        value={headerText}
        disabled={readingLogo}
        placeholder={
          t.logo
            ? "Add a name beside the logo (optional)"
            : "Name above the title (optional)"
        }
        onChange={(e) => {
          setHideName(false);
          update("header")(e);
        }}
      />
      <div className="logoField">
        <input
          ref={logoInput}
          type="file"
          aria-label="Header logo"
          accept="image/png,image/jpeg,image/webp"
          onChange={uploadLogo}
          disabled={readingLogo || busy}
          hidden
        />
        <div className="row wrap">
          {t.logo && <img alt="Current logo" src={t.logo} />}
          {t.logo && (
            <button
              type="button"
              className="row link cropLogo"
              disabled={readingLogo || busy}
              onClick={() => {
                setLogoError("");
                setEditingLogo(true);
              }}
            >
              <Crop size={16} />
              Crop and resize
            </button>
          )}
          <button
            type="button"
            className="row link"
            aria-label={t.logo ? "Replace logo" : "Add logo"}
            disabled={readingLogo || busy}
            onClick={() => logoInput.current.click()}
          >
            {!t.logo && <Upload size={16} />}
            {readingLogo ? "Preparing logo…" : t.logo ? "Replace" : "Add logo"}
          </button>
          {t.logo && (
            <button
              type="button"
              className="link"
              aria-label="Remove logo"
              disabled={readingLogo || busy}
              onClick={() => {
                setLogoError("");
                setHideName(false);
                setOriginal(null);
                T({ ...t, logo: null, logoSize: 100 });
              }}
            >
              Remove
            </button>
          )}
        </div>
        {t.logo ? (
          <div className="segments" role="group" aria-label="Header layout">
            <button
              type="button"
              className={!branding.header ? "selected" : ""}
              aria-pressed={!branding.header}
              disabled={readingLogo || busy}
              onClick={() => setHideName(true)}
            >
              Logo only
            </button>
            <button
              type="button"
              className={branding.header ? "selected" : ""}
              aria-pressed={!!branding.header}
              disabled={readingLogo || busy}
              onClick={() => {
                setHideName(false);
                if (!t.header?.trim()) T({ ...t, header: w.organization });
              }}
            >
              Logo and text
            </button>
          </div>
        ) : (
          <small>PNG, JPG or WebP up to 5 MB</small>
        )}
        <ErrorBox error={logoError} />
      </div>
      <Field
        label="Issued by"
        maxLength={50}
        value={t.issuer ?? w.organization}
        placeholder="Issuer name"
        onChange={update("issuer")}
      />
      <small className="issuerHint">
        {edit
          ? "Saved as defaults."
          : batch
            ? "Applies to every row in this batch."
            : "Applies to this PDF only."}{" "}
        The issuer name is public on the verification page.
      </small>
      <div className="qrOption">
        <label className="row between">
          Show QR code
          <input
            type="checkbox"
            role="switch"
            aria-describedby={qrHint}
            checked={branding.showQr}
            disabled={busy}
            onChange={(e) => T({ ...t, showQr: e.target.checked })}
          />
        </label>
        <small id={qrHint}>
          {edit
            ? "Saved with this template. You can change it when generating."
            : batch
              ? "Applies to every PDF in this batch."
              : "Applies to this PDF only."}
        </small>
      </div>
    </>
  );
  function insertToken(k) {
    const input = bodyInput.current;
    const start = input.selectionStart,
      end = input.selectionEnd;
    const value = "{{" + k + "}}";
    const body = t.body.slice(0, start) + value + t.body.slice(end);
    if (body.length > 900) {
      E("Shorten the body before adding another field.");
      return;
    }
    T({ ...t, body });
    requestAnimationFrame(() => {
      input.focus();
      input.setSelectionRange(start + value.length, start + value.length);
    });
  }
  async function csv(e) {
    const revision = ++csvRevision.current;
    setRowIndex(0);
    R([]);
    E("");
    const f = e.target.files[0];
    if (!f) return;
    try {
      if (f.size > 100000) throw Error("Use a CSV smaller than 100 KB.");
      const content = await f.text();
      if (revision !== csvRevision.current) return;
      const result = Papa.parse(content, {
        header: true,
        skipEmptyLines: "greedy",
        delimiter: ",",
        transformHeader: (x) => x.trim(),
      });
      if (
        result.errors.length ||
        keys.length !== result.meta.fields.length ||
        keys.some((k) => !result.meta.fields.includes(k))
      )
        throw Error("Use the exact column names in the sample CSV.");
      if (
        result.data.length < 1 ||
        result.data.length > 25 ||
        result.data.some((r) => keys.some((k) => !r[k]?.trim()))
      )
        throw Error("Use 1–25 complete rows with no empty fields.");
      R(result.data);
    } catch (err) {
      if (revision === csvRevision.current) E(err.message);
    }
  }
  async function submit(e) {
    e.preventDefault();
    if (readingLogo || busy || (!edit && !ready)) return;
    E("");
    B(true);
    try {
      if (edit) {
        const { name, kind, title, body, color, design } = t;
        const input = {
          name,
          kind,
          title,
          color,
          design,
          body,
          ...branding,
          issuer,
        };
        if (updating)
          await api(
            "templates/" + initial.id,
            { ...input, version: initial.version },
            "PUT",
          );
        else await api("templates", { ...input, visibility });
      } else {
        const password = locked
          ? e.currentTarget.elements.password.value
          : undefined;
        await api("jobs", {
          preview: reservation.ticket,
          template: t.id,
          templateVersion: t.version,
          ...branding,
          issuer,
          rows: batch ? rows : [values],
          watermark: watermark.trim() || undefined,
          password,
        });
      }
      await complete(
        updating
          ? "Changes saved"
          : edit
            ? "Template saved"
            : "Generation queued",
        edit
          ? visibility === "personal"
            ? "Custom"
            : "Templates"
          : "Documents",
      );
    } catch (err) {
      if (err.status === 412) {
        setReservation(null);
        renew((n) => n + 1);
      }
      E(err.message);
    } finally {
      B(false);
    }
  }
  return (
    <Modal
      title={
        updating
          ? "Edit my template"
          : edit
            ? "Create a template"
            : "Generate documents"
      }
      wide
      close={close}
    >
      <form className="split" onSubmit={submit}>
        <section className="stack">
          {edit ? (
            <>
              <Field
                label="Template name"
                placeholder="e.g. Summer internship"
                maxLength={48}
                value={t.name}
                onChange={update("name")}
              />
              <label>
                Layout
                <select value={t.kind} onChange={update("kind")}>
                  {kinds.map((k) => (
                    <option key={k}>{k}</option>
                  ))}
                </select>
              </label>
              {documentFields}
              <label>
                Design
                <select
                  value={t.design || designs[0]}
                  onChange={update("design")}
                >
                  {designs.map((d) => (
                    <option key={d}>{d}</option>
                  ))}
                </select>
              </label>
              <label>
                Body
                <textarea
                  ref={bodyInput}
                  aria-label="Body"
                  placeholder="Write your text here. Add fields like {{course}} for values that change each time."
                  rows={7}
                  required
                  maxLength={900}
                  value={t.body}
                  onChange={update("body")}
                />
                <small>
                  Use plain text with fields like {"{{course}}"}. Recipient is
                  included automatically. Use {"{{issuer}}"} to insert the name
                  from Issued by.
                  {t.kind === "Certificate"
                    ? " Up to 4 lines and 290 characters after merging."
                    : " Up to 18 lines and 1,100 characters after merging."}
                </small>
              </label>
              <div className="row wrap">
                {[
                  "recipient",
                  "date",
                  "issuer",
                  t.kind === "Certificate"
                    ? "course"
                    : t.kind === "Contract"
                      ? "scope"
                      : "amount",
                ].map((k) => (
                  <button
                    type="button"
                    className="chip"
                    key={k}
                    onClick={() => insertToken(k)}
                  >
                    {"{{" + k + "}}"}
                  </button>
                ))}
              </div>
              <div className="row">
                Accent{" "}
                {palette.map((c, i) => (
                  <button
                    aria-label={["Blue", "Green", "Plum", "Copper"][i]}
                    aria-pressed={t.color === c}
                    key={c}
                    type="button"
                    className={"swatch c" + i}
                    onClick={() => T({ ...t, color: c })}
                  >
                    {t.color === c && <Check size={15} />}
                  </button>
                ))}
              </div>
              {mode === "template" ? (
                <label>
                  Save to
                  <select
                    value={visibility}
                    onChange={(e) => setVisibility(e.target.value)}
                  >
                    <option value="personal">Only me — My templates</option>
                    <option value="workspace">
                      Workspace — shared with my team
                    </option>
                  </select>
                </label>
              ) : (
                <small className="row">
                  <Lock size={15} />
                  Only you can view and edit this template.
                </small>
              )}
            </>
          ) : (
            <>
              <label>
                Template
                <select
                  value={t.id}
                  disabled={readingLogo || busy}
                  onChange={(e) => {
                    T(w.templates.find((x) => x.id === e.target.value));
                    csvRevision.current++;
                    setOriginal(null);
                    setLogoError("");
                    setHideName(false);
                    V({});
                    R([]);
                    E("");
                  }}
                >
                  {kinds.map((k) => (
                    <optgroup key={k} label={k + "s"}>
                      {w.templates
                        .filter((x) => x.kind === k)
                        .map((x) => (
                          <option key={x.id} value={x.id}>
                            {x.name}
                            {x.owner
                              ? " (only me)"
                              : x.org
                                ? " (workspace)"
                                : ""}
                          </option>
                        ))}
                    </optgroup>
                  ))}
                </select>
              </label>
              <div className="segments">
                {["Single document", "Bulk CSV"].map((v, i) => (
                  <button
                    type="button"
                    className={batch === !!i ? "selected" : ""}
                    aria-pressed={batch === !!i}
                    key={v}
                    onClick={() => {
                      if (batch && !i) {
                        csvRevision.current++;
                        R([]);
                      }
                      A(!!i);
                      E("");
                    }}
                  >
                    {v}
                  </button>
                ))}
              </div>
              {documentFields}
              {batch ? (
                <>
                  <a
                    className="row link"
                    download="flow-sample.csv"
                    href={
                      "data:text/csv;charset=utf-8," +
                      encodeURIComponent(Papa.unparse([defaults(keys)]))
                    }
                  >
                    <Download size={16} />
                    Download sample CSV
                  </a>
                  <label className="drop">
                    <Upload />
                    Select a CSV with up to 25 rows
                    <input
                      key={t.id}
                      type="file"
                      accept=".csv"
                      required
                      onChange={csv}
                    />
                  </label>
                  <small>
                    {rows.length} rows ready · Columns: {keys.join(", ")}
                  </small>
                </>
              ) : (
                keys.map((k) => (
                  <Field
                    label={labels(k)}
                    key={k}
                    value={values[k] || ""}
                    maxLength={k === "recipient" ? 70 : 250}
                    placeholder={sample[k] || "Enter " + labels(k)}
                    onChange={(e) => V({ ...values, [k]: e.target.value })}
                  />
                ))
              )}
              <Field
                label="Watermark (optional)"
                required={false}
                maxLength={28}
                placeholder="e.g. CONFIDENTIAL"
                value={watermark}
                onChange={(e) => W(e.target.value)}
              />
              <label>
                PDF protection
                <select
                  value={locked ? "password" : "signed"}
                  onChange={(e) => L(e.target.value === "password")}
                >
                  <option value="signed">Digital signature</option>
                  <option value="password">
                    Password and print permissions
                  </option>
                </select>
              </label>
              {locked ? (
                <Field
                  label="PDF password"
                  type="password"
                  name="password"
                  minLength={12}
                  maxLength={64}
                  autoComplete="new-password"
                  hint="12–64 ASCII characters, no spaces. Password PDFs use file comparison without a digital signature. Share the password separately."
                />
              ) : (
                <small className="row">
                  <ShieldCheck size={16} />
                  {w.localSigner
                    ? "Local test signature · Self-signed certificate"
                    : "Configured PDF signing certificate"}
                </small>
              )}
            </>
          )}
          <ErrorBox error={error} />
          <Button
            disabled={
              readingLogo ||
              busy ||
              (!edit && (!ready || (batch && !rows.length)))
            }
            icon={edit ? Save : FilePlus2}
          >
            {busy
              ? "Saving…"
              : edit
                ? updating
                  ? "Save changes"
                  : "Save template"
                : batch
                  ? "Generate " + rows.length + " PDFs"
                  : "Generate PDF"}
          </Button>
        </section>
        <aside className="preview">
          <h4>PDF preview</h4>
          {rowPicker}
          {edit || reservation ? (
            <DocumentPage source={source} result={result} />
          ) : previewError ? (
            <>
              <ErrorBox error={previewError} />
              <button
                type="button"
                className="link"
                onClick={() => renew((n) => n + 1)}
              >
                Retry preview
              </button>
            </>
          ) : (
            <small>Preparing preview…</small>
          )}
          <button
            type="button"
            className="row link"
            disabled={!ready}
            onClick={() => {
              setZoom(false);
              setExpanded(true);
            }}
          >
            <Maximize2 size={16} /> Expand preview
          </button>
          <small>
            {edit
              ? "Sample values for " + keys.join(", ")
              : sampleValues
                ? "Sample values appear until you enter your own."
                : branding.showQr
                  ? "The QR code becomes active when the PDF is issued."
                  : "Verify this PDF using the document ID in the footer."}
          </small>
        </aside>
      </form>
      {expanded && (
        <Modal
          title="PDF preview"
          className="fullPreview"
          close={() => setExpanded(false)}
        >
          <div className="row previewTools">
            {rowPicker}
            <button
              className="link"
              type="button"
              onClick={() => setZoom(!zoom)}
            >
              {zoom ? "Fit page" : "Zoom in"}
            </button>
          </div>
          <div
            className={"pageScroll" + (zoom ? " zoomed" : "")}
            role="region"
            aria-label="Document page"
            tabIndex={0}
          >
            <DocumentPage source={source} result={result} />
          </div>
        </Modal>
      )}
      {editingLogo && (
        <LogoEditor
          template={t}
          header={branding.header}
          original={original}
          close={() => setEditingLogo(false)}
          apply={(changes, image) => {
            T((current) => ({ ...current, ...changes }));
            setOriginal(image);
            setEditingLogo(false);
          }}
        />
      )}
    </Modal>
  );
}
export function ActionForm({ modal, close, complete }) {
  const [error, E] = useState(""),
    [busy, B] = useState(false),
    [url, U] = useState("");
  const { mode, id, setup } = modal;
  const actions = {
    password: [
      "Change password",
      "password",
      "Password changed. Other sessions ended.",
    ],
    invite: ["Invite team member", "invites", "Invitation created"],
    mfa: ["Enable authenticator", "mfa/confirm", "Authenticator enabled"],
    revoke: [
      "Revoke document",
      "docs/" + id + "/revoke",
      "Document revoked",
      "The verification page will show that this document is revoked. All download links will stop working. This cannot be undone.",
    ],
    delete: [
      "Delete document",
      "docs/" + id,
      "Document deleted",
      "The PDF and public record will be permanently removed.",
    ],
    remove: [
      "Remove template",
      "templates/" + id,
      "Template removed",
      "Existing documents will stay available.",
    ],
    member: [
      "Remove member",
      "members/" + id,
      "Member removed",
      "This person will lose access to this workspace and all active sessions.",
    ],
    session: [
      "End session",
      "sessions/" + id,
      "Session ended",
      "This device will be signed out.",
    ],
  };
  const [title, path, done, warning] = actions[mode];
  async function submit(e) {
    e.preventDefault();
    E("");
    B(true);
    try {
      const values = Object.fromEntries(new FormData(e.currentTarget));
      if (mode === "password") {
        if (values.confirm !== values.password)
          throw Error("The new passwords do not match.");
        delete values.confirm;
      }
      const data = await api(
        path,
        values,
        warning && mode !== "revoke" ? "DELETE" : "POST",
      );
      if (data.invite) U(location.origin + "/join/" + data.invite);
      else await complete(done);
    } catch (err) {
      E(err.message);
    } finally {
      B(false);
    }
  }
  return (
    <Modal title={title} close={close}>
      <form className="stack" onSubmit={submit}>
        {url ? (
          <>
            <p>
              Share this single-use link with the invited email owner. It
              expires in 24 hours.
            </p>
            <CopyLink url={url} />
          </>
        ) : (
          <>
            {mode === "password" && (
              <>
                <Field
                  label="Current password"
                  type="password"
                  autoComplete="current-password"
                  name="current"
                />
                <Field
                  label="New password"
                  type="password"
                  autoComplete="new-password"
                  minLength={12}
                  name="password"
                  placeholder="At least 12 characters"
                />
                <Field
                  label="Confirm password"
                  type="password"
                  autoComplete="new-password"
                  minLength={12}
                  name="confirm"
                />
                <small>
                  Changing your password signs you out on all other devices.
                </small>
              </>
            )}
            {mode === "invite" && (
              <>
                <Field type="email" label="Email" name="email" />
                <label>
                  Role
                  <select name="role">
                    <option value="issuer">
                      Issuer — generate and download
                    </option>
                    <option value="viewer">Viewer — masked records only</option>
                  </select>
                </label>
                <small>
                  Only invite someone you trust. Confirm their identity before
                  sharing the link.
                </small>
              </>
            )}
            {mode === "mfa" && (
              <>
                <p>
                  Scan with an authenticator app. Keep a secure backup of the
                  setup key in case you lose this device.
                </p>
                <img
                  className="mfa"
                  alt="Authenticator setup QR"
                  src={setup.qr}
                />
                <code>{setup.secret}</code>
                <Field
                  label="Six-digit code"
                  autoComplete="one-time-code"
                  inputMode="numeric"
                  maxLength={6}
                  name="code"
                />
              </>
            )}
            {warning && <p>{warning}</p>}
            <ErrorBox error={error} />
            <Button
              disabled={busy}
              icon={warning ? Trash2 : mode === "invite" ? Send : Lock}
              kind={warning ? "danger" : ""}
            >
              {mode === "invite" ? "Create invite link" : title}
            </Button>
          </>
        )}
      </form>
    </Modal>
  );
}
