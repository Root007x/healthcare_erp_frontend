"use client";

import NextLink from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useId, useState, type FormEvent, type ReactNode } from "react";
import AppBar from "@mui/material/AppBar";
import Avatar from "@mui/material/Avatar";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import Drawer from "@mui/material/Drawer";
import MuiIconButton from "@mui/material/IconButton";
import InputAdornment from "@mui/material/InputAdornment";
import List from "@mui/material/List";
import ListItemButton from "@mui/material/ListItemButton";
import OutlinedInput from "@mui/material/OutlinedInput";
import Toolbar from "@mui/material/Toolbar";
import CloseRounded from "@mui/icons-material/CloseRounded";
import ExpandMoreRounded from "@mui/icons-material/ExpandMoreRounded";
import LogoutRounded from "@mui/icons-material/LogoutRounded";
import MenuRounded from "@mui/icons-material/MenuRounded";
import PersonRounded from "@mui/icons-material/PersonRounded";
import { api, isApiError } from "@/api/client";
import { hasSession } from "@/api/client";
import type { Patient } from "@/api/types";
import { useAuth } from "@/auth/AuthProvider";
import { config } from "@/config";
import { useHospitalZone, useMounted, useNow } from "@/lib/hooks";
import { hospitalClock, zoneShortName } from "@/lib/time";
import { fontMono, fontSans } from "@/theme/theme";
import { visuallyHidden } from "@/theme/visuallyHidden";
import { LoadingBlock, Menu, MenuItem, MenuLabel, MenuSeparator, Spinner } from "@/components/ui";
import { visibleNav } from "./nav";

const DRAWER_WIDTH = 264;
const noPrint = { displayPrint: "none" } as const;

function Brand() {
  return (
    <Box
      component={NextLink}
      href="/"
      sx={{ display: "flex", alignItems: "center", gap: 1.25, px: 2.5, py: 2, color: "text.primary", textDecoration: "none" }}
    >
      <Box component="svg" viewBox="0 0 32 32" aria-hidden sx={{ width: 28, height: 28, flexShrink: 0 }}>
        <rect width="32" height="32" rx="8" fill="var(--mui-palette-primary-main)" />
        <path d="M13 7h6v6h6v6h-6v6h-6v-6H7v-6h6z" fill="var(--mui-palette-primary-contrastText)" />
      </Box>
      <Box component="span" sx={{ typography: "body1", fontWeight: 500, lineHeight: 1.25 }}>
        {config.hospitalName}
      </Box>
    </Box>
  );
}

/** The Material navigation drawer's list: group labels and pill-shaped items. */
function SideNav({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  const { canAll, canAny, doctorId } = useAuth();
  const groups = visibleNav(canAll, canAny, !!doctorId);
  // The drawer and the sidebar can both be mounted: keep their label ids apart.
  const navId = useId();
  // Longest matching href wins, so /billing/invoices doesn't also light up /billing.
  const all = groups.flatMap((g) => g.items.map((i) => i.href));
  const active = all
    .filter((h) => pathname === h || pathname.startsWith(h + "/"))
    .sort((a, b) => b.length - a.length)[0];

  return (
    <Box component="nav" aria-label="Main" sx={{ flex: 1, overflowY: "auto", px: 1.5, pb: 3 }}>
      {groups.map((g, gi) => (
        <Box key={g.label} sx={{ mt: gi === 0 ? 0.5 : 2 }}>
          <Box
            component="p"
            id={`${navId}-${g.label}`}
            sx={{ m: 0, px: 2, pb: 0.5, typography: "caption", fontWeight: 500, color: "text.muted" }}
          >
            {g.label}
          </Box>
          <List disablePadding aria-labelledby={`${navId}-${g.label}`}>
            {g.items.map((item) => {
              const isActive = item.href === active;
              const Icon = item.icon;
              return (
                <li key={item.href}>
                  <ListItemButton
                    component={NextLink}
                    href={item.href}
                    onClick={onNavigate}
                    aria-current={isActive ? "page" : undefined}
                    sx={{
                      minHeight: 40,
                      px: 2,
                      gap: 1.5,
                      borderRadius: 999,
                      typography: "body2",
                      fontWeight: 500,
                      color: isActive ? "primary.onContainer" : "text.secondary",
                      bgcolor: isActive ? "primary.container" : "transparent",
                      "&:hover": { bgcolor: isActive ? "primary.container" : "action.hover", color: isActive ? "primary.onContainer" : "text.primary" },
                      "&.Mui-focusVisible": { bgcolor: isActive ? "primary.container" : "action.hover", outlineOffset: -2 },
                    }}
                  >
                    <Icon sx={{ fontSize: 20, color: isActive ? "primary.onContainer" : "text.muted" }} aria-hidden />
                    {item.label}
                  </ListItemButton>
                </li>
              );
            })}
          </List>
        </Box>
      ))}
    </Box>
  );
}

function HospitalClock() {
  useHospitalZone();
  const now = useNow(15_000);
  const { day, time } = hospitalClock(now);
  return (
    <Box sx={{ display: { xs: "none", sm: "block" }, textAlign: "right", lineHeight: 1.25 }} title="Hospital time">
      <Box component="p" sx={{ m: 0, typography: "body2", fontWeight: 500, fontVariantNumeric: "tabular-nums", color: "text.primary" }}>
        {day}, {time}
      </Box>
      <Box component="p" sx={{ m: 0, typography: "caption", color: "text.muted" }}>
        {zoneShortName()} time
      </Box>
    </Box>
  );
}

/** Open a patient straight from the number on their card (guide 3.2). */
function PatientJump() {
  const router = useRouter();
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const n = value.trim();
    if (!n) return;
    setBusy(true);
    setError(null);
    try {
      const p = await api.get<Patient>(`/patients/by-number/${encodeURIComponent(n)}`);
      setValue("");
      router.push(`/patients/${p.id}`);
    } catch (err) {
      setError(isApiError(err) ? err.detail : "Couldn't look that number up.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Box component="form" onSubmit={submit} role="search" sx={{ position: "relative", width: "100%", maxWidth: 256 }}>
      <Box component="label" htmlFor="patient-jump" sx={visuallyHidden}>
        Open patient by number
      </Box>
      <OutlinedInput
        fullWidth
        value={value}
        onChange={(e) => {
          setValue(e.target.value);
          setError(null);
        }}
        error={!!error}
        endAdornment={
          busy ? (
            <InputAdornment position="end">
              <Spinner sx={{ width: 16, height: 16, color: "text.muted" }} />
            </InputAdornment>
          ) : null
        }
        sx={{ "& input": { fontFamily: fontMono, fontSize: "0.875rem" }, "& input::placeholder": { fontFamily: fontSans } }}
        slotProps={{
          input: {
            id: "patient-jump",
            placeholder: "Patient number, e.g. P-000123",
            autoComplete: "off",
            spellCheck: false,
            "aria-invalid": error ? true : undefined,
            "aria-describedby": error ? "patient-jump-error" : undefined,
          },
        }}
      />
      {error && (
        <Box
          component="p"
          id="patient-jump-error"
          role="alert"
          sx={{
            position: "absolute",
            left: 0,
            top: "100%",
            zIndex: 1200,
            mt: 0.5,
            mb: 0,
            borderRadius: "4px",
            bgcolor: "surfaces.inverse",
            color: "surfaces.onInverse",
            px: 1.25,
            py: 0.5,
            typography: "caption",
            boxShadow: 3,
          }}
        >
          {error}
        </Box>
      )}
    </Box>
  );
}

function UserMenu() {
  const { user, staff, signOut } = useAuth();
  const router = useRouter();
  if (!user) return null;
  const name = user.full_name || user.email;
  return (
    <Menu
      trigger={
        <ButtonBase
          aria-label="Account menu"
          sx={{ display: "flex", alignItems: "center", gap: 1, borderRadius: 999, py: 0.5, pl: 0.5, pr: 1, textAlign: "left", "&:hover": { bgcolor: "action.hover" } }}
        >
          <Avatar sx={{ width: 32, height: 32, fontSize: "0.875rem", fontWeight: 500, bgcolor: "primary.container", color: "primary.onContainer" }}>
            {initials(name)}
          </Avatar>
          <Box component="span" sx={{ display: { xs: "none", md: "block" }, lineHeight: 1.25 }}>
            <Box component="span" sx={{ display: "block", maxWidth: 160, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", typography: "body2", fontWeight: 500, color: "text.primary" }}>
              {name}
            </Box>
            <Box component="span" sx={{ display: "block", maxWidth: 160, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", typography: "caption", color: "text.muted" }}>
              {staff?.designation || user.roles.map((r) => r.name.replace(/_/g, " ")).join(", ") || "No role"}
            </Box>
          </Box>
          <ExpandMoreRounded sx={{ fontSize: 18, color: "text.muted" }} aria-hidden />
        </ButtonBase>
      }
    >
      <MenuLabel>{user.email}</MenuLabel>
      <MenuSeparator />
      <MenuItem icon={<PersonRounded fontSize="small" />} onSelect={() => router.push("/account")}>
        My account
      </MenuItem>
      <MenuItem icon={<LogoutRounded fontSize="small" />} onSelect={() => void signOut()}>
        Sign out
      </MenuItem>
    </Menu>
  );
}

function initials(name: string) {
  const parts = name.replace(/@.*/, "").split(/[\s._-]+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "")).toUpperCase() || "?";
}

export function AppShell({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const { user, loading, can } = useAuth();
  const [drawer, setDrawer] = useState(false);
  const mounted = useMounted();
  useEffect(() => {
    if (mounted && !hasSession()) {
      router.replace(`/login?next=${encodeURIComponent(pathname)}`);
    }
  }, [mounted, pathname, router]);

  if (!mounted || loading || !user) {
    return (
      <Box sx={{ display: "grid", minHeight: "100dvh", placeItems: "center" }}>
        <LoadingBlock label="Opening your workspace" />
      </Box>
    );
  }

  return (
    <Box sx={{ minHeight: "100dvh", display: { lg: "grid" }, gridTemplateColumns: { lg: `${DRAWER_WIDTH}px minmax(0, 1fr)` } }}>
      <Box
        component="a"
        href="#main"
        sx={{
          ...visuallyHidden,
          "&:focus": {
            position: "fixed",
            left: 16,
            top: 12,
            width: "auto",
            height: "auto",
            clip: "auto",
            m: 0,
            zIndex: 1500,
            bgcolor: "background.paper",
            color: "text.primary",
            px: 1.5,
            py: 1,
            borderRadius: "8px",
            boxShadow: 3,
            typography: "body2",
            fontWeight: 500,
          },
        }}
      >
        Skip to content
      </Box>

      {/* The permanent navigation drawer, from lg. */}
      <Box
        component="aside"
        sx={{
          position: "sticky",
          top: 0,
          height: "100dvh",
          display: { xs: "none", lg: "flex" },
          flexDirection: "column",
          borderRight: 1,
          borderColor: "divider",
          bgcolor: "background.default",
          ...noPrint,
        }}
      >
        <Brand />
        <SideNav />
      </Box>

      {/* The modal navigation drawer, below lg. */}
      <Drawer
        open={drawer}
        onClose={() => setDrawer(false)}
        sx={{ display: { lg: "none" }, ...noPrint }}
        slotProps={{
          paper: {
            role: "dialog",
            "aria-label": "Navigation",
            sx: { width: 288, maxWidth: "85vw", bgcolor: "background.default", borderTopRightRadius: 16, borderBottomRightRadius: 16 },
          },
        }}
      >
        <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", pr: 1 }}>
          <Brand />
          <MuiIconButton onClick={() => setDrawer(false)} aria-label="Close navigation">
            <CloseRounded />
          </MuiIconButton>
        </Box>
        <SideNav onNavigate={() => setDrawer(false)} />
      </Drawer>

      <Box sx={{ minWidth: 0 }}>
        <AppBar
          position="sticky"
          sx={{ top: 0, zIndex: 1100, bgcolor: "background.default", borderBottom: 1, borderColor: "divider", ...noPrint }}
        >
          <Toolbar disableGutters sx={{ minHeight: { xs: 56 }, gap: 1.5, px: { xs: 2, sm: 3 } }}>
            <MuiIconButton
              onClick={() => setDrawer(true)}
              aria-label="Open navigation"
              sx={{ ml: -1, display: { lg: "none" }, color: "text.secondary" }}
            >
              <MenuRounded />
            </MuiIconButton>
            {can("patients:read") ? <PatientJump /> : <Box sx={{ flex: 1 }} />}
            <Box sx={{ ml: "auto", display: "flex", alignItems: "center", gap: 2 }}>
              <HospitalClock />
              <UserMenu />
            </Box>
          </Toolbar>
        </AppBar>
        <Box
          component="main"
          id="main"
          tabIndex={-1}
          sx={{ mx: "auto", width: "100%", maxWidth: 1280, px: { xs: 2, sm: 3, lg: 4 }, py: { xs: 3, lg: 4 }, outline: "none" }}
        >
          {children}
        </Box>
      </Box>
    </Box>
  );
}
