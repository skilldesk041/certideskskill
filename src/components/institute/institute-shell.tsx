"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { signOut } from "firebase/auth";
import {
  Award,
  BarChart3,
  BookOpen,
  CalendarCheck,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  FileSpreadsheet,
  IndianRupee,
  Layers,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquare,
  PhoneCall,
  Search,
  Settings,
  User,
  UserCog,
  Users,
  Wallet,
  X,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/cn";
import {
  instituteNavGroups,
  instituteRouteTitles,
  type InstituteNavIcon,
} from "@/config/institute-nav";
import { hasStaffPermission } from "@/lib/security/permissions";
import { getClientAuth, isFirebaseClientConfigured } from "@/lib/firebase/client";
import { Logo } from "@/components/layout/logo";
import { SidebarMenu, type SidebarMenuGroup } from "@/components/portal/sidebar-menu";
import { PopupNotificationCenter } from "@/components/portal/popup-notification-center";
import { SignOutConfirmModal } from "@/components/portal/sign-out-confirm-modal";
import { ManageDevicesModal } from "@/components/portal/manage-devices-modal";
import { Badge } from "@/components/ui/badge";
import { IconButton } from "@/components/ui/icon-button";
import { ThemeToggle } from "@/components/theme/theme-toggle";
import {
  TopbarWalletButton,
  TopbarWalletModal,
} from "@/components/institute/topbar-wallet-modal";
import type { SessionUser } from "@/types/auth";

const iconComponents: Record<InstituteNavIcon, LucideIcon> = {
  layoutDashboard: LayoutDashboard,
  users: Users,
  bookOpen: BookOpen,
  layers: Layers,
  userCog: UserCog,
  calendarCheck: CalendarCheck,
  fileSpreadsheet: FileSpreadsheet,
  clipboardCheck: ClipboardCheck,
  award: Award,
  indianRupee: IndianRupee,
  phoneCall: PhoneCall,
  wallet: Wallet,
  barChart3: BarChart3,
  messageSquare: MessageSquare,
  settings: Settings,
};

export interface InstituteShellProps {
  user: SessionUser;
  institute: {
    id: string;
    name: string;
    code: string;
    walletBalancePaise: number;
    admissionFeePaise: number;
  };
  children: React.ReactNode;
}

export function InstituteShell({ user, institute, children }: InstituteShellProps) {
  const pathname = usePathname() ?? "/institute/dashboard";
  const router = useRouter();
  const [collapsed, setCollapsed] = React.useState(false);
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const [profileOpen, setProfileOpen] = React.useState(false);
  const [walletOpen, setWalletOpen] = React.useState(false);
  const [devicesOpen, setDevicesOpen] = React.useState(false);
  const [logoutConfirmOpen, setLogoutConfirmOpen] = React.useState(false);
  const [searchQuery, setSearchQuery] = React.useState("");
  const [searchResults, setSearchResults] = React.useState<
    Array<{ id: string; fullName: string; studentCode: string; courseName: string }>
  >([]);
  const [searchOpen, setSearchOpen] = React.useState(false);
  const [followUpBadge, setFollowUpBadge] = React.useState<number>(0);

  React.useEffect(() => {
    let active = true;
    fetch("/api/institute/finance/follow-ups/badge")
      .then((res) => (res.ok ? res.json() : null))
      .then((json: { ok?: boolean; data?: { count?: number } } | null) => {
        if (active && json?.ok && typeof json.data?.count === "number") {
          setFollowUpBadge(json.data.count);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  React.useEffect(() => {
    const q = searchQuery.trim();
    if (q.length < 2) {
      return;
    }
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(
          `/api/institute/students?search=${encodeURIComponent(q)}`
        );
        const json = (await res.json()) as {
          ok: boolean;
          data?: {
            students?: Array<{
              id: string;
              fullName: string;
              studentCode: string;
              courseName: string;
            }>;
          };
        };
        if (res.ok && json.ok && json.data?.students) {
          setSearchResults(json.data.students.slice(0, 6));
          setSearchOpen(true);
        }
      } catch {
        // ignore network errors during live search
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [searchQuery]);
  const [loggingOut, setLoggingOut] = React.useState(false);

  const visibleGroups = React.useMemo(
    () =>
      instituteNavGroups
        .map((group) => ({
          ...group,
          items: group.items.filter(
            (item) =>
              !item.requiredPermission ||
              hasStaffPermission(user, item.requiredPermission)
          ),
        }))
        .filter((group) => group.items.length > 0),
    [user]
  );

  const menuGroups = React.useMemo<SidebarMenuGroup[]>(
    () =>
      visibleGroups.map((group) => ({
        title: group.title,
        items: group.items.map((item) => ({
          label: item.label,
          href: item.href,
          icon: iconComponents[item.icon],
          ...(item.href === "/institute/fees/follow-ups" && followUpBadge > 0
            ? { badgeCount: followUpBadge }
            : {}),
        })),
      })),
    [visibleGroups, followUpBadge]
  );

  const pageTitle = React.useMemo(() => {
    if (instituteRouteTitles[pathname]) {
      return instituteRouteTitles[pathname];
    }
    if (pathname.startsWith("/institute/students/")) {
      return "Student Details";
    }
    return "Institute Portal";
  }, [pathname]);

  const breadcrumbs = React.useMemo(() => {
    const segments = pathname.split("/").filter(Boolean);
    return segments.slice(1).map((seg, idx) => ({
      label: seg.charAt(0).toUpperCase() + seg.slice(1).replace(/-/g, " "),
      href: "/institute/" + segments.slice(1, idx + 2).join("/"),
    }));
  }, [pathname]);

  const lowBalance = institute.walletBalancePaise < institute.admissionFeePaise * 2;

  const handleLogout = async () => {
    setLoggingOut(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
      if (isFirebaseClientConfigured()) {
        await signOut(getClientAuth()).catch(() => undefined);
      }
      router.push("/");
    } finally {
      setLoggingOut(false);
    }
  };

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchQuery.trim();
    if (q) {
      router.push(`/institute/students?search=${encodeURIComponent(q)}`);
    } else {
      router.push("/institute/students");
    }
  };

  const renderNavContent = (isMobile: boolean) => (
    <div className="flex h-full flex-col">
      <div
        className={cn(
          "border-border flex h-16 shrink-0 items-center border-b px-4",
          collapsed && !isMobile ? "justify-center" : "justify-between"
        )}
      >
        {(!collapsed || isMobile) && <Logo href="/institute/dashboard" />}
        {isMobile ? (
          <IconButton
            variant="ghost"
            size="sm"
            aria-label="Close navigation drawer"
            onClick={() => setMobileOpen(false)}
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </IconButton>
        ) : (
          <button
            type="button"
            onClick={() => setCollapsed((prev) => !prev)}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            className="border-border bg-background text-muted hover:bg-surface hover:text-foreground flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border transition-colors"
          >
            {collapsed ? (
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            ) : (
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        )}
      </div>

      <SidebarMenu
        groups={menuGroups}
        pathname={pathname}
        collapsed={collapsed}
        isMobile={isMobile}
        ariaLabel="Institute sidebar navigation"
        onNavigate={() => setMobileOpen(false)}
        isItemActive={(href, currentPath) =>
          currentPath === href ||
          (href !== "/institute/dashboard" && currentPath.startsWith(`${href}/`))
        }
      />

      {(!collapsed || isMobile) && (
        <div className="border-border border-t p-3">
          <div className="border-border bg-surface rounded-lg border p-3">
            <p className="text-foreground truncate text-xs font-semibold">
              {institute.name}
            </p>
            <div className="text-muted mt-1 flex items-center justify-between text-[11px]">
              <span className="font-mono">{institute.code}</span>
              <span className="text-foreground font-semibold">
                ₹{(institute.walletBalancePaise / 100).toFixed(0)}
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  );

  return (
    <div className="bg-surface text-foreground flex min-h-screen">
      {/* Desktop Sidebar */}
      <aside
        className={cn(
          "border-border bg-background hidden shrink-0 border-r transition-all duration-200 lg:block",
          collapsed ? "w-[72px]" : "w-64"
        )}
      >
        <div className="sticky top-0 h-screen">{renderNavContent(false)}</div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="border-border bg-background relative z-10 h-full w-72 border-r shadow-xl">
            {renderNavContent(true)}
          </aside>
        </div>
      )}

      {/* Main Content Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {user.role === "super_admin" && (
          <div className="bg-navy flex flex-wrap items-center justify-between gap-2 px-4 py-2 text-xs text-white sm:px-6">
            <div className="flex items-center gap-2">
              <span className="inline-block h-2 w-2 rounded-full bg-emerald-400" />
              <span className="font-semibold">Super Admin Live Portal Impression:</span>
              <span className="text-slate-200">
                {institute.name} ({institute.code})
              </span>
            </div>
            <button
              type="button"
              onClick={async () => {
                const res = await fetch("/api/su/impression", { method: "DELETE" });
                const json = (await res.json()) as { data?: { redirectUrl?: string } };
                window.location.assign(
                  json.data?.redirectUrl ?? `/su/institutes/${institute.id}`
                );
              }}
              className="cursor-pointer rounded-md bg-white/15 px-2.5 py-1 text-[11px] font-semibold text-white transition hover:bg-white/25"
            >
              Exit Live Impression &rarr;
            </button>
          </div>
        )}
        {/* Topbar */}
        <header className="border-border bg-background/95 sticky top-0 z-30 flex h-16 shrink-0 items-center justify-between gap-4 border-b px-4 backdrop-blur-md sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <div className="lg:hidden">
              <IconButton
                variant="ghost"
                size="sm"
                aria-label="Open navigation menu"
                onClick={() => setMobileOpen(true)}
              >
                <Menu className="h-5 w-5" aria-hidden="true" />
              </IconButton>
            </div>
            <div className="min-w-0">
              <h1 className="text-foreground truncate text-base font-semibold sm:text-lg">
                {pageTitle}
              </h1>
              <nav
                aria-label="Breadcrumb"
                className="text-muted hidden items-center gap-1 text-xs sm:flex"
              >
                <span>{institute.code}</span>
                {breadcrumbs.map((crumb) => (
                  <React.Fragment key={crumb.href}>
                    <span>/</span>
                    <Link
                      prefetch={false}
                      href={crumb.href}
                      className="hover:text-foreground"
                    >
                      {crumb.label}
                    </Link>
                  </React.Fragment>
                ))}
              </nav>
            </div>
          </div>

          <div className="flex items-center gap-2.5 sm:gap-3">
            <form onSubmit={handleSearch} className="hidden md:block">
              <div className="relative">
                <Search
                  className="text-muted pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  placeholder="Search students..."
                  aria-label="Search students"
                  value={searchQuery}
                  onChange={(e) => {
                    const val = e.target.value;
                    setSearchQuery(val);
                    if (val.trim().length < 2) {
                      setSearchResults([]);
                      setSearchOpen(false);
                    }
                  }}
                  onFocus={() => {
                    if (searchQuery.trim().length >= 2) setSearchOpen(true);
                  }}
                  onBlur={() => {
                    setTimeout(() => setSearchOpen(false), 180);
                  }}
                  className="border-border bg-surface text-foreground placeholder:text-muted focus-visible:outline-primary h-9 w-52 rounded-lg border pr-3 pl-8 text-xs focus-visible:outline-2"
                />
                {searchOpen && searchQuery.trim().length >= 2 ? (
                  <div className="border-border bg-background absolute top-10 right-0 z-50 w-72 rounded-xl border p-1.5 shadow-lg">
                    {searchResults.length === 0 ? (
                      <p className="text-muted px-3 py-2.5 text-center text-xs">
                        No matching students found.
                      </p>
                    ) : (
                      searchResults.map((st) => (
                        <button
                          key={st.id}
                          type="button"
                          onClick={() => {
                            setSearchOpen(false);
                            setSearchQuery("");
                            router.push(`/institute/students/${st.id}`);
                          }}
                          className="hover:bg-surface flex w-full flex-col items-start rounded-lg px-3 py-2 text-left text-xs"
                        >
                          <span className="text-foreground font-semibold">
                            {st.fullName}
                          </span>
                          <span className="text-muted text-[11px]">
                            {st.studentCode} • {st.courseName}
                          </span>
                        </button>
                      ))
                    )}
                  </div>
                ) : null}
              </div>
            </form>

            <TopbarWalletButton
              balancePaise={institute.walletBalancePaise}
              lowBalance={lowBalance}
              onClick={() => setWalletOpen(true)}
            />

            <ThemeToggle />

            {/* Popup Messages & Notifications */}
            <PopupNotificationCenter
              extraAlert={
                lowBalance
                  ? {
                      title: "Low Wallet Balance",
                      description: `Balance is ₹${(institute.walletBalancePaise / 100).toFixed(2)}. Recharge to avoid admission interruptions.`,
                      href: "/institute/wallet",
                    }
                  : null
              }
            />

            {/* Profile Dropdown */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setProfileOpen((p) => !p);
                }}
                className="border-border bg-background text-foreground hover:bg-surface flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs font-medium"
              >
                <span className="bg-navy flex h-6 w-6 items-center justify-center rounded-full text-white">
                  <User className="h-3.5 w-3.5" aria-hidden="true" />
                </span>
                <span className="hidden max-w-[120px] truncate sm:inline">
                  {user.email ?? institute.code}
                </span>
                <ChevronDown className="text-muted h-3.5 w-3.5" aria-hidden="true" />
              </button>

              {profileOpen && (
                <div className="border-border bg-background absolute right-0 mt-2 w-56 rounded-xl border p-2 shadow-lg">
                  <div className="border-border border-b px-2.5 py-2">
                    <p className="text-foreground truncate text-xs font-semibold">
                      {institute.name}
                    </p>
                    <Badge variant="outline" className="mt-1">
                      {user.role}
                    </Badge>
                  </div>
                  <div className="mt-1 space-y-0.5 text-xs">
                    <Link
                      prefetch={false}
                      href="/institute/profile"
                      onClick={() => setProfileOpen(false)}
                      className="text-foreground hover:bg-surface block rounded-lg px-2.5 py-2"
                    >
                      Institute Profile
                    </Link>
                    <Link
                      prefetch={false}
                      href="/institute/settings"
                      onClick={() => setProfileOpen(false)}
                      className="text-foreground hover:bg-surface block rounded-lg px-2.5 py-2"
                    >
                      Account &amp; Institute Settings
                    </Link>
                    <Link
                      prefetch={false}
                      href="/scan-login"
                      onClick={() => setProfileOpen(false)}
                      className="text-primary hover:bg-surface block rounded-lg px-2.5 py-2 font-semibold"
                    >
                      Scan &amp; Login on PC
                    </Link>
                    <button
                      type="button"
                      onClick={() => {
                        setProfileOpen(false);
                        setDevicesOpen(true);
                      }}
                      className="text-foreground hover:bg-surface block w-full cursor-pointer rounded-lg px-2.5 py-2 text-left"
                    >
                      Manage Devices
                    </button>
                    <button
                      type="button"
                      disabled={loggingOut}
                      onClick={() => {
                        setProfileOpen(false);
                        setLogoutConfirmOpen(true);
                      }}
                      className="text-danger hover:bg-danger-soft flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-left"
                    >
                      <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                      {loggingOut ? "Signing out..." : "Sign Out"}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        <main
          id="main-content"
          className="portal-main min-w-0 flex-1 overflow-x-hidden p-3 sm:p-5 lg:p-6"
        >
          {children}
        </main>
      </div>

      <TopbarWalletModal
        open={walletOpen}
        onClose={() => setWalletOpen(false)}
        institute={institute}
      />
      <SignOutConfirmModal
        open={logoutConfirmOpen}
        loading={loggingOut}
        onCancel={() => setLogoutConfirmOpen(false)}
        onConfirm={() => void handleLogout()}
      />
      <ManageDevicesModal open={devicesOpen} onClose={() => setDevicesOpen(false)} />
    </div>
  );
}
