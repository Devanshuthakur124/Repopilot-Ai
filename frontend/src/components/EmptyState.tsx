import React from 'react';
import { LucideIcon } from 'lucide-react';

interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  description: string;
  action?: React.ReactNode;
}

export const EmptyState: React.FC<EmptyStateProps> = ({ icon: Icon, title, description, action }) => (
  <div className="mono-panel flex flex-col items-center justify-center px-6 py-16 text-center">
    <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-md border border-[#E4E4DF] bg-[#F8F8F6] text-[#171717]">
      <Icon className="h-5 w-5 stroke-[1.5]" />
    </div>
    <h3 className="text-sm font-semibold tracking-tight text-[#171717]">{title}</h3>
    <p className="mt-1.5 max-w-md text-xs leading-relaxed text-[#787872]">{description}</p>
    {action && <div className="mt-5">{action}</div>}
  </div>
);
