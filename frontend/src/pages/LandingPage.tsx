import React from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  ArrowRight,
  GitBranch,
  Layers,
  Database,
  Search,
  Sparkles,
  FileCode2,
  ShieldCheck,
  GitCompare,
  Activity,
} from 'lucide-react';
import { BrandMark } from '../components/AppLayout';
import { MonoBlockTrail } from '../components/MonoBlockTrail';
import { SiteFooter } from '../components/SiteFooter';
import { WorkspacePreview } from '../components/WorkspacePreview';

const PIPELINE_STEPS = [
  { num: '01', label: 'GitHub Ingestion', desc: 'Single-archive fetch + OAuth private repos', icon: GitBranch },
  { num: '02', label: 'Tree-sitter AST', desc: '9 languages parsed into symbols', icon: FileCode2 },
  { num: '03', label: 'Semantic Chunks', desc: 'Functions, classes & exact lines', icon: Layers },
  { num: '04', label: 'Qdrant Vectors', desc: 'Owner-isolated dense storage', icon: Database },
  { num: '05', label: 'Hybrid + Rerank', desc: 'Dense + BM25 RRF + CrossEncoder', icon: Search },
  { num: '06', label: 'Grounded Citations', desc: 'Groq LLM with clickable file:line', icon: Sparkles },
];

const FEATURES = [
  {
    index: 'A',
    icon: FileCode2,
    title: 'Code-Aware RAG',
    desc: 'Parses Python, TypeScript, JavaScript, Java, Go, C, C++, HTML, and CSS into real AST functions, classes, methods, and imports.',
  },
  {
    index: 'B',
    icon: Search,
    title: 'Hybrid Retrieval & Reranking',
    desc: 'Combines Qdrant cosine vector search with identifier-aware BM25 keyword retrieval using Reciprocal Rank Fusion and optional CrossEncoder reranking.',
  },
  {
    index: 'C',
    icon: Sparkles,
    title: 'Source-Level Citations',
    desc: 'Every technical answer links to exact file paths and line ranges with inline expandable previews and instant Code Explorer jump.',
  },
  {
    index: 'D',
    icon: Activity,
    title: 'Incremental Indexing',
    desc: 'Diffs Git blob SHAs so only added or modified files are re-embedded, streaming live pipeline stages via Server-Sent Events.',
  },
  {
    index: 'E',
    icon: GitCompare,
    title: 'Architecture & Comparison',
    desc: 'Resolves internal import dependency graphs, generates cached AI summaries, and compares two indexed repositories side by side.',
  },
  {
    index: 'F',
    icon: ShieldCheck,
    title: 'Security & Isolation',
    desc: 'JWT auth, bcrypt hashing, Fernet-encrypted OAuth tokens, SSRF validation, prompt-injection delimiters, and per-owner vector filtering.',
  },
];

export const LandingPage: React.FC = () => {
  return (
    <div className="min-h-screen bg-[#F8F8F6] text-[#171717]">
      {/* Navbar */}
      <header className="sticky top-0 z-20 border-b border-[#E4E4DF] bg-[#F8F8F6]/90 backdrop-blur-sm">
        <div className="mx-auto flex h-14 sm:h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
          <Link to="/" className="flex items-center gap-2.5">
            <BrandMark />
            <span className="text-sm font-semibold tracking-tight text-[#171717]">
              RepoPilot <span className="font-mono text-[11px] font-normal text-[#787872]">AI</span>
            </span>
          </Link>
          <div className="flex items-center gap-1.5 sm:gap-2">
            <Link to="/login" className="btn-ghost text-xs px-2.5 sm:px-3">
              Sign in
            </Link>
            <Link to="/register" className="btn-primary text-xs py-1.5 sm:py-2 px-3 sm:px-4">
              Get Started
              <ArrowRight className="h-3.5 w-3.5 stroke-[1.5]" />
            </Link>
          </div>
        </div>
      </header>

      {/* Hero */}
      <section className="relative overflow-hidden bg-hairline-grid border-b border-[#E4E4DF]">
        <MonoBlockTrail cellSize={48} className="z-0" />

        <div className="mx-auto max-w-6xl px-4 sm:px-6 pt-14 pb-12 sm:pt-24 sm:pb-20 lg:pt-32 lg:pb-24">
          <div className="max-w-4xl">
            <div className="relative z-10 mb-6 sm:mb-8 inline-flex items-center gap-2 rounded-full border border-[#E4E4DF] bg-white px-3 py-1 font-mono text-[10px] sm:text-[11px] text-[#52524E]">
              <span className="lime-dot" />
              Tree-sitter · Qdrant · Hybrid BM25 · Groq
            </div>

            <h1 className="relative z-10 pointer-events-none mix-blend-difference text-4xl font-medium tracking-[-0.04em] text-white sm:text-6xl lg:text-7xl leading-[1.04]">
              Navigate Code.
              <br />
              <span className="text-white/55">Understand Everything.</span>
            </h1>

            <p className="relative z-10 pointer-events-none mix-blend-difference mt-6 sm:mt-8 max-w-xl text-sm sm:text-base leading-relaxed text-white/75">
              A minimal, code-aware intelligence platform for real GitHub repositories.
              Parse AST structure, index semantic chunks in Qdrant, run hybrid retrieval,
              and get answers grounded strictly in clickable file and line references.
            </p>

            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.35, ease: 'easeOut' }}
              className="relative z-20 mt-8 sm:mt-10 flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-3"
            >
              <Link to="/register" className="btn-primary px-6 py-3 text-sm">
                Open Workspace
                <ArrowRight className="h-4 w-4 stroke-[1.5]" />
              </Link>
              <Link to="/login" className="btn-secondary px-6 py-3 text-sm">
                Sign in
              </Link>
            </motion.div>
          </div>
        </div>
      </section>

      {/* Interactive Product Preview */}
      <section className="mx-auto max-w-6xl px-4 sm:px-6 pt-14 sm:pt-20 pb-4">
        <div className="mb-8 max-w-xl">
          <p className="section-kicker mb-2">Product in Action</p>
          <h2 className="text-2xl sm:text-3xl font-medium tracking-[-0.03em] text-[#171717]">
            From question to exact cited lines.
          </h2>
          <p className="mt-2 text-sm text-[#666662]">
            Explore real excerpts from RepoPilot AI&apos;s own codebase. Switch prompts or click any reference to jump right to the highlighted lines.
          </p>
        </div>
        <WorkspacePreview />
      </section>

      {/* Numbered Architecture Pipeline */}
      <section className="mx-auto max-w-6xl px-4 sm:px-6 py-12 sm:py-20">
        <div className="flex flex-wrap items-end justify-between gap-4 mb-8">
          <div>
            <p className="section-kicker mb-2">Pipeline Architecture</p>
            <h2 className="text-2xl font-medium tracking-[-0.03em] text-[#171717]">
              Six deterministic stages from GitHub URL to citation.
            </h2>
          </div>
          <span className="font-mono text-xs text-[#787872]">v1.0 / Zero mock data</span>
        </div>

        <div className="grid grid-cols-1 border-t border-l border-[#E4E4DF] sm:grid-cols-2 lg:grid-cols-6 bg-white">
          {PIPELINE_STEPS.map((step) => {
            const Icon = step.icon;
            return (
              <div
                key={step.num}
                className="group border-r border-b border-[#E4E4DF] p-5 transition-colors hover:bg-[#F8F8F6] flex flex-col justify-between min-h-[156px]"
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[11px] text-[#787872]">{step.num}</span>
                  <Icon className="h-4 w-4 stroke-[1.5] text-[#52524E] transition-colors group-hover:text-[#171717]" />
                </div>
                <div className="mt-8">
                  <h3 className="text-[13px] font-semibold tracking-tight text-[#171717]">
                    {step.label}
                  </h3>
                  <p className="mt-1 text-[11px] leading-relaxed text-[#787872]">{step.desc}</p>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Capabilities */}
      <section className="border-t border-[#E4E4DF] bg-white">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 py-12 sm:py-20">
          <div className="mb-12 max-w-xl">
            <p className="section-kicker mb-2">Capabilities</p>
            <h2 className="text-3xl font-medium tracking-[-0.03em] text-[#171717]">
              Built like a precision developer tool.
            </h2>
          </div>

          <div className="grid grid-cols-1 gap-x-10 gap-y-12 md:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map((feat) => {
              const Icon = feat.icon;
              return (
                <div key={feat.title} className="group border-t border-[#E4E4DF] pt-6">
                  <div className="flex items-center justify-between mb-4">
                    <Icon className="h-4 w-4 stroke-[1.5] text-[#171717]" />
                    <span className="font-mono text-[10px] text-[#A3A39C]">[{feat.index}]</span>
                  </div>
                  <h3 className="text-sm font-semibold tracking-tight text-[#171717]">{feat.title}</h3>
                  <p className="mt-2 text-[13px] leading-relaxed text-[#666662]">{feat.desc}</p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Editorial CTA */}
      <section className="border-t border-[#E4E4DF] bg-[#F8F8F6]">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 py-12 sm:py-16 flex flex-wrap items-center justify-between gap-6">
          <div>
            <h2 className="text-2xl font-medium tracking-[-0.03em] text-[#171717]">
              Ready to index your first repository?
            </h2>
            <p className="mt-1 text-sm text-[#666662]">
              Connect public URLs or private repositories via GitHub OAuth.
            </p>
          </div>
          <Link to="/register" className="btn-accent px-5 py-2.5 text-sm">
            Launch RepoPilot AI
            <ArrowRight className="h-4 w-4 stroke-[1.5]" />
          </Link>
        </div>
      </section>

      <SiteFooter />
    </div>
  );
};
