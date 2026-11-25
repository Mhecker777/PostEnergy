import * as React from "react";

import { cn } from "@/lib/utils";

interface TooltipContextValue {
  open: boolean;
  setOpen: React.Dispatch<React.SetStateAction<boolean>>;
  tooltipId: string;
}

const TooltipContext = React.createContext<TooltipContextValue | null>(null);

export function TooltipProvider({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}

export function Tooltip({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  const [open, setOpen] = React.useState(false);
  const tooltipId = React.useId();

  React.useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open]);

  return (
    <TooltipContext.Provider value={{ open, setOpen, tooltipId }}>
      <span
        className={cn("relative inline-flex items-center", className)}
        onMouseEnter={() => setOpen(true)}
        onMouseLeave={() => setOpen(false)}
      >
        {children}
      </span>
    </TooltipContext.Provider>
  );
}

export function TooltipTrigger({
  children,
  asChild,
}: {
  children: React.ReactElement;
  asChild?: boolean;
}) {
  const ctx = React.useContext(TooltipContext);
  if (!ctx) {
    return children;
  }

  const triggerProps = {
    "aria-describedby": ctx.open ? ctx.tooltipId : undefined,
    onFocus: (e: React.FocusEvent) => {
      ctx.setOpen(true);
      (children.props as { onFocus?: (ev: React.FocusEvent) => void }).onFocus?.(e);
    },
    onBlur: (e: React.FocusEvent) => {
      ctx.setOpen(false);
      (children.props as { onBlur?: (ev: React.FocusEvent) => void }).onBlur?.(e);
    },
  };

  if (asChild) {
    return React.cloneElement(children, triggerProps);
  }

  return (
    <span className="inline-flex items-center" {...triggerProps}>
      {children}
    </span>
  );
}

export function TooltipContent({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  const ctx = React.useContext(TooltipContext);
  if (!ctx || !ctx.open) {
    return null;
  }

  return (
    <span
      id={ctx.tooltipId}
      role="tooltip"
      className={cn(
        "pointer-events-none absolute bottom-full left-1/2 z-50 mb-2 w-64 -translate-x-1/2 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-left text-xs font-normal leading-relaxed text-white shadow-lg",
        className,
      )}
    >
      {children}
    </span>
  );
}
