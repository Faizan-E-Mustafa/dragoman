import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { ArrowUpRight } from 'lucide-react';

import { BrandMark } from '../components/BrandMark';
import { ToastProvider } from '../components/ui/Toast';
import { DemoCall } from '../views/DemoCall';
import '../index.css';

const REPO = 'https://github.com/Faizan-E-Mustafa/dragoman';
const VIDEO = `${REPO}/raw/main/video/dragoman-linkedin-v2.mp4`;

/** Standalone public page: only the static recorded call, no app or backend. */
function DemoPage() {
  return (
    <div className="min-h-screen bg-bg">
      <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
        <header className="mb-4 flex items-center justify-between gap-4">
          <div className="flex min-w-0 items-center gap-2.5">
            <BrandMark className="size-8 shrink-0" />
            <div className="min-w-0">
              <div className="text-sm font-semibold leading-tight">Dragoman</div>
              <div className="text-[10px] font-medium uppercase leading-tight tracking-[0.16em] text-faint">
                Recorded demo
              </div>
            </div>
          </div>
          <a
            href={REPO}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 rounded-control border border-border bg-raised px-3 py-1.5 text-xs text-muted transition-colors hover:border-border-strong hover:text-text"
          >
            GitHub
            <ArrowUpRight className="size-3.5" aria-hidden />
          </a>
        </header>

        <ToastProvider>
          <DemoCall
            standalone
            startLabel="View on GitHub"
            onClose={() => {}}
            onStartCall={() =>
              window.open(REPO, '_blank', 'noopener,noreferrer')
            }
          />
        </ToastProvider>

        <footer className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-4 text-[11px] text-faint">
          <span>Recorded from the real agent. No microphone, no setup.</span>
          <a
            href={VIDEO}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 transition-colors hover:text-text"
          >
            Watch the video cut
            <ArrowUpRight className="size-3" aria-hidden />
          </a>
        </footer>
      </div>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <DemoPage />
  </StrictMode>,
);
