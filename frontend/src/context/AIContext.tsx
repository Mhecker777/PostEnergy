import * as React from "react";

import type { ScreenContext } from "@/types/auth";

interface AIContextValue {
  screenContext: ScreenContext;
  setScreenContext: React.Dispatch<React.SetStateAction<ScreenContext>>;
  period: string;
  setPeriod: (period: string) => void;
  isOpen: boolean;
  setIsOpen: (open: boolean) => void;
  pendingPrompt: string | null;
  openWithPrompt: (prompt: string) => void;
  clearPendingPrompt: () => void;
}

const AIContext = React.createContext<AIContextValue | null>(null);

export function AIProvider({ children }: { children: React.ReactNode }) {
  const [period, setPeriodState] = React.useState<string>("2026-11");
  const [screenContext, setScreenContext] = React.useState<ScreenContext>({
    page: "dashboard",
    period: "2026-11",
    filters: {},
  });
  const [isOpen, setIsOpen] = React.useState<boolean>(false);
  const [pendingPrompt, setPendingPrompt] = React.useState<string | null>(null);

  const setPeriod = React.useCallback((nextPeriod: string) => {
    setPeriodState(nextPeriod);
    setScreenContext((prev) => ({
      ...prev,
      period: nextPeriod,
    }));
  }, []);

  const openWithPrompt = React.useCallback((prompt: string) => {
    setPendingPrompt(prompt);
    setIsOpen(true);
  }, []);

  const clearPendingPrompt = React.useCallback(() => {
    setPendingPrompt(null);
  }, []);

  const value = React.useMemo<AIContextValue>(
    () => ({
      screenContext,
      setScreenContext,
      period,
      setPeriod,
      isOpen,
      setIsOpen,
      pendingPrompt,
      openWithPrompt,
      clearPendingPrompt,
    }),
    [
      screenContext,
      period,
      setPeriod,
      isOpen,
      pendingPrompt,
      openWithPrompt,
      clearPendingPrompt,
    ],
  );

  return <AIContext.Provider value={value}>{children}</AIContext.Provider>;
}

export function useAI(): AIContextValue {
  const ctx = React.useContext(AIContext);
  if (!ctx) {
    throw new Error("useAI должен использоваться внутри AIProvider");
  }
  return ctx;
}
