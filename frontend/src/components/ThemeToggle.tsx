import { Moon, Sun } from 'lucide-react';

import { useTheme } from '../lib/theme';
import { Tooltip } from './ui/Tooltip';

export function ThemeToggle() {
  const { theme, toggle } = useTheme();
  const next = theme === 'dark' ? 'light' : 'dark';

  return (
    <Tooltip content={`Switch to ${next} mode`}>
      <button
        type="button"
        onClick={toggle}
        aria-label={`Switch to ${next} mode`}
        className="flex size-8 shrink-0 items-center justify-center rounded-control border border-border bg-raised text-muted transition-colors hover:border-border-strong hover:bg-overlay hover:text-text"
      >
        {theme === 'dark' ? (
          <Sun className="size-4" aria-hidden />
        ) : (
          <Moon className="size-4" aria-hidden />
        )}
      </button>
    </Tooltip>
  );
}
