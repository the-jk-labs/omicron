import type { ReactNode } from "react";
import { View } from "react-native";
import { Button, IconButton } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { useOtaUpdate } from "@/lib/updates/ota";
import { SwipeAwayCard } from "./swipe-away";

/**
 * Says a downloaded update is ready. Dismissed, the update applies on the next launch by itself. `children` show while
 * there is none, so two update notices never stack.
 */
export function OtaToast({ children }: { children?: ReactNode }) {
  const { visible, restarting, restart, dismiss } = useOtaUpdate();
  // Mounted only while shown, so an update after a dismissed one starts back in place rather than swiped away.
  if (!visible) return children;

  return (
    <SwipeAwayCard onDismiss={dismiss} className="flex-row items-center gap-3 py-2.5 pr-1.5 pl-3">
      <View className="size-9 items-center justify-center rounded-full bg-muted">
        <Icon name="sparkles" size={18} className="text-foreground" />
      </View>
      <View className="flex-1">
        <Text size="sm" weight="semibold">
          Update ready
        </Text>
        <Text size="xs" tone="muted">
          Restart to get the latest version.
        </Text>
      </View>
      <Button variant="solid" size="sm" shape="pill" loading={restarting} onPress={restart}>
        Restart
      </Button>
      <IconButton icon="x" label="Dismiss" size={16} className="size-8" onPress={dismiss} />
    </SwipeAwayCard>
  );
}
