import { useLayoutEffect, useState, type ReactNode } from "react";
import { useMediaQuery } from "@/hooks/use-media-query";
import { ThemeContext, type Theme } from "@/hooks/use-theme";
import { readPreference, writePreference } from "@/lib/preferences";

const themeKey = "slidepilot.theme";

function initialTheme(): Theme {
  const theme = readPreference(themeKey);
  return theme === "light" || theme === "dark" ? theme : "system";
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState(initialTheme);
  const prefersDark = useMediaQuery("(prefers-color-scheme: dark)");
  const resolvedTheme =
    theme === "system" ? (prefersDark ? "dark" : "light") : theme;

  useLayoutEffect(() => {
    document.documentElement.classList.toggle("dark", resolvedTheme === "dark");
  }, [resolvedTheme]);

  function changeTheme(next: Theme) {
    setTheme(next);
    writePreference(themeKey, next);
  }

  return (
    <ThemeContext value={{ theme, resolvedTheme, setTheme: changeTheme }}>
      {children}
    </ThemeContext>
  );
}
