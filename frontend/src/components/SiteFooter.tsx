import React from 'react';
import { RepoPilotLogo } from './RepoPilotLogo';

interface SiteFooterProps {
  compact?: boolean;
}

export const SiteFooter: React.FC<SiteFooterProps> = ({ compact = false }) => {
  const year = new Date().getFullYear();

  if (compact) {
    return (
      <footer className="border-t border-[#E4E4DF] bg-[#F8F8F6]/70 px-4 sm:px-6 py-4 text-[11px] text-[#787872]">
        <div className="mx-auto max-w-[1440px] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5">
          <p className="font-mono text-[#52524E]">
            © {year} RepoPilot AI · Devanshu Thakur. All rights reserved.
          </p>
          <p className="text-[#787872]">
            Not affiliated with GitHub, MongoDB, Qdrant, or Groq.
          </p>
        </div>
      </footer>
    );
  }

  return (
    <footer className="border-t border-[#E4E4DF] bg-white">
      <div className="mx-auto max-w-6xl px-6 py-10 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <RepoPilotLogo size="sm" showWordmark />
          </div>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-[#666662]">
            <span>FastAPI · React · TypeScript · Tree-sitter · Qdrant · MongoDB · Groq</span>
            <a
              href="https://github.com/Devanshuthakur124/Repopilot-Ai"
              target="_blank"
              rel="noreferrer"
              className="font-mono text-[#171717] underline decoration-[#C8F169] decoration-2 underline-offset-4 hover:opacity-80 transition-opacity"
            >
              Source
            </a>
          </div>
        </div>

        <div className="border-t border-[#E4E4DF] pt-5 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between text-[11px] leading-relaxed text-[#787872]">
          <p className="font-mono text-[#52524E]">
            © {year} RepoPilot AI · Built by Devanshu Thakur. All rights reserved.
          </p>
          <p className="max-w-xl sm:text-right">
            GitHub, MongoDB, Qdrant, Groq, and Tree-sitter are trademarks of their respective owners.
            RepoPilot AI is an independent project and is not affiliated with or endorsed by them.
          </p>
        </div>
      </div>
    </footer>
  );
};
