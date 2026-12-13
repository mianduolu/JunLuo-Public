import { useLayoutEffect, useRef, useState } from 'react';

type DeletionAttempt = {
  kind: 'delete' | 'rollback';
  sessionId: string;
};

export function useChatDeletionFeedback(active: boolean, sessionId: string | null) {
  const [attempts, setAttempts] = useState<DeletionAttempt[]>([]);
  const mounted = useRef(false);
  useLayoutEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const pending = active && attempts.find(attempt => attempt.sessionId === sessionId);
  return {
    label: pending ? pending.kind === 'delete' ? '正在删除…' : '正在回溯…' : null,
    begin(kind: DeletionAttempt['kind'], targetSessionId: string) {
      const attempt = { kind, sessionId: targetSessionId };
      setAttempts(current => [...current, attempt]);
      let finished = false;
      return () => {
        if (finished || !mounted.current) return;
        finished = true;
        setAttempts(current => current.filter(item => item !== attempt));
      };
    },
  };
}
