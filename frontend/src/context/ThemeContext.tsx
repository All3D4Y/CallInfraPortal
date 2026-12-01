import React, { createContext, useContext, useEffect, useState } from 'react';

export interface ThemeOption {
  id: string;
  label: string;
  isDark: boolean;
}

export const PORTAL_THEMES: ThemeOption[] = [
  { id: 'antigravity-light', label: 'Soft Violet Light (기본)', isDark: false },
  { id: 'antigravity-dark', label: 'Soft Violet Dark', isDark: true },
  { id: 'vscode-light', label: 'VS Code Light', isDark: false },
  { id: 'vscode-dark', label: 'VS Code Dark+', isDark: true },
  { id: 'github-dark', label: 'GitHub Dark', isDark: true },
  { id: 'one-dark-pro', label: 'One Dark Pro', isDark: true },
  { id: 'nord', label: 'Nord', isDark: true },
  { id: 'tokyo-night', label: 'Tokyo Night', isDark: true },
  { id: 'catppuccin-mocha', label: 'Catppuccin Mocha', isDark: true },
  { id: 'dracula', label: 'Dracula', isDark: true },
  { id: 'solarized-dark', label: 'Solarized Dark', isDark: true },
];

interface ThemeContextValue {
  themeId: string;
  isDark: boolean;
  setThemeId: (id: string) => void;
  toggleLightDark: () => void;
}

const THEME_STORAGE_KEY = 'call_infra_portal_theme';

const ThemeContext = createContext<ThemeContextValue>({
  themeId: 'antigravity-light',
  isDark: false,
  setThemeId: () => {},
  toggleLightDark: () => {},
});

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [themeId, setThemeIdState] = useState<string>(() => {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    return PORTAL_THEMES.some((t) => t.id === saved) ? (saved as string) : 'antigravity-light';
  });

  const current = PORTAL_THEMES.find((t) => t.id === themeId) || PORTAL_THEMES[0];

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', themeId);
    localStorage.setItem(THEME_STORAGE_KEY, themeId);
  }, [themeId]);

  const setThemeId = (id: string) => {
    if (PORTAL_THEMES.some((t) => t.id === id)) setThemeIdState(id);
  };

  const toggleLightDark = () => {
    setThemeIdState((prev) => {
      const opt = PORTAL_THEMES.find((t) => t.id === prev);
      if (opt?.isDark) return 'antigravity-light';
      return 'antigravity-dark';
    });
  };

  return (
    <ThemeContext.Provider value={{ themeId, isDark: current.isDark, setThemeId, toggleLightDark }}>
      {children}
    </ThemeContext.Provider>
  );
};

export const useTheme = () => useContext(ThemeContext);
