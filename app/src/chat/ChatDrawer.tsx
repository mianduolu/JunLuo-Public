import {
  forwardRef,
  memo,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import { Pressable, View } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withSpring } from 'react-native-reanimated';
import { springSpec } from '../theme/motion';
import { layout } from '../theme/tokens';
import type { EdgeInsets } from 'react-native-safe-area-context';
import type { Navigate } from '../types/navigation';
import { AppText as Text } from '../components/AppText';
import { styles } from '../screens/ChatScreen.styles';

export type ChatDrawerHandle = {
  close: () => void;
  isOpen: () => boolean;
  open: () => void;
};

export type ChatDrawerProps = {
  insets: EdgeInsets;
  navigate: Navigate;
  onSearchHistory: () => void;
};

export const ChatDrawer = memo(forwardRef<ChatDrawerHandle, ChatDrawerProps>(function ChatDrawer(
  {
    insets,
    navigate,
    onSearchHistory,
  },
  ref,
) {
  const [open, setOpen] = useState(false);
  const openRef = useRef(false);
  const drawerProgress = useSharedValue(0);
  const reduceMotion = useReducedMotion();

  const closeDrawer = () => {
    openRef.current = false;
    setOpen(false);
  };

  const openDrawer = () => {
    openRef.current = true;
    setOpen(true);
  };

  useImperativeHandle(ref, () => ({
    close: closeDrawer,
    isOpen: () => openRef.current,
    open: openDrawer,
  }));

  useEffect(() => {
    if (reduceMotion) {
      drawerProgress.value = open ? 1 : 0;
      return;
    }
    drawerProgress.value = withSpring(open ? 1 : 0, springSpec.panel);
  }, [drawerProgress, open, reduceMotion]);

  const drawerLayerAnimatedStyle = useAnimatedStyle(() => ({
    opacity: Math.min(1, Math.max(0, drawerProgress.value)),
  }));
  const drawerPanelAnimatedStyle = useAnimatedStyle(() => {
    const progress = drawerProgress.value;
    return {
      transform: [
        { translateX: -420 * (1 - progress) },
        { scale: 0.98 + 0.02 * progress },
      ],
    };
  });

  const closeAndNavigate = (target: Parameters<Navigate>[0]) => {
    closeDrawer();
    navigate(target);
  };

  // N1-a：抽屉只保留聊天专属入口。往来 / 与你 / 日程 仍是首页网格入口，
  // 模型连接（ai-settings）仍可经首页 → 设置 → “白云与连接”进入。
  return (
    <Animated.View pointerEvents={open ? 'auto' : 'none'} style={[styles.drawerLayer, drawerLayerAnimatedStyle]}>
      <Pressable accessibilityLabel="关闭功能栏" onPress={closeDrawer} style={styles.drawerScrim} />
      <Animated.View
        style={[
          styles.drawerPanel,
          drawerPanelAnimatedStyle,
          {
            paddingBottom: Math.max(insets.bottom + 18, 32),
            paddingTop: Math.max(insets.top, 24),
            // RATIO_AUDIT C 组：82% 在 800dp 下约 656dp；宽屏给抽屉一个上限。
            maxWidth: layout.chatDrawerMaxWidth,
          },
        ]}
      >
        <View style={styles.drawerActions}>
          <Pressable onPress={() => { closeDrawer(); onSearchHistory(); }} style={styles.newChatButton}>
            <Text style={styles.newChatText}>搜索聊天记录</Text>
          </Pressable>
        </View>
        <Text style={styles.drawerHeading}>功能</Text>
        <View style={styles.sessionScroll}>
          <Pressable onPress={() => closeAndNavigate('memory-current-states')} style={styles.drawerFooterButton}>
            <Text style={styles.drawerFooterText}>近况</Text>
          </Pressable>
          <Pressable onPress={() => closeAndNavigate('memory-understandings')} style={[styles.drawerFooterButton, { marginTop: 9 }]}>
            <Text style={styles.drawerFooterText}>认识</Text>
          </Pressable>
        </View>
        <View style={styles.drawerFooter}>
          <Pressable
            onPress={() => closeAndNavigate('favorites')}
            style={({ pressed }) => [styles.drawerFooterButton, pressed ? styles.drawerFooterButtonPressed : null]}
          >
            {({ pressed }) => <Text style={[styles.drawerFooterText, pressed ? styles.drawerFooterTextPressed : null]}>♡  爱心语料</Text>}
          </Pressable>
          <Pressable
            onPress={() => closeAndNavigate('memory')}
            style={({ pressed }) => [styles.drawerFooterButton, pressed ? styles.drawerFooterButtonPressed : null]}
          >
            {({ pressed }) => <Text style={[styles.drawerFooterText, pressed ? styles.drawerFooterTextPressed : null]}>◇  记忆本</Text>}
          </Pressable>
          <Pressable
            onPress={() => closeAndNavigate('home')}
            style={({ pressed }) => [styles.drawerFooterButton, pressed ? styles.drawerFooterButtonPressed : null]}
          >
            {({ pressed }) => <Text style={[styles.drawerFooterText, pressed ? styles.drawerFooterTextPressed : null]}>⌂  返回主页</Text>}
          </Pressable>
        </View>
      </Animated.View>
    </Animated.View>
  );
}));
