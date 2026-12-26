import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Notebook, NotebookInput } from '../../shared/types';
import { FALLBACK_NOTEBOOK } from '../lib/notebooks';

/** The journals entries are filed in, kept in step with sync. */
export function useNotebooks() {
  const [notebooks, setNotebooks] = useState<Notebook[]>([FALLBACK_NOTEBOOK]);

  const refresh = useCallback(async () => {
    const list = await window.electronAPI.notebookList();
    setNotebooks(list.length > 0 ? list : [FALLBACK_NOTEBOOK]);
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);
  useEffect(() => window.electronAPI.onJournalsChanged(() => { void refresh(); }), [refresh]);

  const byId = useMemo(() => new Map(notebooks.map((n) => [n.id, n])), [notebooks]);

  const create = useCallback(async (input: NotebookInput) => {
    const nb = await window.electronAPI.notebookCreate(input);
    await refresh();
    return nb;
  }, [refresh]);

  const save = useCallback(async (id: string, input: NotebookInput) => {
    const nb = await window.electronAPI.notebookUpdate(id, input);
    await refresh();
    return nb;
  }, [refresh]);

  const remove = useCallback(async (id: string) => {
    await window.electronAPI.notebookDelete(id);
    await refresh();
  }, [refresh]);

  return { notebooks, byId, create, save, remove, refresh };
}
