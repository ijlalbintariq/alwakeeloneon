import { useEffect, useRef, useState } from 'react';
import type { CitingCasesPage } from '@shared/citing-cases';
import type { PrecedentCitationItem } from '../components/judgments/OverruledAlertBanner';

export function useCitingCases(id: string | undefined, initial: CitingCasesPage | undefined, fallback: PrecedentCitationItem[], q: string, treatment: string) {
  const key = JSON.stringify([id, q.trim(), treatment]);
  const [reload, setReload] = useState(0);
  const [state, setState] = useState<{ key: string; page?: CitingCasesPage; items: PrecedentCitationItem[]; loading: boolean; error: string }>({ key, page: initial, items: initial?.items || fallback, loading: false, error: '' });
  const current = useRef(key); current.current = key;
  const more = useRef<AbortController | null>(null);
  const busy = useRef(false);
  async function fetchPage(offset: number, signal: AbortSignal, version?: string): Promise<CitingCasesPage> {
    const params = new URLSearchParams({ offset: String(offset), limit: '25', q: q.trim(), treatment });
    if (version) params.set('version', version);
    const response = await fetch(`/api/public/judgments/${encodeURIComponent(id!)}/citing-cases?${params}`, { credentials: 'include', signal });
    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      throw new Error(body.message || 'Citing cases are temporarily unavailable. Please retry.');
    }
    return response.json();
  }
  useEffect(() => {
    const controller = new AbortController();
    more.current?.abort(); busy.current = false;
    if (!id || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id)) {
      setState({ key, items: fallback, loading: false, error: '' });
      return () => controller.abort();
    }
    if (initial && !q.trim() && treatment === 'all' && reload === 0) {
      setState({ key, page: initial, items: initial.items, loading: false, error: '' });
      return () => { controller.abort(); more.current?.abort(); };
    }
    setState({ key, items: [], loading: true, error: '' });
    const timer = setTimeout(() => {
      fetchPage(0, controller.signal).then(page => {
        if (!controller.signal.aborted && current.current === key) setState({ key, page, items: page.items, loading: false, error: '' });
      }).catch(error => {
        if (!controller.signal.aborted && current.current === key) setState({ key, items: [], loading: false, error: error.message });
      });
    }, q.trim() ? 250 : 0);
    return () => { clearTimeout(timer); controller.abort(); more.current?.abort(); };
  }, [key, initial?.version, reload]);

  const loadMore = async () => {
    if (busy.current || state.loading || state.key !== key || state.page?.nextOffset == null) return;
    busy.current = true; const controller = new AbortController(); more.current = controller;
    setState(value => ({ ...value, loading: true, error: '' }));
    try {
      const page = await fetchPage(state.page.nextOffset, controller.signal, state.page.version);
      if (!controller.signal.aborted && current.current === key) setState(value => {
        const unique = new Map(value.items.map(item => [item.linkedJudgmentId, item]));
        for (const item of page.items) unique.set(item.linkedJudgmentId, item);
        return { key, page, items: [...unique.values()], loading: false, error: '' };
      });
    } catch (error: any) {
      if (!controller.signal.aborted && current.current === key) setState(value => ({ ...value, loading: false, error: error.message }));
    } finally { if (more.current === controller) busy.current = false; }
  };
  return { items: state.key === key ? state.items : [], page: state.key === key ? state.page : undefined,
    loading: state.key !== key || state.loading, error: state.key === key ? state.error : '', loadMore,
    refresh: () => setReload(value => value + 1) };
}
