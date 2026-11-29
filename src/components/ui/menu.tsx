"use client";

import type { ReactNode } from "react";
import { DropdownMenu as M } from "radix-ui";
import { cn } from "@/lib/cn";

export function Menu({ trigger, children, align = "end" }: { trigger: ReactNode; children: ReactNode; align?: "start" | "end" }) {
  return (
    <M.Root>
      <M.Trigger asChild>{trigger}</M.Trigger>
      <M.Portal>
        <M.Content
          align={align}
          sideOffset={6}
          className="z-50 min-w-48 rounded-md border border-rule bg-surface p-1 shadow-pop"
        >
          {children}
        </M.Content>
      </M.Portal>
    </M.Root>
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
  return (
    <M.Item
      disabled={disabled}
      onSelect={onSelect}
      className={cn(
        "flex cursor-pointer items-center gap-2 rounded px-2.5 py-1.5 text-sm outline-none",
        // Same as the Combobox's active option: a tint plus a scrub bar, visible at a glance.
        "data-[highlighted]:bg-scrub-soft data-[highlighted]:shadow-[inset_3px_0_0_var(--color-scrub)]",
        "data-[disabled]:cursor-not-allowed data-[disabled]:opacity-50",
        danger ? "text-alert" : "text-ink",
      )}
    >
      {icon}
      {children}
    </M.Item>
  );
}

export function MenuLabel({ children }: { children: ReactNode }) {
  return <M.Label className="px-2.5 pb-1 pt-1.5 text-xs text-ink-3">{children}</M.Label>;
}

export const MenuSeparator = () => <M.Separator className="my-1 h-px bg-rule" />;
