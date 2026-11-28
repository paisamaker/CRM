import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api, getErrorMessage } from '@/lib/api';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Input, Label } from '@/components/ui/Input';
import type { CreditPartyItem } from './creditTypes';

type Props = {
  open: boolean;
  onClose: () => void;
  editing?: CreditPartyItem | null;
  onCreated?: (party: CreditPartyItem) => void;
};

export function CreditPartyModal({ open, onClose, editing, onCreated }: Props) {
  const qc = useQueryClient();
  const [name, setName] = useState('');

  useEffect(() => {
    if (!open) return;
    setName(editing?.name || '');
  }, [open, editing]);

  const save = useMutation({
    mutationFn: async () => {
      const payload = { name: name.trim() };
      if (editing?._id) {
        return (await api.patch(`/finance/credit/parties/${editing._id}`, payload)).data.data;
      }
      return (await api.post('/finance/credit/parties', payload)).data.data;
    },
    onSuccess: (data) => {
      toast.success(editing ? 'Person updated' : 'Person credit account created');
      qc.invalidateQueries({ queryKey: ['credit-parties'] });
      qc.invalidateQueries({ queryKey: ['credit-summary'] });
      onCreated?.(data as CreditPartyItem);
      onClose();
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editing ? 'Edit person' : 'Add credit person'}
      description="Each person gets an independent credit account. Balances never mix."
      size="sm"
    >
      <div className="space-y-4 p-4 sm:p-6">
        <div>
          <Label required>Person name</Label>
          <Input
            className="mt-1"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Shri"
            autoFocus
            onKeyDown={(e) => {
              if (e.key === 'Enter' && name.trim() && !save.isPending) save.mutate();
            }}
          />
        </div>
        <div className="flex justify-end gap-2 border-t border-[var(--border)] pt-4">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={!name.trim() || save.isPending} onClick={() => save.mutate()}>
            {save.isPending ? 'Saving…' : editing ? 'Save' : 'Create account'}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
