import { createContext, useCallback, useContext, useEffect, useMemo, useRef, type ComponentProps, type RefObject } from 'react';
import { AppState, View, type NativeScrollEvent, type NativeSyntheticEvent, type ScrollView } from 'react-native';
import { markPostNoticesSeen } from './baiyunPostNotice';

type Entry = RefObject<View | null>;
type Viewport = { register: (key: string, ref: Entry) => () => void; changed: () => void; cover: () => () => void };
export const PostNoticeViewportContext = createContext<Viewport | null>(null);

export function postNoticeIsVisible(top: number, height: number, viewportTop: number, viewportHeight: number) {
  const overlap = Math.min(top + height, viewportTop + viewportHeight) - Math.max(top, viewportTop);
  return height > 0 && viewportHeight > 0 && overlap >= Math.min(height, viewportHeight) * 0.6;
}

/** Only mounted arrivals in this viewport: folded, offscreen and covered items stay unread. */
export function usePostNoticeViewport(active: boolean, scroll: RefObject<ScrollView | null>, targetKey?: string) {
  const entries = useRef(new Map<string, Entry>()), acknowledged = useRef(new Set<string>()), pending = useRef(new Set<string>());
  const enabled = useRef(active), mounted = useRef(false), frame = useRef(false), revision = useRef(0), offset = useRef(0);
  const measuring = useRef<number | null>(null), measureAgain = useRef(false);
  const target = useRef(targetKey), positioned = useRef<string | undefined>(undefined);
  const covers = useRef(0);
  const scrollSettled = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  enabled.current = active; target.current = targetKey;
  const changed = useCallback(() => {
    revision.current++;
    if (measuring.current !== null) { measureAgain.current = true; return; }
    if (frame.current || !mounted.current || !enabled.current || covers.current
      || scrollSettled.current !== undefined || AppState.currentState !== 'active') return;
    frame.current = true;
    requestAnimationFrame(() => {
      frame.current = false;
      if (measuring.current !== null) { measureAgain.current = true; return; }
      const version = revision.current;
      const current = () => mounted.current && enabled.current && !covers.current && AppState.currentState === 'active' && version === revision.current;
      const nativeScroll = scroll.current?.getNativeScrollRef();
      if (!current() || scrollSettled.current !== undefined || !nativeScroll) return;
      measuring.current = version; measureAgain.current = false;
      const measure = (view: Pick<View, 'measureInWindow'> | null | undefined) => new Promise<{ top: number; height: number } | null>(resolve => {
        if (!view) { resolve(null); return; }
        try { view.measureInWindow((_x, top, _width, height) => resolve(Number.isFinite(top) && Number.isFinite(height) ? { top, height } : null)); }
        catch { resolve(null); }
      });
      void (async () => {
        const viewport = await measure(nativeScroll);
        if (!current() || !viewport || viewport.height <= 0) return;
        const destination = target.current;
        const targetView = destination && entries.current.get(destination)?.current;
        if (destination && positioned.current !== destination) {
          if (targetView) {
            const position = await measure(targetView);
            if (!current() || !position) return;
            positioned.current = destination;
            scroll.current?.scrollTo({ y: Math.max(0, offset.current + position.top - viewport.top - 12), animated: false });
            changed();
          }
          return;
        }
        const candidates = [...entries.current].filter(([key]) => !acknowledged.current.has(key) && !pending.current.has(key));
        const keys = await Promise.all(candidates.map(async ([key, ref]) => {
          const position = await measure(ref.current);
          return current() && entries.current.get(key) === ref && position
            && postNoticeIsVisible(position.top, position.height, viewport.top, viewport.height) ? key : null;
        }));
        if (!current()) return;
        const seen = keys.filter((key): key is string => key !== null);
        if (!seen.length) return;
        seen.forEach(key => pending.current.add(key));
        void Promise.resolve().then(() => markPostNoticesSeen(seen)).then(() => seen.forEach(key => acknowledged.current.add(key)))
          .catch(() => undefined).finally(() => seen.forEach(key => pending.current.delete(key)));
      })().catch(() => undefined).finally(() => {
        if (measuring.current !== version) return;
        measuring.current = null;
        if (measureAgain.current) { measureAgain.current = false; changed(); }
      });
    });
  }, [scroll]);
  useEffect(() => {
    mounted.current = true;
    const subscription = AppState.addEventListener('change', changed);
    changed();
    return () => {
      mounted.current = false; revision.current++; measuring.current = null; measureAgain.current = false;
      clearTimeout(scrollSettled.current); scrollSettled.current = undefined; subscription.remove();
    };
  }, [changed]);
  useEffect(changed, [active, targetKey, changed]);
  const context = useMemo<Viewport>(() => ({ changed, cover() {
    covers.current++; changed();
    return () => { covers.current--; changed(); };
  }, register(key, ref) {
    entries.current.set(key, ref); changed();
    return () => { if (entries.current.get(key) === ref) entries.current.delete(key); changed(); };
  } }), [changed]);
  const onScroll = useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => {
    offset.current = event.nativeEvent.contentOffset.y;
    revision.current++;
    // Native measurement happens after scrolling settles, not for every finger-motion frame.
    clearTimeout(scrollSettled.current);
    scrollSettled.current = setTimeout(() => { scrollSettled.current = undefined; changed(); }, 120);
  }, [changed]);
  return { context, onScroll, changed };
}

export function PostNoticeView({ noticeKey, ...props }: ComponentProps<typeof View> & { noticeKey?: string }) {
  const context = useContext(PostNoticeViewportContext), ref = useRef<View>(null);
  useEffect(() => noticeKey ? context?.register(noticeKey, ref) : undefined, [context, noticeKey]);
  return <View {...props} ref={ref} collapsable={false} onLayout={event => { props.onLayout?.(event); context?.changed(); }} />;
}

export function usePostNoticeCover(covered: boolean) {
  const context = useContext(PostNoticeViewportContext);
  useEffect(() => covered ? context?.cover() : undefined, [context, covered]);
}
