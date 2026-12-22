import React, { useMemo, useState } from 'react';
import type { DependencyGraph, DependencyGraphNode } from '../types';
import { languageColor } from './StatusBadge';

interface Props {
  graph: DependencyGraph;
  onSelectFile: (filePath: string) => void;
}

export const DependencyGraphView: React.FC<Props> = ({ graph, onSelectFile }) => {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showIsolated, setShowIsolated] = useState(false);

  const visibleNodes = useMemo(() => {
    const filtered = showIsolated
      ? graph.nodes
      : graph.nodes.filter((n) => n.in_degree > 0 || n.out_degree > 0);
    return filtered.slice(0, 60);
  }, [graph.nodes, showIsolated]);

  const visibleSet = useMemo(() => new Set(visibleNodes.map((n) => n.id)), [visibleNodes]);

  const visibleEdges = useMemo(
    () => graph.edges.filter((e) => visibleSet.has(e.source) && visibleSet.has(e.target)),
    [graph.edges, visibleSet]
  );

  const positioned = useMemo(() => {
    const w = 900;
    const h = 520;
    const cx = w / 2;
    const cy = h / 2;
    const sorted = [...visibleNodes].sort(
      (a, b) => b.in_degree + b.out_degree - (a.in_degree + a.out_degree)
    );
    const coords = new Map<string, { x: number; y: number; node: DependencyGraphNode }>();
    sorted.forEach((node, idx) => {
      if (sorted.length === 1) {
        coords.set(node.id, { x: cx, y: cy, node });
        return;
      }
      const ring = idx < 6 ? 0 : idx < 22 ? 1 : 2;
      const ringItems =
        ring === 0
          ? Math.min(6, sorted.length)
          : ring === 1
          ? Math.min(16, Math.max(0, sorted.length - 6))
          : Math.max(1, sorted.length - 22);
      const posInRing = ring === 0 ? idx : ring === 1 ? idx - 6 : idx - 22;
      const rx = ring === 0 ? 130 : ring === 1 ? 265 : 395;
      const ry = ring === 0 ? 85 : ring === 1 ? 168 : 228;
      const angle = (posInRing / Math.max(1, ringItems)) * Math.PI * 2 - Math.PI / 2;
      coords.set(node.id, {
        x: cx + Math.cos(angle) * rx,
        y: cy + Math.sin(angle) * ry,
        node,
      });
    });
    return coords;
  }, [visibleNodes]);

  if (visibleNodes.length === 0) {
    return (
      <div className="mono-panel p-10 text-center">
        <p className="text-sm text-[#52524E]">
          No internal import edges were resolved yet for this repository.
        </p>
        {graph.nodes.length > 0 && (
          <button onClick={() => setShowIsolated(true)} className="btn-secondary mt-4 text-xs">
            Show {graph.nodes.length} standalone files
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-[#52524E]">
          <span className="rounded-md border border-[#E4E4DF] bg-white px-2.5 py-1">
            nodes <strong className="text-[#171717]">{graph.stats.total_nodes ?? graph.nodes.length}</strong>
          </span>
          <span className="rounded-md border border-[#E4E4DF] bg-white px-2.5 py-1">
            edges <strong className="text-[#171717]">{graph.stats.total_edges ?? graph.edges.length}</strong>
          </span>
          {selectedId && (
            <button
              onClick={() => onSelectFile(selectedId)}
              className="rounded-md border border-[#B2DE4E] bg-[#C8F169] px-2.5 py-1 text-[#171717] hover:bg-[#BBE65A] transition-colors"
            >
              Open {selectedId} →
            </button>
          )}
        </div>
        <label className="flex items-center gap-2 text-xs text-[#52524E] cursor-pointer">
          <input
            type="checkbox"
            checked={showIsolated}
            onChange={(e) => setShowIsolated(e.target.checked)}
            className="rounded border-[#CFCFC8] accent-[#171717]"
          />
          Include standalone files
        </label>
      </div>

      <div className="mono-panel overflow-hidden p-2">
        <svg viewBox="0 0 900 520" className="w-full h-[300px] sm:h-[460px] bg-[#F8F8F6] rounded-md">
          <defs>
            <marker
              id="arrow-mono"
              viewBox="0 0 10 10"
              refX="18"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#787872" />
            </marker>
            <marker
              id="arrow-active"
              viewBox="0 0 10 10"
              refX="18"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#171717" />
            </marker>
          </defs>

          {visibleEdges.map((edge, idx) => {
            const s = positioned.get(edge.source);
            const t = positioned.get(edge.target);
            if (!s || !t) return null;
            const active =
              selectedId === null || selectedId === edge.source || selectedId === edge.target;
            return (
              <line
                key={`${edge.source}-${edge.target}-${idx}`}
                x1={s.x}
                y1={s.y}
                x2={t.x}
                y2={t.y}
                stroke={selectedId && active ? '#171717' : '#CBCBC3'}
                strokeWidth={selectedId && active ? 1.5 : 1}
                opacity={active ? 0.9 : 0.2}
                markerEnd={selectedId && active ? 'url(#arrow-active)' : 'url(#arrow-mono)'}
              />
            );
          })}

          {Array.from(positioned.values()).map(({ x, y, node }) => {
            const degree = node.in_degree + node.out_degree;
            const radius = Math.min(16, 6 + degree * 1.2);
            const isSelected = selectedId === node.id;
            const strokeColor = isSelected ? '#171717' : languageColor(node.language);
            return (
              <g
                key={node.id}
                transform={`translate(${x}, ${y})`}
                className="cursor-pointer"
                onClick={() => setSelectedId(isSelected ? null : node.id)}
                onDoubleClick={() => onSelectFile(node.id)}
              >
                {isSelected && (
                  <circle r={radius + 6} fill="#C8F169" opacity={0.55} />
                )}
                <circle
                  r={radius}
                  fill={isSelected ? '#C8F169' : '#FFFFFF'}
                  stroke={strokeColor}
                  strokeWidth={isSelected ? 2 : 1.5}
                />
                <text
                  y={radius + 14}
                  textAnchor="middle"
                  fill={isSelected ? '#171717' : '#52524E'}
                  fontSize="10"
                  fontWeight={isSelected ? 600 : 400}
                  fontFamily="JetBrains Mono, monospace"
                >
                  {node.label.length > 20 ? node.label.slice(0, 18) + '…' : node.label}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      {graph.stats.top_imported_files && graph.stats.top_imported_files.length > 0 && (
        <div className="mono-panel p-4">
          <h4 className="section-kicker mb-3">Most Imported Core Modules</h4>
          <div className="flex flex-wrap gap-2">
            {graph.stats.top_imported_files.map((item) => (
              <button
                key={item.path}
                onClick={() => onSelectFile(item.path)}
                className="rounded-md border border-[#E4E4DF] bg-[#F8F8F6] px-3 py-1.5 text-xs font-mono text-[#171717] hover:border-[#171717]/40 hover:bg-white transition-colors"
              >
                {item.path} <span className="text-[#787872] ml-1">({item.in_degree})</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
