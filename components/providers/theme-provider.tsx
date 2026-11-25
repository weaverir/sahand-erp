
"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";

export type Theme = "dark" | "light";

interface ThemeContextType {
  theme: Theme;
  toggleTheme: () => void;
  setTheme: (theme: Theme) => void;
  mounted: boolean;
}

const ThemeContext = createContext<ThemeContextType | null>(null);

type ThemeSnapshot = Readonly<{ theme: Theme; mounted: boolean }>;

const serverSnapshot: ThemeSnapshot = { theme: "dark", mounted: false };

// A provider-local store keeps browser theme synchronization separate from
// the ERP shell's existing Zustand store and is safe during server rendering.
function createThemeStore() {
  let snapshot = serverSnapshot;
  const listeners = new Set<() => void>();

  function publish(theme: Theme, mounted: boolean) {
    if (snapshot.theme === theme && snapshot.mounted === mounted) return;
    snapshot = { theme, mounted };
    listeners.forEach((listener) => listener());
  }

  function applyTheme(theme: Theme) {
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.colorScheme = theme;
  }

  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    getSnapshot: () => snapshot,
    getServerSnapshot: () => serverSnapshot,
    initialize() {
      const saved = localStorage.getItem("sahand-theme");
      const initialTheme: Theme =
        saved === "light" || saved === "dark" ? saved : "dark";
      applyTheme(initialTheme);
      publish(initialTheme, true);
    },
    setTheme(nextTheme: Theme) {
      publish(nextTheme, snapshot.mounted);
      applyTheme(nextTheme);
      localStorage.setItem("sahand-theme", nextTheme);
    },
  };
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [store] = useState(createThemeStore);
  const { theme, mounted } = useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    store.getServerSnapshot
  );

  useEffect(() => {
    store.initialize();
  }, [store]);

  const setTheme = useCallback((nextTheme: Theme) => {
    store.setTheme(nextTheme);
  }, [store]);

  const toggleTheme = useCallback(() => {
    setTheme(theme === "dark" ? "light" : "dark");
  }, [theme, setTheme]);

  return (
    <ThemeContext.Provider
      value={{ theme, toggleTheme, setTheme, mounted }}
    >
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const context = useContext(ThemeContext);

  if (!context) {
    throw new Error("useTheme must be used inside ThemeProvider");
  }

  return context;
}
