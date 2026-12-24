import React, { useState, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import {
  LayoutDashboard,
  Files,
  PanelsTopLeft,
  ShieldCheck,
  Users,
  ScanLine,
  ArrowUpRight,
  Plus,
  LogOut,
  ChevronRight,
  Menu,
  FileCheck2,
  FileBadge2,
  Download,
  Link2,
  Trash2,
  OctagonX,
  Search,
  ArrowRight,
  Pencil,
  Copy,
  Activity,
  Monitor,
  LockKeyhole,
  AlertTriangle,
  UserPlus,
  BadgeCheck,
  RefreshCw,
  FolderOpen,
} from "lucide-react";
import {
  Auth,
  Verify,
  Brand,
  Button,
  api,
  CopyLink,
  Modal,
  ErrorBox,
} from "./ui";
import { Thumbnail } from "./DocumentPage";
import { BuildForm, ActionForm } from "./forms";
import { dateLabel, presets, kinds, fields } from "../shared.js";
import "@fontsource-variable/inter";
import "@fontsource-variable/manrope";
import "./style.css";

const nav = {
  Overview: LayoutDashboard,
  Documents: Files,
  Templates: PanelsTopLeft,
  Custom: Pencil,
  Security: ShieldCheck,
  Team: Users,
};
const headings = {
  Overview: "Workspace overview",
  Documents: "Documents",
  Templates: "Templates",
  Custom: "My templates",
  Security: "Security center",
  Team: "Team members",
};
const when = (v) =>
  new Date(v).toLocaleString([], {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
function Icon({ icon: Svg, title, action }) {
  return (
    <button
      type="button"
      className="icon"
      title={title}
      aria-label={title}
      onClick={action}
    >
      <Svg size={17} />
    </button>
  );
}
function App() {
  const [category, setCategory] = useState("All");
  const [search, setSearch] = useState("");
  const [w, W] = useState(),
    [page, P] = useState("Overview"),
    [modal, M] = useState(null),
    [error, E] = useState(""),
    [toast, N] = useState(""),
    [menu, S] = useState(false);
  const counter = useRef(0);
  function expire() {
    counter.current++;
    W(null);
    M(null);
    E("");
    N("");
    setSearch("");
    setCategory("All");
    P("Overview");
    S(false);
  }
  async function refresh() {
    const id = ++counter.current;
    const data = await api("workspace");
    if (id === counter.current) {
      W(data);
      E("");
    }
  }
  function go(p) {
    setSearch("");
    setCategory("All");
    P(p);
    S(false);
    window.scrollTo(0, 0);
  }
  function perform(fn) {
    return async () => {
      try {
        await fn();
      } catch (err) {
        E(err.message);
      }
    };
  }
  useEffect(() => {
    function onStorage(event) {
      if (event.key === "flow-signed-out") expire();
    }
    window.addEventListener("storage", onStorage);
    window.addEventListener("expired", expire);
    refresh().catch((err) => {
      W(null);
      if (err.message !== "Please sign in again.") E(err.message);
    });
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("expired", expire);
    };
  }, []);
  useEffect(() => {
    if (toast) {
      const timer = setTimeout(() => N(""), 3500);
      return () => clearTimeout(timer);
    }
  }, [toast]);
  const pending = w?.jobs.filter((j) => j.total > j.done + j.failed) || [];
  useEffect(() => {
    if (w) {
      const timer = setInterval(
        perform(refresh),
        pending.length ? 1250 : 45000,
      );
      return () => clearInterval(timer);
    }
  }, [w]);
  if (w === undefined)
    return (
      <main className="loading">
        <Brand />
      </main>
    );
  if (!w)
    return (
      <>
        <ErrorBox error={error} />
        <Auth onReady={refresh} />
      </>
    );
  const { user: u, organization, docs, templates } = w;
  const admin = u.role === "admin",
    write = u.role !== "viewer";
  async function complete(message, dest) {
    M(null);
    N(message);
    if (dest) go(dest);
    await refresh();
  }
  const open = (mode, initial) => M({ mode, initial });
  const ask = (mode, id) => M({ mode, id });
  const create = () => open("generate");
  const matchesCategory = (t, k) =>
    k === "All" || (k === "Custom" ? !!t.org : t.kind === k);
  const personal = page === "Custom";
  const library = personal
    ? templates.filter((t) => t.owner === u.id)
    : templates;
  const visibleTemplates = library.filter(
    (t) =>
      matchesCategory(t, category) &&
      [
        t.name,
        t.title,
        t.header ?? organization,
        t.issuer ?? organization,
        t.kind,
        t.design || "Classic",
        ...fields(t),
      ]
        .join(" ")
        .replaceAll("_", " ")
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
  );
  function gallery(all) {
    return (
      <div className="gallery">
        {(all
          ? visibleTemplates
          : templates.filter((t) => !t.org).slice(0, 3)
        ).map((t) => (
          <article className="box tile" key={t.id}>
            <div className={"thumb " + t.kind}>
              <Thumbnail
                t={t}
                header={t.header ?? organization}
                issuer={t.issuer ?? organization}
              />
              {write && (
                <button
                  type="button"
                  className="templateAction"
                  onClick={() => open("generate", t)}
                  aria-label={"Use template " + t.name}
                >
                  <span className="hover">
                    Use template <ArrowRight size={16} />
                  </span>
                </button>
              )}
            </div>
            <div className="row between caption">
              <div>
                <h3>{t.name}</h3>
                <small>
                  {t.kind} ·{" "}
                  {t.owner ? "Only me" : t.org ? "Workspace" : "Built-in"}
                </small>
              </div>
              <div className="row tight">
                {write && t.owner === u.id && (
                  <button
                    className="link editPersonal"
                    onClick={() => open("edit", t)}
                  >
                    <Pencil size={14} /> Edit
                  </button>
                )}
                {write && all && (
                  <Icon
                    icon={t.owner ? Copy : Pencil}
                    title={t.owner ? "Duplicate template" : "Edit as copy"}
                    action={() =>
                      open("template", {
                        ...t,
                        name: (t.name + " copy").slice(0, 48),
                      })
                    }
                  />
                )}
                {write && t.org && (
                  <Icon
                    icon={Trash2}
                    title="Remove template"
                    action={() => ask("remove", t.id)}
                  />
                )}
                {write && (
                  <Icon
                    icon={ArrowUpRight}
                    title={"Generate " + t.name}
                    action={() => open("generate", t)}
                  />
                )}
              </div>
            </div>
          </article>
        ))}
      </div>
    );
  }
  function stats(items) {
    return (
      <div className="stats">
        {items.map(([label, count, Svg, cls]) => (
          <div className="box row" key={label}>
            <div className={"bigIcon " + cls}>
              <Svg />
            </div>
            <div>
              <small>{label}</small>
              <b>{count}</b>
            </div>
          </div>
        ))}
      </div>
    );
  }
  const download = (id, share) =>
    perform(async () => {
      const { url } = await api("docs/" + id + "/link", {});
      if (share) M({ mode: "link", url });
      else {
        const a = document.createElement("a");
        a.href = url;
        a.download = "";
        a.click();
      }
    });
  const props = { w, download, write, admin, ask, create };
  return (
    <div className="app">
      {menu && (
        <button
          aria-label="Dismiss"
          className="shade"
          onClick={() => S(false)}
        />
      )}
      <aside className={"side " + (menu ? "visible" : "")}>
        <Brand />
        <div className="org">
          <b>{organization.slice(0, 1).toUpperCase()}</b>
          <div>
            <strong>{organization}</strong>
            <small>{u.role} workspace</small>
          </div>
        </div>
        <h4>Workspace</h4>
        {Object.entries(nav)
          .filter(([k]) => (k !== "Team" || admin) && (k !== "Custom" || write))
          .map(([k, Svg]) => (
            <button
              key={k}
              className={page === k ? "active" : ""}
              onClick={() => go(k)}
            >
              <Svg />
              {k}
            </button>
          ))}
        <h4>Tools</h4>
        <a href="/verify" target="_blank">
          <ScanLine />
          Verify document <ArrowUpRight className="push" />
        </a>
        <div className="bottom">
          <div className="quota">
            <div className="row between">
              Daily usage{" "}
              <strong>
                {w.used} / {w.limit}
              </strong>
            </div>
            <progress max={w.limit} value={w.used} />
            <small>Resets at midnight UTC</small>
          </div>
          <button
            onClick={perform(async () => {
              await api("logout", {});
              expire();
              localStorage.setItem("flow-signed-out", String(Date.now()));
            })}
          >
            <LogOut />
            Sign out
          </button>
        </div>
      </aside>
      <main className="work">
        <header className="row between top">
          <div className="row">
            <button
              className="icon toggle"
              aria-label="Menu"
              onClick={() => S(!menu)}
            >
              <Menu />
            </button>
            <span className="crumb">Workspace</span>
            <ChevronRight size={14} className="crumb" />
            <strong>{page}</strong>
          </div>
          <div className="row">
            <Icon icon={RefreshCw} title="Refresh" action={perform(refresh)} />
            <div className="profile">
              <b>{u.email.slice(0, 2).toUpperCase()}</b>
              <div>
                <strong>{u.email}</strong>
                <small>{u.role}</small>
              </div>
            </div>
          </div>
        </header>
        <div className="content">
          <div className="row between title wrap">
            <div>
              <h1>{headings[page]}</h1>
              <p>
                {
                  {
                    Overview: "Issue, manage and verify your documents.",
                    Documents: "Track issued files and manage access.",
                    Templates: "Choose a layout or save your own version.",
                    Custom:
                      "Only you can see and edit these templates. Issued PDFs go to workspace Documents.",
                    Security: "Review activity and protect your account.",
                    Team: "Manage access to " + organization + ".",
                  }[page]
                }
              </p>
            </div>
            {write && ["Overview", "Documents"].includes(page) && (
              <Button icon={Plus} onClick={create}>
                New document
              </Button>
            )}
            {write && (page === "Templates" || personal) && (
              <Button
                icon={Plus}
                onClick={() =>
                  personal
                    ? open("personal", {
                        ...presets[0],
                        name: "",
                        title: "",
                        body: "",
                      })
                    : open("template", { ...presets[0], name: "" })
                }
              >
                New template
              </Button>
            )}
            {page === "Team" && (
              <Button icon={UserPlus} onClick={() => ask("invite")}>
                Invite member
              </Button>
            )}
          </div>
          <ErrorBox error={error} />
          {page === "Overview" && (
            <>
              {stats([
                ["Total documents", docs.length, Files, "blue"],
                [
                  "Active documents",
                  docs.filter((d) => !d.revoked).length,
                  FileCheck2,
                  "",
                ],
                ["Templates", templates.length, PanelsTopLeft, "purple"],
              ])}
              <div className="row between sub">
                <h2>Start from a template</h2>
                <button className="link row" onClick={() => go("Templates")}>
                  All templates <ArrowRight size={16} />
                </button>
              </div>
              {gallery(false)}
              <div className="row between sub">
                <h2>Recent documents</h2>
                <button className="link row" onClick={() => go("Documents")}>
                  View all <ArrowRight size={16} />
                </button>
              </div>
              <Documents {...props} recent />
            </>
          )}
          {personal && !library.length ? (
            <section className="box personalStart">
              <div className="bigIcon">
                <LockKeyhole />
              </div>
              <h2>Create your first personal template</h2>
              <p>
                Choose a starting layout below, or use New template to start
                with a blank page.
              </p>
              <div className="starterGrid">
                {presets.slice(0, 3).map((t) => (
                  <button
                    type="button"
                    key={t.id}
                    onClick={() => open("personal", { ...t, name: "" })}
                  >
                    <div className={"thumb " + t.kind}>
                      <Thumbnail t={t} issuer={organization} />
                    </div>
                    <span className="row between">
                      {t.kind}
                      <ArrowRight size={16} />
                    </span>
                  </button>
                ))}
              </div>
              <button className="link" onClick={() => go("Templates")}>
                Browse all templates
              </button>
            </section>
          ) : (
            (page === "Templates" || personal) && (
              <>
                <div className="libraryTools row between wrap">
                  <div
                    className="row wrap"
                    role="group"
                    aria-label="Filter templates"
                  >
                    {(personal
                      ? ["All", ...kinds]
                      : ["All", ...kinds, "Custom"]
                    ).map((k) => (
                      <button
                        key={k}
                        className="category"
                        aria-pressed={category === k}
                        onClick={() => setCategory(k)}
                      >
                        {kinds.includes(k) ? k + "s" : k}{" "}
                        <span>
                          {library.filter((t) => matchesCategory(t, k)).length}
                        </span>
                      </button>
                    ))}
                  </div>
                  <input
                    aria-label="Search templates"
                    type="search"
                    value={search}
                    placeholder="Search templates or fields"
                    onChange={(e) => setSearch(e.target.value)}
                  />
                </div>
                {visibleTemplates.length ? (
                  gallery(true)
                ) : (
                  <div className="empty box">
                    <h3>
                      {category === "Custom" && !search
                        ? "No custom templates yet"
                        : "No matching templates"}
                    </h3>
                    <button className="link" onClick={() => go(page)}>
                      {personal ? "Show my templates" : "Show all templates"}
                    </button>
                  </div>
                )}
              </>
            )
          )}
          {page === "Documents" && (
            <>
              {!!w.jobs.length && (
                <details
                  open={!!pending.length || w.jobs[0].failed > 0}
                  className="box jobs"
                >
                  <summary>Generation queue · {pending.length} pending</summary>
                  {w.jobs.slice(0, 10).map((j) => (
                    <div className="entry row between wrap" key={j.id}>
                      <strong>{j.name}</strong>
                      <small>{when(j.created)}</small>
                      <span>
                        {j.done} / {j.total} issued
                      </span>
                      {!!j.failed && (
                        <small className="red">
                          {j.failed} failed. Check text length and server logs.
                        </small>
                      )}
                    </div>
                  ))}
                </details>
              )}
              <Documents {...props} />
            </>
          )}
          {page === "Team" && (
            <section className="box panel">
              {w.members.map((m) => (
                <div key={m.id} className="entry row wrap">
                  <strong>{m.email}</strong>
                  <span className="pill">{m.role}</span>
                  {m.id !== u.id && (
                    <button
                      className="link push red"
                      onClick={() => ask("member", m.id)}
                    >
                      Remove
                    </button>
                  )}
                </div>
              ))}
            </section>
          )}
          {page === "Security" && (
            <>
              {stats([
                ["Active sessions", w.sessions.length, Monitor, "blue"],
                [
                  "Recent alerts",
                  w.logs.filter((x) => x.alert).length,
                  AlertTriangle,
                  "amber",
                ],
                ["Authenticator", u.mfa ? "On" : "Off", LockKeyhole, ""],
              ])}
              <div className="twocol">
                <section className="box panel">
                  <h2>Protection</h2>
                  <div className="entry row between">
                    Account password
                    <button className="link" onClick={() => ask("password")}>
                      Change password
                    </button>
                  </div>
                  <div className="entry row between">
                    Two-factor authentication{" "}
                    {u.mfa ? (
                      <span className="pill">Enabled</span>
                    ) : (
                      <button
                        className="link"
                        onClick={perform(async () =>
                          M({ mode: "mfa", setup: await api("mfa/setup", {}) }),
                        )}
                      >
                        Set up
                      </button>
                    )}
                  </div>
                  <div className="entry row between">
                    PDF signer
                    <small>
                      {w.localSigner
                        ? "Local test certificate"
                        : "Configured certificate"}
                    </small>
                  </div>
                  <div className="entry row between">
                    Renderer
                    <small>
                      {w.isolated ? "Separate service" : "Restricted process"}
                    </small>
                  </div>
                </section>
                <section className="box panel">
                  <h2>My sessions</h2>
                  {w.sessions.map((s) => (
                    <div className="entry row between" key={s.id}>
                      <span>{when(s.created)}</span>
                      {s.id === u.session ? (
                        <span className="pill">This device</span>
                      ) : (
                        <button
                          className="link"
                          onClick={() => ask("session", s.id)}
                        >
                          End session
                        </button>
                      )}
                    </div>
                  ))}
                </section>
              </div>
              <h2 className="sub">Security activity</h2>
              <section className="box panel">
                {w.logs.map((l) => (
                  <div className="entry row wrap" key={l.id}>
                    {l.alert ? (
                      <AlertTriangle className="red" size={17} />
                    ) : (
                      <Activity size={17} />
                    )}
                    <strong>{l.event}</strong>
                    <small>
                      {w.members.find((m) => m.id === l.actor)?.email ||
                        (l.actor === "link" ? "Shared link" : "Former member")}
                    </small>
                    <small>{l.detail}</small>
                    <small className="push">{when(l.at)}</small>
                  </div>
                ))}
              </section>
            </>
          )}
        </div>
      </main>
      {toast && (
        <div role="status" className="toast row">
          <BadgeCheck size={18} />
          {toast}
        </div>
      )}
      {modal &&
        (modal.mode === "link" ? (
          <Modal title="Share PDF" close={() => M(null)}>
            <p>
              Anyone with this link can download the document for five minutes,
              unless revoked earlier.
            </p>
            <CopyLink url={modal.url} />
          </Modal>
        ) : ["template", "personal", "edit", "generate"].includes(
            modal.mode,
          ) ? (
          <BuildForm
            {...modal}
            w={w}
            close={() => M(null)}
            complete={complete}
          />
        ) : (
          <ActionForm modal={modal} close={() => M(null)} complete={complete} />
        ))}
    </div>
  );
}
function Documents({ w, recent, write, admin, ask, download, create }) {
  const [q, Q] = useState(""),
    [filter, F] = useState("All"),
    [count, C] = useState(20);
  const rows = w.docs.filter(
    (d) =>
      [d.title, d.recipient, d.id]
        .join(" ")
        .toLowerCase()
        .includes(q.trim().toLowerCase()) &&
      (filter === "All" || (filter === "Revoked") === !!d.revoked),
  );
  return (
    <section className="box records">
      {!recent && (
        <div className="row between filters">
          <label className="row">
            <Search size={17} />
            <input
              type="search"
              aria-label="Search documents"
              placeholder="Search title, recipient or ID"
              value={q}
              onChange={(e) => Q(e.target.value)}
            />
          </label>
          <select
            aria-label="Filter status"
            value={filter}
            onChange={(e) => F(e.target.value)}
          >
            {["All", "Active", "Revoked"].map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </div>
      )}
      {!rows.length ? (
        <div className="empty">
          <FolderOpen size={30} />
          <h3>
            {w.docs.length ? "No matching documents" : "No documents yet"}
          </h3>
          {!w.docs.length && write && (
            <button onClick={create} className="link">
              Generate your first document
            </button>
          )}
        </div>
      ) : (
        <div className="scroll">
          <table>
            <thead>
              <tr>
                {["Document", "Recipient", "Issued", "Status", "Actions"].map(
                  (k) => (
                    <th key={k}>{k}</th>
                  ),
                )}
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, recent ? 5 : count).map((d) => (
                <tr key={d.id}>
                  <td>
                    <div className="row">
                      <FileBadge2 size={20} />
                      <div>
                        <strong>{d.title}</strong>
                        <small>
                          {d.signed ? "Signed" : "Password protected"} ·{" "}
                          {d.id.slice(0, 7)}
                        </small>
                      </div>
                    </div>
                  </td>
                  <td>{d.recipient}</td>
                  <td>{dateLabel(d.created)}</td>
                  <td>
                    <span className={"pill " + (d.revoked ? "revoked" : "")}>
                      {d.revoked ? "Revoked" : "Active"}
                    </span>
                  </td>
                  <td>
                    <div className="row tight">
                      <a
                        className="icon"
                        href={"/verify/" + d.id}
                        target="_blank"
                        title="Verify"
                        aria-label="Verify"
                      >
                        <ScanLine size={17} />
                      </a>
                      {write && !d.revoked && (
                        <>
                          <Icon
                            title="Download"
                            icon={Download}
                            action={download(d.id)}
                          />
                          <Icon
                            title="Share link"
                            icon={Link2}
                            action={download(d.id, true)}
                          />
                        </>
                      )}
                      {admin &&
                        (d.revoked ? (
                          <Icon
                            title="Delete"
                            icon={Trash2}
                            action={() => ask("delete", d.id)}
                          />
                        ) : (
                          <Icon
                            title="Revoke"
                            icon={OctagonX}
                            action={() => ask("revoke", d.id)}
                          />
                        ))}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!recent && count < rows.length && (
            <Button kind="ghost" onClick={() => C(count + 20)}>
              Show more
            </Button>
          )}
        </div>
      )}
    </section>
  );
}
createRoot(document.getElementById("root")).render(
  location.pathname.startsWith("/verify") ? <Verify /> : <App />,
);
