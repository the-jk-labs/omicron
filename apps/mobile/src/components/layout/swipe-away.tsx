import type { ReactNode } from "react";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import Animated, {
  FadeInDown,
  FadeOutDown,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { cn } from "tailwind-variants";
import { shouldDismissSwipe } from "@/lib/updates/ota";

const SWIPED_AWAY = 140;

/** A lasting notice above the bottom bar that a downward swipe dismisses. */
export function SwipeAwayCard({
  onDismiss,
  className,
  children,
}: {
  onDismiss: () => void;
  className?: string;
  children: ReactNode;
}) {
  const offset = useSharedValue(0);
  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: offset.get() }],
    opacity: interpolate(offset.get(), [0, SWIPED_AWAY], [1, 0]),
  }));

  const swipe = usePanGesture({
    // Downward only, and a sideways drag is left alone so the screen below keeps it.
    activeOffsetY: 8,
    failOffsetX: [-24, 24],
    onUpdate: (event) => {
      "worklet";
      offset.set(Math.max(0, event.translationY));
    },
    onDeactivate: (event) => {
      "worklet";
      if (shouldDismissSwipe(event.translationY, event.velocityY)) {
        offset.set(
          withTiming(SWIPED_AWAY, { duration: 160 }, (finished) => {
            if (finished) scheduleOnRN(onDismiss);
          }),
        );
      } else {
        offset.set(withSpring(0));
      }
    },
  });

  return (
    <Animated.View entering={FadeInDown.duration(200)} exiting={FadeOutDown.duration(160)}>
      <GestureDetector gesture={swipe}>
        <Animated.View
          style={animatedStyle}
          accessibilityLiveRegion="polite"
          className={cn("rounded-card border border-border-card bg-background-alt shadow-popover", className)}
        >
          {children}
        </Animated.View>
      </GestureDetector>
    </Animated.View>
  );
}
