import { createContext, useContext, useMemo, type ReactNode } from 'react';
import type { SharedValue } from 'react-native-reanimated';

import { IdleMotif } from '../components/motion/IdleMotif';
import { useIdleClock } from '../components/motion/useIdleClock';
import { idle } from '../theme/motion';

type ChatAvatarMotion = {
  /** One breath clock for every assistant avatar on the chat screen. */
  breathClock: SharedValue<number>;
};

const ChatAvatarMotionContext = createContext<ChatAvatarMotion | null>(null);

/**
 * Chat owns one slow breath clock and shares it with the latest assistant
 * avatar and the typing avatar. Derived styles add their own phase, so the
 * whole screen pays for a single looping driver here; waiting adds at most one
 * `SoftFloat` driver. Phone-lock previews without the provider simply stay
 * still.
 */
export function ChatAvatarMotionProvider({ children }: { children: ReactNode }) {
  const breathClock = useIdleClock({ period: idle.breathPeriod });
  const value = useMemo(() => ({ breathClock }), [breathClock]);
  return <ChatAvatarMotionContext.Provider value={value}>{children}</ChatAvatarMotionContext.Provider>;
}

/** Applies the shared 1 -> 1.02 breath to an avatar, or renders it unchanged. */
export function ChatAvatarBreath({ children, index = 0 }: { children: ReactNode; index?: number }) {
  const motion = useContext(ChatAvatarMotionContext);
  if (!motion) return <>{children}</>;
  return (
    <IdleMotif
      clock={motion.breathClock}
      index={index}
      period={idle.breathPeriod}
      scaleTo={idle.avatarBreathScale}
    >
      {children}
    </IdleMotif>
  );
}
