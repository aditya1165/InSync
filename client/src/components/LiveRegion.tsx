// The polite live region (D9 item 4): stage completion, arriving cards, the end of a run incl. the
// Partial banner, saves, and a failed evidence re-check. Announcements are appended (the last 10 kept),
// so each one is read once and in order.
import { createContext, useCallback, useContext, useMemo, useState } from 'react';
import type { ReactNode } from 'react';

const LiveContext = createContext<(message: string) => void>(() => {});

export function LiveRegionProvider({ children }: { children: ReactNode }) {
  const [messages, setMessages] = useState<Array<{ id: number; text: string }>>([]);
  const announce = useCallback((text: string) => {
    if (!text) return;
    setMessages((list) => [...list, { id: (list.at(-1)?.id ?? 0) + 1, text }].slice(-10));
  }, []);
  const value = useMemo(() => announce, [announce]);
  return (
    <LiveContext.Provider value={value}>
      {children}
      <div className="sr-only" data-live-region aria-live="polite" aria-atomic="false" role="status">
        {messages.map((m) => (
          <p key={m.id}>{m.text}</p>
        ))}
      </div>
    </LiveContext.Provider>
  );
}

export function useAnnounce(): (message: string) => void {
  return useContext(LiveContext);
}
