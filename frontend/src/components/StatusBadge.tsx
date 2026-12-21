import React from 'react';
import { Loader2, AlertCircle, Clock } from 'lucide-react';
import type { IndexingStatus } from '../types';

const STATUS_CONFIG: Record<string, { label: string; className: string; kind: 'ok' | 'active' | 'err' | 'wait' }> = {
  completed: {
    label: 'Indexed',
    className: 'bg-[#F2FAD8] text-[#2F3F07] border-[#C8F169]',
    kind: 'ok',
  },
  failed: {
    label: 'Failed',
    className: 'bg-[#FEF2F2] text-[#991B1B] border-[#FECACA]',
    kind: 'err',
  },
  pending: {
    label: 'Pending',
    className: 'bg-[#F8F8F6] text-[#52524E] border-[#E4E4DF]',
    kind: 'wait',
  },
  queued: {
    label: 'Queued',
    className: 'bg-[#F8F8F6] text-[#171717] border-[#CFCFC8]',
    kind: 'active',
  },
  fetching: {
    label: 'Fetching',
    className: 'bg-[#F2FAD8]/70 text-[#171717] border-[#C8F169]',
    kind: 'active',
  },
  parsing: {
    label: 'Parsing AST',
    className: 'bg-[#F2FAD8]/70 text-[#171717] border-[#C8F169]',
    kind: 'active',
  },
  embedding: {
    label: 'Embedding',
    className: 'bg-[#F2FAD8]/70 text-[#171717] border-[#C8F169]',
    kind: 'active',
  },
  storing: {
    label: 'Storing Qdrant',
    className: 'bg-[#F2FAD8]/70 text-[#171717] border-[#C8F169]',
    kind: 'active',
  },
};

export const StatusBadge: React.FC<{ status: IndexingStatus | string }> = ({ status }) => {
  const cfg = STATUS_CONFIG[status] || STATUS_CONFIG.pending;
  return (
    <span className={`badge font-mono ${cfg.className}`}>
      {cfg.kind === 'ok' && <span className="h-1.5 w-1.5 rounded-full bg-[#6E9416]" />}
      {cfg.kind === 'active' && <Loader2 className="h-3 w-3 animate-spin text-[#53720D]" />}
      {cfg.kind === 'err' && <AlertCircle className="h-3 w-3 text-[#B91C1C]" />}
      {cfg.kind === 'wait' && <Clock className="h-3 w-3 text-[#787872]" />}
      {cfg.label}
    </span>
  );
};

// Restrained monochrome + olive-stone palette for Minimal Mono charts and dots
export function languageColor(lang: string): string {
  const map: Record<string, string> = {
    python: '#171717',
    typescript: '#40403C',
    javascript: '#6A6A64',
    java: '#8A8A83',
    go: '#3E4D12',
    c: '#595954',
    cpp: '#2E2E2B',
    html: '#A3A39C',
    css: '#7A8C43',
    json: '#99B83C',
    markdown: '#C4C4BD',
  };
  return map[lang.toLowerCase()] || '#8A8A83';
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatRelativeTime(iso?: string | null): string {
  if (!iso) return 'Never';
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}
