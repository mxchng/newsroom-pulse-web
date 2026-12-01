import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { ownerForStage } from '../lib/logic';
import { EIC_ID } from './seed';
import { createSource, type DataSource } from './source';
import type { Handoff, Snapshot, Stage } from './types';

interface StoreValue {
  snap: Snapshot | null;
  error: string | null;
  now: number;
  source: { kind: DataSource['kind']; label: string } | null;
  viewerId: string;
  handOff(storyId: string, toStage: Stage): Promise<Handoff | null>;
  reset(): Promise<void>;
}

const StoreContext = createContext<StoreValue | null>(null);

export function StoreProvider({ children }: { children: ReactNode }) {
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const sourceRef = useRef<DataSource | null>(null);
  const [sourceInfo, setSourceInfo] = useState<StoreValue['source']>(null);

  const reload = useCallback(async () => {
    const src = sourceRef.current;
    if (!src) return;
    try {
      setSnap(await src.load());
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  useEffect(() => {
    let unsubscribe = () => {};
    let timer: ReturnType<typeof setTimeout> | undefined;
    let cancelled = false;
    createSource().then((src) => {
      if (cancelled) return;
      sourceRef.current = src;
      setSourceInfo({ kind: src.kind, label: src.label });
      void reload();
      // Live updates: refetch shortly after any change (several rows can change at once).
      unsubscribe = src.subscribe(() => {
        clearTimeout(timer);
        timer = setTimeout(() => void reload(), 150);
      });
    }).catch((e) => setError(String(e)));
    return () => { cancelled = true; unsubscribe(); clearTimeout(timer); };
  }, [reload]);

  // The clock drives bubble size, so tick every 30 seconds.
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(id);
  }, []);

  const handOff = useCallback(async (storyId: string, toStage: Stage) => {
    const src = sourceRef.current;
    if (!src || !snap) return null;
    const story = snap.stories.find((s) => s.id === storyId);
    if (!story || story.stage === toStage) return null;
    const toPersonId = ownerForStage(story, toStage, snap.people);
    const before = snap;
    const optimistic: Handoff = {
      id: `pending-${Date.now()}`, storyId, fromStage: story.stage, toStage, toPersonId, byPersonId: EIC_ID,
      at: new Date().toISOString(),
    };
    // Move the bubble right away; put it back if the save fails.
    setSnap({
      ...snap,
      stories: snap.stories.map((s) => (s.id === storyId ? { ...s, stage: toStage } : s)),
      handoffs: [optimistic, ...snap.handoffs],
    });
    try {
      const saved = await src.handOff({ storyId, fromStage: story.stage, toStage, toPersonId, byPersonId: EIC_ID });
      setSnap((cur) => cur && { ...cur, handoffs: cur.handoffs.map((h) => (h.id === optimistic.id ? saved : h)) });
      return saved;
    } catch (e) {
      setSnap(before);
      throw e;
    }
  }, [snap]);

  const reset = useCallback(async () => {
    await sourceRef.current?.reset();
    await reload();
  }, [reload]);

  return (
    <StoreContext.Provider value={{ snap, error, now, source: sourceInfo, viewerId: EIC_ID, handOff, reset }}>
      {children}
    </StoreContext.Provider>
  );
}

export function useStore() {
  const v = useContext(StoreContext);
  if (!v) throw new Error('useStore must be used inside <StoreProvider>');
  return v;
}
