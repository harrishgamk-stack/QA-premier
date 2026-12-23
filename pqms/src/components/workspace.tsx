"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Activity,
  Bell,
  BookOpen,
  Box,
  CalendarDays,
  Check,
  ChevronDown,
  CircleAlert,
  ClipboardCheck,
  ClipboardList,
  Factory,
  FileBarChart2,
  FlaskConical,
  HelpCircle,
  LayoutDashboard,
  KeyRound,
  LogOut,
  Menu,
  Package,
  PackageCheck,
  PanelLeftClose,
  Plus,
  QrCode,
  RefreshCw,
  Search,
  Settings2,
  ShieldCheck,
  Truck,
  Upload,
  Users,
  X,
} from "lucide-react";
import {
  Actor,
  Command,
  Lot,
  State,
  demoActors,
  emptyState,
} from "@/lib/model";
import { backendError, commit, enableOwnerDemo, isLive, isLiveDeployment, loadState, supabase } from "@/lib/repository";
import { isOwnerDemoAccount } from "@/lib/owner-demo";
import {
  AdminPage,
  NonconformancePage,
  ReportsPage,
  SpecificationsPage,
  StickersPage,
} from "./management";
import {
  IncomingPage,
  ImportDialog,
  LotTable,
  RegisterDialog,
  age,
  formatDate,
} from "./incoming";
import { LotDialog } from "./lot-dialog";
import { MixChart, TrendChart } from "./analytics";
import { Badge, Button, Empty, Field, Modal, Select, Stat } from "./ui";
import { ThemeToggle } from "./theme-toggle";
import { AccountSetup } from "./account-setup";
import { FinishedGoodsPage } from "./finished-goods";
import { fgStaffSeed } from "@/lib/fg-model";
import { canManageAccess } from "@/lib/access-domain";
import { UserAccessPage, ChangePasswordDialog } from "./user-access";
import { CertificatesPage } from "./certificates";
import { canUseCoa } from "@/lib/coa-domain";
import { RawMaterialsWorkspace } from "./raw-material-register";
import {isRawMaterialsOnly,isRawMaterialAccount,hasIncomingMaterialsAccess,canAccessWorkspaceModule,roleLabel} from "@/lib/module-access";

const allDemoActors: Actor[] = [...demoActors, ...fgStaffSeed.map((person) => ({ id: `demo-fg-${person.staff_id}`, name: `${person.name} (demo)`, role: "Finished Goods" as const, plants: [], finishedGoods: { staffId: person.staff_id, department: person.department, sections: person.sections } }))];

const sections = [
  {
    group: "WORKSPACE",
    items: [
      ["Overview", LayoutDashboard],
      ["Incoming materials", ClipboardList],
      ["Raw materials", FlaskConical],
      ["Packaging inspection", Package],
      ["Laboratory testing", Activity],
    ],
  },
  {
    group: "QUALITY CONTROL",
    items: [
      ["Approval center", ShieldCheck],
      ["Sticker management", QrCode],
      ["Material release", Truck],
      ["Nonconformance", CircleAlert],
    ],
  },
  {
    group: "FINISHED GOODS",
    items: [["Approval tracking list", PackageCheck]],
  },
  {
    group: "CERTIFICATES",
    items: [["Certificate of Analysis", FileBarChart2]],
  },
  {
    group: "MANAGEMENT",
    items: [
      ["Material specifications", BookOpen],
      ["Reports & analytics", FileBarChart2],
      ["Administration", Settings2],
      ["User access", Users],
    ],
  },
] as const;
export default function Workspace() {
  const [ready, setReady] = useState(false), [ownerSandbox, setOwnerSandbox] = useState(false), [entryError, setEntryError] = useState("");
  useEffect(() => {
    let active = true;
    if (!isLiveDeployment || new URLSearchParams(window.location.search).get("demo") !== "1") { setReady(true); return; }
    enableOwnerDemo().then(() => { if (active) { setOwnerSandbox(true); setReady(true); } }).catch(error => { if (active) setEntryError(error instanceof Error ? error.message : "The demo could not be opened."); });
    return () => { active = false; };
  }, []);
  if (entryError) return <div className="loading-screen"><h2>Owner demonstration</h2><p role="alert">{entryError}</p><a className="btn btn-primary" href="/">Return to sign in</a></div>;
  if (!ready) return <div className="loading-screen"><h2>Premier Quality Management</h2><p>Opening your quality workspace…</p><span className="loader" /></div>;
  return <QualityWorkspace ownerSandbox={ownerSandbox} />;
}
function QualityWorkspace({ ownerSandbox }: { ownerSandbox: boolean }) {
  const [state, setState] = useState<State>(emptyState),
    [actor, setActor] = useState<Actor>(demoActors[0]),
    [page, setPage] = useState("Overview"),
    [plant, setPlant] = useState("All plants"),
    [period, setPeriod] = useState("6m"),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [authed, setAuthed] = useState(!isLive),
    [accountSetup, setAccountSetup] = useState<{ token?: string } | null>(null),
    [openId, setOpenId] = useState<string>(),
    [register, setRegister] = useState(false),
    [importOpen, setImportOpen] = useState(false),
    [toast, setToast] = useState<{ message: string; error?: boolean }>(),
    [collapsed, setCollapsed] = useState(false),
    [notifications, setNotifications] = useState(false),
    [searchOpen, setSearchOpen] = useState(false),
    [search, setSearch] = useState(""),
    [trace, setTrace] = useState(""),
    [help, setHelp] = useState(false),
    [passwordOpen, setPasswordOpen] = useState(false);
  const [ownerDemoAvailable, setOwnerDemoAvailable] = useState(false);
  const stateRef = useRef(state),
    actorRef = useRef(actor),
    busyRef = useRef(false);
  stateRef.current = state;
  actorRef.current = actor;
  const notify = useCallback((message: string, error = false) => {
    setToast({ message, error });
  }, []);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(undefined), 6000);
    return () => clearTimeout(timer);
  }, [toast]);
  const load = useCallback(async (a: Actor) => {
    try {
      const next = await loadState(a);
      stateRef.current = next;
      setState(next);
      setError("");
      const ref = new URLSearchParams(window.location.search).get("trace");
      if (ref) setTrace(ref);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    if (!isLive) {
      load(actorRef.current);
      return;
    }
    const fragment = new URLSearchParams(window.location.hash.slice(1));
    const token = fragment.get("pqms_setup");
    if (token || new URLSearchParams(window.location.search).get("account") === "setup") {
      setAccountSetup((current) => current?.token ? current : { token: token || undefined });
      // Keep one-time credentials out of history, referrers and subsequent requests.
      window.history.replaceState(null, "", "/?account=setup");
      return;
    }
    let live = true;
    const init = async () => {
      try {
        const {
          data: { session },
        } = await supabase().auth.getSession();
        if (!session) {
          setAuthed(false);
          setLoading(false);
          return;
        }
        const { data, error } = await supabase().functions.invoke("pqms", {
          method: "GET",
        });
        if (error || data?.error)
          throw new Error(data?.error || (await backendError(error)));
        if (live) {
          setActor(data.actor);
          setOwnerDemoAvailable(isOwnerDemoAccount(session.user.email));
          if (isRawMaterialAccount(data.actor)) setPage("Raw materials");
          if (data.actor.role === "Finished Goods") setPage("Approval tracking list");
          if (data.actor.role === "Certificate of Analysis") setPage("Certificate of Analysis");
          actorRef.current = data.actor;
          setState(data.state);
          stateRef.current = data.state;
          setAuthed(true);
          setLoading(false);
        }
      } catch (e) {
        setError((e as Error).message);
        setLoading(false);
      }
    };
    init();
    const {
      data: { subscription },
    } = supabase().auth.onAuthStateChange((event) => {
      if (event === "PASSWORD_RECOVERY") {
        window.history.replaceState(null, "", "/?account=setup");
        setAccountSetup({});
      }
      if (event === "SIGNED_IN") setTimeout(init, 0);
      if (event === "SIGNED_OUT") {
        setAuthed(false);
        setOwnerDemoAvailable(false);
        setState(emptyState());
      }
    });
    return () => {
      live = false;
      subscription.unsubscribe();
    };
  }, [load]);
  useEffect(() => {
    const changed = (e: StorageEvent) => {
      if (e.key === "premier-pqms-demo-v1" && !isLive) load(actorRef.current);
    };
    window.addEventListener("storage", changed);
    return () => window.removeEventListener("storage", changed);
  }, [load]);
  const run = useCallback(
    async (command: Command) => {
      if (busyRef.current) {
        notify("Another change is being saved. Please try again.", true);
        return false;
      }
      busyRef.current = true;
      try {
        const next = await commit(
          actorRef.current,
          command,
          stateRef.current.version,
        );
        stateRef.current = next;
        setState(next);
        if (command.type !== "save-results" && command.type !== "print-sticker")
          notify(
            (
              {
                register: "Material registered and inspection task created.",
                import: "Import completed. Inspection tasks created.",
                verify: "Document verification saved.",
                start: "Inspection started. Sampling handoff recorded.",
                submit: "Inspection submitted for review.",
                disposition: "Authorized disposition recorded.",
                "sap-release": "Manual SAP release confirmation recorded.",
                "warehouse-release": "Warehouse release acknowledged.",
                "issue-stickers": "Controlled stickers issued.",
                "apply-stickers": "Sticker application acknowledged.",
              } as Record<string, string>
            )[command.type] || "Change saved to the workspace.",
          );
        return true;
      } catch (e) {
        notify((e as Error).message, true);
        return false;
      } finally {
        busyRef.current = false;
      }
    },
    [notify],
  );
  const changeActor = async (id: string) => {
    const next = allDemoActors.find((a) => a.id === id);
    if (next) {
      setLoading(true);
      setActor(next);
      actorRef.current = next;
      setPage(isRawMaterialAccount(next) ? "Raw materials" : next.role === "Finished Goods" ? "Approval tracking list" : "Overview");
      await load(next);
    }
  };
  if (isLive && accountSetup) return <AccountSetup token={accountSetup.token} />;
  if (isLive && !authed) return <Login error={error} notify={notify} />;
  if (loading)
    return (
      <div className="loading-screen">
        <div className="brand-icon">
          <Box size={30} />
        </div>
        <h2>Premier Quality Management</h2>
        <p>Opening your quality workspace…</p>
        <span className="loader" />
      </div>
    );
  const filtered = state.lots.filter(
    (l) => plant === "All plants" || l.plant === plant,
  );
  const dateCutoff = new Date();
  dateCutoff.setDate(
    dateCutoff.getDate() -
      (period === "30d" ? 30 : period === "90d" ? 90 : 185),
  );
  const overviewLots = filtered.filter(
    (l) =>
      period === "all" || l.received >= dateCutoff.toISOString().slice(0, 10),
  );
  const pending = filtered.filter(
    (l) => !["Approved", "Rejected", "Quarantined"].includes(l.status),
  );
  const overdue = pending.filter((l) => age(l) > state.settings.overdueDays);
  const openLot = state.lots.find((l) => l.id === openId);
  const onOpen = (l: Lot) => setOpenId(l.id);
  const needsAttention = filtered.filter(
    (l) =>
      l.status === "Document verification" ||
      l.status === "Quarantined" ||
      (!l.sap && l.status === "Approved"),
  );
  const isWarehouse = actor.role === "Warehouse" || hasIncomingMaterialsAccess(actor);
  const availableSections = sections.map(section => ({ ...section, items: section.items.filter(([name]) => !canAccessWorkspaceModule(actor,name) ? false : name === "User access" ? canManageAccess(actor) : section.group === "CERTIFICATES" ? isLive && canUseCoa(actor) : ["Finished Goods","Certificate of Analysis"].includes(actor.role) ? section.group === "FINISHED GOODS" && (actor.role === "Finished Goods" || !!actor.finishedGoods) : section.group !== "FINISHED GOODS" || !!actor.finishedGoods || ["Administrator", "QA Manager", "Plant Manager"].includes(actor.role)) })).filter(section => section.items.length);
  const nav = (name: string) => {
    setPage(isRawMaterialAccount(actor) && !canAccessWorkspaceModule(actor,name) ? "Raw materials" : ["Finished Goods","Certificate of Analysis"].includes(actor.role) && !["Approval tracking list","Certificate of Analysis","User access"].includes(name) ? actor.role === "Finished Goods" ? "Approval tracking list" : "Certificate of Analysis" : name);
    setSearch("");
  };
  const queueTitles: Record<string, string> = {
    "Incoming materials": "Incoming materials",
    "Raw materials": "Raw material inspection",
    "Packaging inspection": "Packaging material inspection",
    "Laboratory testing": "Laboratory testing",
    "Approval center": "Approval center",
    "Material release": "Material release",
  };
  const queueLots =
    page === "Raw materials"
      ? filtered.filter((l) => l.category === "RM")
      : page === "Packaging inspection"
        ? filtered.filter((l) => l.category === "PM")
        : page === "Laboratory testing"
          ? filtered.filter((l) =>
              [
                "Pending testing",
                "Testing in progress",
                "Re-sampling",
              ].includes(l.status),
            )
          : page === "Approval center"
            ? filtered.filter((l) => l.status === "Awaiting review")
            : page === "Material release"
              ? filtered.filter((l) => l.status === "Approved")
              : filtered;
  const qrSticker = state.stickers.find(
      (s) => s.reference === trace && !s.voidedAt,
    ),
    qrLot = state.lots.find((l) => l.id === qrSticker?.lotId);
  return (
    <div className={`app-shell ${collapsed ? "sidebar-collapsed" : ""}`}>
      <aside className="sidebar">
        <button
          className="brand"
          onClick={() => nav("Overview")}
          aria-label="Premier Quality Management home"
        >
          <span className="brand-icon">
            <Box size={27} strokeWidth={1.6} />
          </span>
          <span className="brand-wordmark">
            PREMIER<strong>Quality Management</strong>
          </span>
        </button>
        <div className="workspace-label">
          <span className="workspace-avatar">PC</span>
          <div>
            <strong>Premier Centre Group</strong>
            <small>Quality assurance workspace</small>
          </div>
          <ChevronDown size={15} />
        </div>
        <nav>
          {availableSections.map((section) => (
            <div className="nav-group" key={section.group}>
              <div className="nav-label">{section.group}</div>
              {section.items.map(([name, Icon]) => (
                <button
                  key={name}
                  className={page === name ? "nav-item active" : "nav-item"}
                  onClick={() => nav(name)}
                  title={name}
                >
                  <Icon size={18} strokeWidth={1.7} />
                  <span>{name}</span>
                  {name === "Approval center" &&
                    filtered.some((l) => l.status === "Awaiting review") && (
                      <b>
                        {
                          filtered.filter((l) => l.status === "Awaiting review")
                            .length
                        }
                      </b>
                    )}
                </button>
              ))}
            </div>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="phase-card">
            <span className="phase-icon">
              <ShieldCheck size={20} />
            </span>
            <strong>Quality at every step</strong>
            <p>{isRawMaterialAccount(actor) ? hasIncomingMaterialsAccess(actor) ? "Raw materials & incoming materials" : "Raw materials" : "Incoming materials, raw materials & finished goods"}</p>
            <span>
              <span className="tiny-dot" />
              {actor.role === "Finished Goods" ? `${actor.finishedGoods?.department || "Department"} · Finished Goods` : actor.role === "Certificate of Analysis" ? "Certificate of Analysis" : isRawMaterialsOnly(actor) ? roleLabel(actor.role) : "Plant A & Plant C"}
            </span>
          </div>
          <button className="nav-item" onClick={() => setHelp(true)}>
            <HelpCircle size={18} />
            <span>Help & workflow guide</span>
          </button>
          {isLive && <button className="nav-item" onClick={() => setPasswordOpen(true)}><KeyRound size={18} /><span>Change password</span></button>}
          <div className="sidebar-user">
            <div className="avatar">
              {actor.role === "QA Manager"
                ? "QM"
                : actor.role === "Warehouse"
                  ? "WH"
                  : actor.role === "Laboratory"
                    ? "LA"
                    : actor.role === "Administrator"
                      ? "SA"
                      : "QA"}
            </div>
            <div>
              <strong>{actor.name}</strong>
              <small>
                {isLive ? "Authorized account" : "Demonstration account"}
              </small>
            </div>
            {isLive && (
              <button
                className="icon-btn"
                aria-label="Sign out"
                onClick={() => supabase().auth.signOut()}
              >
                <LogOut size={16} />
              </button>
            )}
          </div>
        </div>
      </aside>
      <div className="main-shell">
        <header className="topbar">
          <div className="topbar-left">
            <button
              className="icon-btn"
              aria-label="Toggle navigation"
              onClick={() => setCollapsed(!collapsed)}
            >
              <Menu size={19} />
            </button>
            <span className="breadcrumb">
              Workspace <span>/</span>
              <strong>{page}</strong>
            </span>
          </div>
          <div className="topbar-right">
            <ThemeToggle />
            {!isRawMaterialsOnly(actor) && !["Approval tracking list", "User access", "Certificate of Analysis", "Raw materials"].includes(page) && <button
              className="global-search"
              onClick={() => setSearchOpen(true)}
            >
              <Search size={16} />
              <span>Find a material…</span>
              <kbd>⌕</kbd>
            </button>}
            {!["Approval tracking list", "User access", "Certificate of Analysis", "Raw materials"].includes(page) && <Select
              className="plant-select"
              aria-label="Plant filter"
              value={plant}
              onChange={(e) => setPlant(e.target.value)}
            >
              <option>All plants</option>
              {actor.plants.map((p) => (
                <option key={p}>{p}</option>
              ))}
            </Select>}
            <button
              className="notification-btn icon-btn"
              aria-label="View notifications"
              onClick={() => setNotifications(true)}
            >
              <Bell size={19} />
              {needsAttention.length > 0 && <span />}
            </button>
            <span className="top-avatar">PC</span>
          </div>
        </header>
        <div className="mode-bar">
          <span>
            <span className="mode-dot" />
            {isLive ? "LIVE WORKSPACE" : "DEMONSTRATION WORKSPACE"}
            <span className="mode-detail">
              {isLive
                ? "Authenticated company environment"
                : ownerSandbox ? "Temporary demo · sample data saved in this browser only" : "Synthetic data · changes saved in this browser · production database deferred"}
            </span>
          </span>
          {isLive && ownerDemoAvailable && <a className="btn btn-sm" href="/?demo=1" target="_blank" rel="noopener noreferrer">Open demo</a>}
          {ownerSandbox && <a className="btn btn-sm" href="/">Back to live workspace</a>}
          {!isLive && (
            <Select
              aria-label="Demo role"
              value={actor.id}
              onChange={(e) => changeActor(e.target.value)}
            >
              {allDemoActors.map((a) => (
                <option key={a.id} value={a.id}>
                  Demo: {a.finishedGoods ? `${a.name.replace(" (demo)", "")} · ${a.finishedGoods.department}` : roleLabel(a.role)}
                </option>
              ))}
            </Select>
          )}
          <Select
            className="mobile-navigation"
            aria-label="Navigate module"
            value={page}
            onChange={(e) => nav(e.target.value)}
          >
            {availableSections.map((s) =>
              s.items.map(([name]) => <option key={name}>{name}</option>),
            )}
          </Select>
        </div>
        <main>
          {error && (
            <div className="callout danger">
              {error}
              <Button onClick={() => load(actor)}>Retry workspace load</Button>
            </div>
          )}
          {page === "Certificate of Analysis" ? <CertificatesPage actor={actor} notify={notify} /> : page === "User access" ? <UserAccessPage actor={actor} notify={notify} /> : page === "Approval tracking list" ? <FinishedGoodsPage actor={actor} notify={notify} /> : page === "Overview" ? (
            <>
              <div className="page-heading overview-heading">
                <div>
                  <div className="eyebrow">
                    PREMIER CENTRE GROUP <span>/</span> QUALITY ASSURANCE
                  </div>
                  <h1>Quality overview</h1>
                  <p>
                    A clear view of incoming quality, from receipt to release.
                  </p>
                </div>
                <div className="actions">
                  <Select
                    aria-label="Dashboard date range"
                    value={period}
                    onChange={(e) => setPeriod(e.target.value)}
                  >
                    <option value="6m">Last 6 months</option>
                    <option value="90d">Last 90 days</option>
                    <option value="30d">Last 30 days</option>
                    <option value="all">All dates</option>
                  </Select>
                  <Button
                    variant="primary"
                    disabled={!isWarehouse}
                    title={
                      !isWarehouse ? "Warehouse permission required" : undefined
                    }
                    onClick={() => setRegister(true)}
                  >
                    <Plus size={17} />
                    Register material
                  </Button>
                </div>
              </div>
              <div className="overview-context">
                <div>
                  <CalendarDays size={15} />
                  <span>
                    {new Date().toLocaleDateString("en-GB", {
                      weekday: "long",
                      day: "numeric",
                      month: "long",
                      year: "numeric",
                      timeZone: "Asia/Kuala_Lumpur",
                    })}
                  </span>
                  <span className="context-divider" />
                  <span>
                    {plant === "All plants" ? "Plant A & Plant C" : plant}
                  </span>
                </div>
                <button onClick={() => load(actor)}>
                  <RefreshCw size={13} />
                  Refresh records
                </button>
              </div>
              <div className="stats-grid">
                <Stat
                  title="Total incoming materials"
                  value={overviewLots.length.toLocaleString()}
                  detail={
                    <>
                      <span className="mini-tag">
                        {overviewLots.filter((l) => l.category === "RM").length}{" "}
                        RM
                      </span>
                      <span>
                        {overviewLots.filter((l) => l.category === "PM").length}{" "}
                        packaging lots
                      </span>
                    </>
                  }
                  icon={<Package size={21} />}
                  onClick={() => nav("Incoming materials")}
                />
                <Stat
                  title="Pending inspections"
                  value={
                    overviewLots.filter(
                      (l) =>
                        !["Approved", "Rejected", "Quarantined"].includes(
                          l.status,
                        ),
                    ).length
                  }
                  detail={
                    <>
                      <span className="amber-text">
                        {
                          overdue.filter((l) =>
                            overviewLots.some((x) => x.id === l.id),
                          ).length
                        }{" "}
                        overdue
                      </span>
                      <span>require QA attention</span>
                    </>
                  }
                  icon={<ClipboardList size={21} />}
                  tone="amber"
                  onClick={() => nav("Laboratory testing")}
                />
                <Stat
                  title="QA approved"
                  value={
                    overviewLots.filter((l) => l.status === "Approved").length
                  }
                  detail={
                    <>
                      <span className="green-text">
                        {overviewLots.filter((l) => l.warehouse).length}{" "}
                        released
                      </span>
                      <span>to production</span>
                    </>
                  }
                  icon={<ShieldCheck size={21} />}
                  tone="green"
                  onClick={() => nav("Material release")}
                />
                <Stat
                  title="Quarantined / rejected"
                  value={
                    overviewLots.filter((l) =>
                      ["Quarantined", "Rejected"].includes(l.status),
                    ).length
                  }
                  detail={
                    <>
                      <span className="red-text">
                        {
                          overviewLots.filter((l) => l.status === "Quarantined")
                            .length
                        }{" "}
                        quarantined
                      </span>
                      <span>
                        {
                          overviewLots.filter((l) => l.status === "Rejected")
                            .length
                        }{" "}
                        rejected
                      </span>
                    </>
                  }
                  icon={<CircleAlert size={21} />}
                  tone="red"
                  onClick={() => nav("Nonconformance")}
                />
              </div>
              <section className="workflow-strip">
                {[
                  ["Document verification", "Documents pending", ClipboardList],
                  ["Pending testing", "Awaiting testing", FlaskConical],
                  ["Testing in progress", "Testing in progress", Activity],
                  ["Awaiting review", "Awaiting review", ClipboardCheck],
                  ["Re-sampling", "Re-sampling", RefreshCw],
                  ["SAP", "Awaiting SAP release", Truck],
                ].map(([key, label, Icon]) => (
                  <button
                    key={String(key)}
                    onClick={() =>
                      nav(
                        key === "SAP"
                          ? "Material release"
                          : key === "Awaiting review"
                            ? "Approval center"
                            : "Incoming materials",
                      )
                    }
                  >
                    <Icon size={18} />
                    <div>
                      <span>{String(label)}</span>
                      <strong>
                        {key === "SAP"
                          ? overviewLots.filter(
                              (l) =>
                                l.status === "Approved" &&
                                l.stickerAppliedAt &&
                                !l.sap,
                            ).length
                          : overviewLots.filter((l) => l.status === key).length}
                      </strong>
                    </div>
                  </button>
                ))}
              </section>
              <div className="analytics-row">
                <section className="panel trend-panel">
                  <div className="panel-heading">
                    <div>
                      <h3>Inspection outcome trends</h3>
                      <p>Approved and rejected lots by received month</p>
                    </div>
                    <div className="chart-legend">
                      <span>
                        <i style={{ background: "var(--chart-primary)" }} />
                        Approved
                      </span>
                      <span>
                        <i style={{ background: "var(--chart-warning)" }} />
                        Rejected
                      </span>
                    </div>
                  </div>
                  <div className="chart">
                    <TrendChart lots={overviewLots} />
                  </div>
                  <div className="chart-footer">
                    <ShieldCheck size={15} />
                    <span>Acceptance rate</span>
                    <strong>
                      {(() => {
                        const approved = overviewLots.filter(
                          (l) => l.disposition === "Approved",
                        ).length;
                        const reviewed = overviewLots.filter((l) =>
                          ["Approved", "Rejected"].includes(
                            l.disposition || "",
                          ),
                        ).length;
                        return reviewed
                          ? `${((approved / reviewed) * 100).toFixed(1)}%`
                          : "—";
                      })()}
                    </strong>
                    <small>of approved + rejected lots</small>
                  </div>
                </section>
                <section className="panel mix-panel">
                  <div className="panel-heading">
                    <div>
                      <h3>Incoming material mix</h3>
                      <p>Inspection lots by category</p>
                    </div>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => nav("Reports & analytics")}
                    >
                      View report
                    </Button>
                  </div>
                  <MixChart lots={overviewLots} />
                  <div className="mix-plants">
                    {["Plant A", "Plant C"].map((p) => (
                      <div key={p}>
                        <Factory size={15} />
                        <span>{p}</span>
                        <strong>
                          {overviewLots.filter((l) => l.plant === p).length}
                        </strong>
                        <small>lots</small>
                      </div>
                    ))}
                  </div>
                </section>
              </div>
              <div className="bottom-grid">
                <section className="panel queue-panel">
                  <div className="panel-heading">
                    <div className="actions">
                      <h3>Inspection work queue</h3>
                      <Badge>{pending.length} open</Badge>
                    </div>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => nav("Incoming materials")}
                    >
                      View all materials
                    </Button>
                  </div>
                  <LotTable
                    lots={pending.slice(0, 5)}
                    onOpen={onOpen}
                    compact
                  />
                  <div className="queue-bottom">
                    <span>
                      <span className="tiny-dot" />
                      Every incoming batch requires inspection.
                    </span>
                    <span>QA-QP-G16 / G17</span>
                  </div>
                </section>
                <section className="panel attention-panel">
                  <div className="panel-heading">
                    <h3>Needs attention</h3>
                    <span className="attention-count">
                      {needsAttention.length}
                    </span>
                  </div>
                  <div className="attention-items">
                    <button onClick={() => nav("Incoming materials")}>
                      <span className="attention-icon amber">
                        <FileBarChart2 size={19} />
                      </span>
                      <div>
                        <strong>Documents awaiting verification</strong>
                        <p>
                          {
                            filtered.filter(
                              (l) => l.status === "Document verification",
                            ).length
                          }{" "}
                          incoming lots need document review
                        </p>
                        <small>Review receiving documents</small>
                      </div>
                    </button>
                    <button onClick={() => nav("Material release")}>
                      <span className="attention-icon blue">
                        <Truck size={19} />
                      </span>
                      <div>
                        <strong>Approved, awaiting release</strong>
                        <p>
                          {
                            filtered.filter(
                              (l) => l.status === "Approved" && !l.warehouse,
                            ).length
                          }{" "}
                          lots have remaining release steps
                        </p>
                        <small>Check stickers and SAP confirmation</small>
                      </div>
                    </button>
                    <button onClick={() => nav("Nonconformance")}>
                      <span className="attention-icon red">
                        <CircleAlert size={19} />
                      </span>
                      <div>
                        <strong>Open nonconformance reports</strong>
                        <p>
                          {
                            state.ncrs.filter(
                              (n) =>
                                n.status !== "Closed" &&
                                filtered.some((l) => l.id === n.lotId),
                            ).length
                          }{" "}
                          cases awaiting corrective action
                        </p>
                        <small>Review containment and disposition</small>
                      </div>
                    </button>
                  </div>
                  <div className="attention-footer">
                    <ShieldCheck size={16} />
                    <p>
                      QA approval and SAP release are tracked as separate
                      decisions.
                    </p>
                  </div>
                </section>
              </div>
            </>
          ) : page === "Raw materials" ? (
            <RawMaterialsWorkspace actor={actor} notify={notify} openInspection={async id=>{if(isRawMaterialsOnly(actor)){notify("This delivery is in the QA inspection queue.");return;}const next=await loadState(actor);setState(next);setOpenId(id);}}>
              <IncomingPage canReceive={isWarehouse} lots={queueLots} title="Raw material inspection" onOpen={onOpen} onRegister={()=>setRegister(true)} onImport={()=>setImportOpen(true)}/>
            </RawMaterialsWorkspace>
          ) : queueTitles[page] ? (
            <IncomingPage
              canReceive={isWarehouse}
              key={page}
              lots={queueLots}
              title={queueTitles[page]}
              onOpen={onOpen}
              onRegister={() => setRegister(true)}
              onImport={() => setImportOpen(true)}
            />
          ) : page === "Material specifications" ? (
            <SpecificationsPage state={state} actor={actor} run={run} />
          ) : page === "Nonconformance" ? (
            <NonconformancePage
              state={state}
              actor={actor}
              run={run}
              onOpen={onOpen}
            />
          ) : page === "Sticker management" ? (
            <StickersPage
              state={state}
              lots={filtered}
              actor={actor}
              run={run}
              notify={notify}
            />
          ) : page === "Reports & analytics" ? (
            <ReportsPage state={state} lots={filtered} notify={notify} />
          ) : (
            <AdminPage state={state} actor={actor} run={run} notify={notify} />
          )}
          <footer className="app-footer">
            <span>
              Premier Quality Management System <span>·</span> Phase 1
            </span>
            <span>Controlled quality. Complete traceability.</span>
          </footer>
        </main>
      </div>
      <RegisterDialog
        open={register}
        close={() => setRegister(false)}
        run={run}
      />
      <ImportDialog
        open={importOpen}
        close={() => setImportOpen(false)}
        state={state}
        actor={actor}
        run={run}
      />
      {openLot && (
        <LotDialog
          key={openLot.id}
          lot={openLot}
          state={state}
          actor={actor}
          close={() => setOpenId(undefined)}
          run={run}
          notify={notify}
        />
      )}
      <Modal
        open={notifications}
        onOpenChange={setNotifications}
        title="Quality notifications"
        description="Current work requiring attention in your plant scope."
      >
        {needsAttention.slice(0, 20).map((l) => (
          <button
            className="notification-row"
            key={l.id}
            onClick={() => {
              setNotifications(false);
              onOpen(l);
            }}
          >
            <CircleAlert size={18} />
            <div>
              <strong>{l.name}</strong>
              <p>
                {l.grn} / {l.line} ·{" "}
                {l.status === "Approved" ? "Awaiting release steps" : l.status}
              </p>
            </div>
          </button>
        ))}
        {!needsAttention.length && (
          <Empty
            title="Nothing awaiting attention"
            description="The current work queue is clear."
          />
        )}
      </Modal>
      <Modal
        open={searchOpen}
        onOpenChange={setSearchOpen}
        title="Find a material"
        description="Search your permitted GRN lines, supplier batches, material codes and suppliers."
      >
        <div className="search-input global-search-field">
          <Search size={18} />
          <input
            autoFocus
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Material, GRN, supplier or batch…"
          />
        </div>
        {filtered
          .filter((l) =>
            [l.name, l.code, l.grn, l.batch, l.supplier]
              .join(" ")
              .toLowerCase()
              .includes(search.toLowerCase()),
          )
          .slice(0, 12)
          .map((l) => (
            <button
              className="notification-row"
              key={l.id}
              onClick={() => {
                setSearchOpen(false);
                onOpen(l);
              }}
            >
              <Package size={19} />
              <div>
                <strong>{l.name}</strong>
                <p>
                  {l.grn} / {l.line} · {l.plant} · {l.status}
                </p>
              </div>
            </button>
          ))}
      </Modal>
      <Modal
        open={!!trace}
        onOpenChange={(v) => {
          if (!v) {
            setTrace("");
            window.history.replaceState({}, "", window.location.pathname);
          }
        }}
        title="Sticker traceability"
        description="Permitted material identification only. Confidential laboratory results are not shown."
      >
        {qrLot && qrSticker ? (
          <>
            <Badge tone="green">
              {qrLot.warehouse ? "Released to production" : qrLot.status}
            </Badge>
            <h3 className="trace-title">{qrLot.name}</h3>
            <div className="lot-facts">
              <div>
                <small>REFERENCE</small>
                <strong>{qrSticker.reference}</strong>
              </div>
              <div>
                <small>MATERIAL CODE</small>
                <strong>{qrLot.code}</strong>
              </div>
              <div>
                <small>GRN / LINE</small>
                <strong>
                  {qrLot.grn} / {qrLot.line}
                </strong>
              </div>
              <div>
                <small>PLANT</small>
                <strong>{qrLot.plant}</strong>
              </div>
            </div>
            <p>Supplier batch: {qrLot.batch}</p>
            <p>Approval date: {formatDate(qrLot.approvedAt || "")}</p>
          </>
        ) : (
          <Empty
            title="Sticker not available"
            description="The reference may be voided or outside your account’s access scope."
          />
        )}
      </Modal>
      {isLive && <ChangePasswordDialog open={passwordOpen} close={() => setPasswordOpen(false)} notify={notify} />}
      <Modal
        open={help}
        onOpenChange={setHelp}
        title="PQMS workflow guide"
        description="Phase 1 · Incoming raw and packaging materials"
      >
        <ol className="help-list">
          <li>
            <b>Warehouse receives.</b> Register a GRN line or import an
            Excel/CSV export.
          </li>
          <li>
            <b>QA verifies.</b> Check receiving documents and pin an approved
            specification.
          </li>
          <li>
            <b>Inspect and test.</b> Record sampling handoff and complete the
            applicable test forms.
          </li>
          <li>
            <b>QA reviews.</b> Record conformity separately from the final
            disposition.
          </li>
          <li>
            <b>Issue and apply stickers.</b> Print controlled labels for the
            approved lot.
          </li>
          <li>
            <b>Warehouse confirms release.</b> Record manual SAP release, then
            warehouse acknowledgment.
          </li>
        </ol>
        <div className="callout warning">
          Demonstration mode uses synthetic records. Use the role selector to
          try each department’s permissions. AQL values, QA-QP-G17, detailed
          QA-QP-G11 and official material specifications must be supplied by QA
          management before production.
        </div>
      </Modal>
      {toast && (
        <div
          className={`toast ${toast.error ? "toast-error" : ""}`}
          role={toast.error ? "alert" : "status"}
        >
          {toast.error ? <CircleAlert size={20} /> : <Check size={20} />}
          <span>{toast.message}</span>
          <button
            aria-label="Dismiss notification"
            onClick={() => setToast(undefined)}
          >
            <X size={17} />
          </button>
        </div>
      )}
    </div>
  );
}
function Login({
  error,
  notify,
}: {
  error: string;
  notify: (m: string, error?: boolean) => void;
}) {
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState(error);
  useEffect(() => { setMessage(error); }, [error]);
  return (
    <div className="login-screen">
      <section className="login-brand">
        <div className="brand-icon">
          <Box size={36} />
        </div>
        <div className="eyebrow">PREMIER CENTRE GROUP</div>
        <h1>Quality at every step.</h1>
        <p>
          One controlled workspace for incoming inspection, laboratory testing,
          and material release.
        </p>
        <div>
          <Factory size={20} />
          Plant A & Plant C
        </div>
      </section>
      <section className="login-form">
        <ThemeToggle />
        <div className="eyebrow">PREMIER QUALITY MANAGEMENT</div>
        <h2>Sign in to your workspace</h2>
        <p>Use your authorized company account.</p>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            try {
              const f = new FormData(e.currentTarget);
              const { error } = await supabase().auth.signInWithPassword({
                email: String(f.get("email")),
                password: String(f.get("password")),
              });
              if (error) throw error;
            } catch (e) {
              setMessage((e as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          <Field label="Email address">
            <input name="email" type="email" autoComplete="username" required />
          </Field>
          <Field label="Password">
            <input
              name="password"
              type="password"
              autoComplete="current-password"
              required
            />
          </Field>
          {message && <div className="callout danger">{message}</div>}
          <Button variant="primary" disabled={busy}>
            {busy ? "Signing in…" : "Sign in"}
          </Button>
        </form>
        <p className="subtle">
          Account provisioning and password recovery are managed by your system
          administrator.
        </p>
      </section>
    </div>
  );
}
