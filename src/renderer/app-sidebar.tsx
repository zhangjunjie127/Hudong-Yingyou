import { InfoCircle, LogOut, MoreHorizontal, Settings, UserRound } from "./icons.js";
import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { useAuth } from "./auth.js";
import { type AppNavigationTarget, type SidebarPage } from "./routes.js";
import { UserAvatar } from "./user-avatar.js";
import brandMark from "../shared/assets/ohmygame-mark-v2.svg";
import { t } from "./i18n.js";

interface AppSidebarProps {
  active?: SidebarPage;
  onNavigate: (page: AppNavigationTarget) => void;
}

const DEFAULT_SIDEBAR_WIDTH = 240;
const MIN_SIDEBAR_WIDTH = 208;
const MAX_SIDEBAR_WIDTH = 272;
const SIDEBAR_WIDTH_STORAGE_KEY = "ohmygame-sidebar-width";
const ACCOUNT_MENU_ITEMS = [
  { section: "account", label: "settings.nav.account", icon: UserRound },
  { section: "appearance", label: "settings.nav.settings", icon: Settings },
  { section: "about", label: "settings.nav.about", icon: InfoCircle },
] as const;

export function AppSidebar({ active, onNavigate }: AppSidebarProps) {
  const auth = useAuth();
  const [sidebarWidth, setSidebarWidth] = useState(readSidebarWidth);
  const [resizing, setResizing] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [signOutError, setSignOutError] = useState(false);
  const sidebar = useRef<HTMLElement>(null);
  const account = useRef<HTMLDivElement>(null);
  const accountTrigger = useRef<HTMLButtonElement>(null);
  const accountMenuId = useId();
  const sidebarWidthRef = useRef(sidebarWidth);
  const resizingRef = useRef(false);

  useLayoutEffect(() => {
    sidebar.current?.parentElement?.style.setProperty("--sidebar-width", `${sidebarWidth}px`);
  }, [sidebarWidth]);

  useEffect(() => {
    if (window.matchMedia("(max-width: 720px)").matches) {
      sidebar.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
  }, [active]);

  useEffect(() => {
    if (!accountMenuOpen) return;
    account.current?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus();
    const close = (event: PointerEvent) => {
      if (!account.current?.contains(event.target as Node)) setAccountMenuOpen(false);
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [accountMenuOpen]);

  function handleAccountKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    if (event.key === "Escape" && accountMenuOpen) {
      event.preventDefault();
      setAccountMenuOpen(false);
      accountTrigger.current?.focus();
      return;
    }
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    if (!accountMenuOpen) {
      if (event.target !== accountTrigger.current) return;
      event.preventDefault();
      setAccountMenuOpen(true);
      return;
    }
    event.preventDefault();
    const items = Array.from(account.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? []);
    const current = items.indexOf(document.activeElement as HTMLButtonElement);
    const index = event.key === "Home" ? 0 : event.key === "End" ? items.length - 1
      : (current + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
    items[index]?.focus();
  }

  function resize(clientX: number): void {
    const shell = sidebar.current?.parentElement;
    const bounds = shell?.getBoundingClientRect();
    if (!shell || !bounds) return;
    const width = clampSidebarWidth(Math.round(clientX - bounds.left));
    sidebarWidthRef.current = width;
    shell.style.setProperty("--sidebar-width", `${width}px`);
  }

  function finishResize(): void {
    if (!resizingRef.current) return;
    resizingRef.current = false;
    setResizing(false);
    setSidebarWidth(sidebarWidthRef.current);
    localStorage.setItem(SIDEBAR_WIDTH_STORAGE_KEY, String(sidebarWidthRef.current));
  }

  function resetWidth(): void {
    sidebarWidthRef.current = DEFAULT_SIDEBAR_WIDTH;
    setSidebarWidth(DEFAULT_SIDEBAR_WIDTH);
    localStorage.setItem(SIDEBAR_WIDTH_STORAGE_KEY, String(DEFAULT_SIDEBAR_WIDTH));
  }

  function resizeWithKeyboard(event: KeyboardEvent<HTMLDivElement>): void {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const direction = event.key === "ArrowLeft" ? -1 : 1;
    const nextWidth = clampSidebarWidth(sidebarWidthRef.current + direction * 8);
    sidebarWidthRef.current = nextWidth;
    setSidebarWidth(nextWidth);
    localStorage.setItem(SIDEBAR_WIDTH_STORAGE_KEY, String(nextWidth));
  }

  return (
    <aside className={`home-sidebar${resizing ? " home-sidebar-resizing" : ""}`} ref={sidebar}>
      {resizing ? <div className="home-sidebar-resize-shield" /> : null}
      <div className="home-sidebar-header-spacer" aria-hidden="true" />
      <div className="home-sidebar-brand">
        <img src={brandMark} alt="PuTeng Game" />
        <span>PuTeng Game</span>
      </div>
      <nav aria-label={t("sidebar.mainNavigation")}>
        <NavigationItem active={active === "home"} icon="home" label={t("sidebar.home")} onClick={() => onNavigate("home")} />
        <NavigationItem active={active === "projects"} icon="project" label={t("sidebar.projects")} onClick={() => onNavigate("projects")} />
        <NavigationItem active={active === "library"} icon="library" label={t("sidebar.library")} onClick={() => onNavigate("library")} />
        <NavigationItem active={active === "interactive-story"} icon="interactive-story" label={t("projectType.interactive-story")} onClick={() => onNavigate("interactive-story")} />
      </nav>
      <div className="home-sidebar-account" ref={account} onKeyDown={handleAccountKeyDown} onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setAccountMenuOpen(false);
      }}>
        {auth.state.status === "signed-in" ? (
          <>
            <button className="home-sidebar-account-main" type="button" ref={accountTrigger} aria-label={t("sidebar.openAccountMenu")} aria-haspopup="menu" aria-controls={accountMenuOpen ? accountMenuId : undefined} aria-expanded={accountMenuOpen} onClick={() => {
              setAccountMenuOpen((open) => !open);
            }}>
              <UserAvatar className="home-sidebar-avatar" name={auth.state.user.name} avatarUrl={auth.state.user.avatarUrl} />
              <span className="home-sidebar-account-name" title={auth.state.user.email}>{auth.state.user.name}</span>
            </button>
            <button className="home-sidebar-sign-out" type="button" aria-label={t("common.signOut")} title={t("common.signOut")} onClick={() => {
              setSignOutError(false);
              void auth.signOut().catch(() => setSignOutError(true));
            }}>
              <LogOut size={16} aria-hidden="true" />
            </button>
          </>
        ) : (
          <>
            <button className="home-sidebar-sign-in-main" type="button" onClick={auth.openSignIn} disabled={auth.state.status === "loading"}>
              <span className="home-sidebar-signed-out-icon" aria-hidden="true"><UserRound size={16} /></span>
              <span className="home-sidebar-account-name">{auth.state.status === "loading" ? t("sidebar.loadingAccount") : t("common.signIn")}</span>
            </button>
            <button className="home-sidebar-account-menu" type="button" ref={accountTrigger} aria-label={t("sidebar.applicationMenu")} aria-haspopup="menu" aria-controls={accountMenuOpen ? accountMenuId : undefined} aria-expanded={accountMenuOpen} onClick={() => setAccountMenuOpen((open) => !open)}><MoreHorizontal size={16} /></button>
          </>
        )}
        {accountMenuOpen ? (
          <div className="home-sidebar-account-popover" id={accountMenuId} role="menu" aria-label={t("sidebar.applicationMenu")}>
            {ACCOUNT_MENU_ITEMS.map(({ section, label, icon: Icon }) => (
              <button type="button" role="menuitem" tabIndex={-1} key={section} onClick={() => {
                setAccountMenuOpen(false);
                onNavigate({ page: "settings", section });
              }}>
                <Icon size={16} />
                <span>{t(label)}</span>
              </button>
            ))}
          </div>
        ) : null}
      </div>
      {signOutError ? <span className="home-sidebar-sign-out-error" role="alert">{t("sidebar.signOutFailed")}</span> : null}
      <div
        className="home-sidebar-resizer"
        role="separator"
        aria-label={t("sidebar.resize")}
        aria-orientation="vertical"
        aria-valuemin={MIN_SIDEBAR_WIDTH}
        aria-valuemax={MAX_SIDEBAR_WIDTH}
        aria-valuenow={sidebarWidth}
        tabIndex={0}
        onDoubleClick={resetWidth}
        onKeyDown={resizeWithKeyboard}
        onPointerDown={(event) => {
          if (!event.isPrimary || event.button !== 0) return;
          event.preventDefault();
          event.currentTarget.setPointerCapture(event.pointerId);
          resizingRef.current = true;
          setResizing(true);
        }}
        onPointerMove={(event) => {
          if (event.currentTarget.hasPointerCapture(event.pointerId)) resize(event.clientX);
        }}
        onPointerUp={(event) => {
          event.currentTarget.releasePointerCapture(event.pointerId);
          finishResize();
        }}
        onPointerCancel={finishResize}
        onLostPointerCapture={finishResize}
      />
    </aside>
  );
}

function clampSidebarWidth(width: number): number {
  return Math.min(MAX_SIDEBAR_WIDTH, Math.max(MIN_SIDEBAR_WIDTH, width));
}

export function readSidebarWidth(): number {
  const stored = Number(localStorage.getItem(SIDEBAR_WIDTH_STORAGE_KEY));
  return Number.isFinite(stored) && stored > 0 ? clampSidebarWidth(stored) : DEFAULT_SIDEBAR_WIDTH;
}

function NavigationItem({
  active,
  icon,
  label,
  onClick,
}: {
  active: boolean;
  icon: "home" | "project" | "library" | "interactive-story";
  label: string;
  onClick: () => void;
}) {
  const content = <><span className={`home-nav-icon home-nav-icon-${icon}`} aria-hidden="true" /><span>{label}</span></>;
  return (
    <button
      className={`home-nav-item${active ? " home-nav-item-active" : ""}`}
      type="button"
      onClick={onClick}
      title={label}
      aria-label={label}
      aria-current={active ? "page" : undefined}
    >
      {content}
    </button>
  );
}
