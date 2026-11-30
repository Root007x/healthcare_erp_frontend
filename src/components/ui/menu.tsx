"use client";

import {
  cloneElement,
  createContext,
  isValidElement,
  useContext,
  useId,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type ReactElement,
  type ReactNode,
} from "react";
import Divider from "@mui/material/Divider";
import ListSubheader from "@mui/material/ListSubheader";
import MuiMenu from "@mui/material/Menu";
import MuiMenuItem from "@mui/material/MenuItem";

const CloseMenu = createContext<() => void>(() => undefined);

type TriggerProps = {
  onClick?: (e: MouseEvent<HTMLElement>) => void;
  onKeyDown?: (e: KeyboardEvent<HTMLElement>) => void;
  "aria-haspopup"?: "menu";
  "aria-expanded"?: boolean;
  "aria-controls"?: string;
};

/** A menu opened by `trigger` (a Button or IconButton element): click, Enter, Space or ArrowDown. */
export function Menu({ trigger, children, align = "end" }: { trigger: ReactNode; children: ReactNode; align?: "start" | "end" }) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const id = useId();
  const open = Boolean(anchor);
  const close = () => setAnchor(null);
  const side = align === "end" ? "right" : "left";

  const el = isValidElement(trigger) ? (trigger as ReactElement<TriggerProps>) : null;
  const button = el
    ? cloneElement(el, {
        "aria-haspopup": "menu",
        "aria-expanded": open,
        "aria-controls": open ? id : undefined,
        onClick: (e: MouseEvent<HTMLElement>) => {
          el.props.onClick?.(e);
          setAnchor(e.currentTarget);
        },
        onKeyDown: (e: KeyboardEvent<HTMLElement>) => {
          el.props.onKeyDown?.(e);
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setAnchor(e.currentTarget);
          }
        },
      })
    : trigger;

  return (
    <>
      {button}
      <MuiMenu
        id={id}
        anchorEl={anchor}
        open={open}
        onClose={close}
        anchorOrigin={{ vertical: "bottom", horizontal: side }}
        transformOrigin={{ vertical: "top", horizontal: side }}
        slotProps={{ paper: { sx: { mt: 0.75 } } }}
      >
        <CloseMenu.Provider value={close}>{children}</CloseMenu.Provider>
      </MuiMenu>
    </>
  );
}

export function MenuItem({
  children,
  onSelect,
  danger,
  disabled,
  icon,
}: {
  children: ReactNode;
  onSelect: () => void;
  danger?: boolean;
  disabled?: boolean;
  icon?: ReactNode;
}) {
  const close = useContext(CloseMenu);
  return (
    <MuiMenuItem
      disabled={disabled}
      onClick={() => {
        close();
        onSelect();
      }}
      sx={{
        gap: 1,
        mx: 0.5,
        px: 1.25,
        borderRadius: "8px",
        color: danger ? "error.main" : "text.primary",
        // Same as the Combobox's active option: a tint plus a primary bar, visible at a glance.
        "&:hover, &.Mui-focusVisible": {
          bgcolor: "primary.container",
          boxShadow: (t) => `inset 3px 0 0 ${t.palette.primary.main}`,
          outline: "none",
        },
        "& svg": { flexShrink: 0 },
        // "Not now" stays readable (DESIGN.md): muted text, no 38% fade.
        "&.Mui-disabled": { opacity: 1, color: "text.muted" },
      }}
    >
      {icon}
      {children}
    </MuiMenuItem>
  );
}

export function MenuLabel({ children }: { children: ReactNode }) {
  return (
    <ListSubheader disableSticky sx={{ lineHeight: "20px", px: 1.75, pt: 0.75, pb: 0.5, typography: "caption", color: "text.muted", bgcolor: "transparent" }}>
      {children}
    </ListSubheader>
  );
}

export const MenuSeparator = () => <Divider sx={{ my: 0.5 }} />;
