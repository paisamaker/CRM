import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ArrowLeftRight, DollarSign, Plus } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/Button';
import { useAuthStore } from '@/stores/auth';
import { isForexDesignation } from '@/lib/forex';
import { ForexRequestsTab } from './components/ForexRequestsTab';
import { ForexInrRequestsTab } from './components/ForexInrRequestsTab';
import { ForexInrRequestModal } from './components/ForexInrRequestModal';

type ForexTab = 'transfers' | 'inr';

export function ForexRequestsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const tabParam = searchParams.get('tab');
  const openNew = searchParams.get('new') === 'inr';
  const [tab, setTab] = useState<ForexTab>(tabParam === 'inr' ? 'inr' : 'transfers');
  const [inrModalOpen, setInrModalOpen] = useState(openNew);

  const role = useAuthStore((s) => s.user?.role);
  const designation = useAuthStore((s) => s.user?.designation);
  const canRequestInr =
    isForexDesignation(designation) ||
    role === 'ceo' ||
    role === 'manager' ||
    role === 'finance' ||
    role === 'employee';

  useEffect(() => {
    if (tabParam === 'inr') setTab('inr');
    else if (tabParam === 'transfers' || !tabParam) setTab('transfers');
  }, [tabParam]);

  useEffect(() => {
    if (openNew) {
      setTab('inr');
      setInrModalOpen(true);
    }
  }, [openNew]);

  const selectTab = (next: ForexTab) => {
    setTab(next);
    const params = new URLSearchParams(searchParams);
    if (next === 'inr') params.set('tab', 'inr');
    else params.delete('tab');
    params.delete('new');
    setSearchParams(params, { replace: true });
  };

  const openInrRequest = () => {
    selectTab('inr');
    setInrModalOpen(true);
  };

  return (
    <div className="space-y-5 pb-12">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-1 rounded-xl border border-[var(--border)] bg-[var(--bg-elevated)] p-1">
          <button
            type="button"
            onClick={() => selectTab('transfers')}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition',
              tab === 'transfers'
                ? 'bg-[var(--brand)] text-white shadow-sm'
                : 'text-[var(--fg-secondary)] hover:bg-[var(--bg)] hover:text-[var(--fg)]'
            )}
          >
            <DollarSign className="h-3.5 w-3.5" />
            Dollar transfers
          </button>
          <button
            type="button"
            onClick={() => selectTab('inr')}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition',
              tab === 'inr'
                ? 'bg-[var(--brand)] text-white shadow-sm'
                : 'text-[var(--fg-secondary)] hover:bg-[var(--bg)] hover:text-[var(--fg)]'
            )}
          >
            <ArrowLeftRight className="h-3.5 w-3.5" />
            USD → INR (ask CEO)
          </button>
        </div>

        {canRequestInr ? (
          <Button size="sm" className="gap-1.5" onClick={openInrRequest}>
            <Plus className="h-3.5 w-3.5" />
            Request INR
          </Button>
        ) : null}
      </div>

      {tab === 'inr' ? (
        <ForexInrRequestsTab onRequestNew={() => setInrModalOpen(true)} />
      ) : (
        <ForexRequestsTab />
      )}

      <ForexInrRequestModal
        open={inrModalOpen}
        onClose={() => {
          setInrModalOpen(false);
          if (searchParams.get('new') === 'inr') {
            const params = new URLSearchParams(searchParams);
            params.delete('new');
            setSearchParams(params, { replace: true });
          }
        }}
      />
    </div>
  );
}
