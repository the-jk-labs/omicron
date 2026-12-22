import { useState } from "react";
import { Pressable, View } from "react-native";
import { Button, IconButton } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { Text } from "@/components/ui/text";
import { openReleaseUpdate, useNewRelease, type Release } from "@/lib/updates/release";
import { SwipeAwayCard } from "./swipe-away";

/** Tells someone F-Droid didn't update by itself that a newer app version is out. */
export function NewVersionCard() {
  const { release, dismiss } = useNewRelease();
  // Keyed, so a newer version than the one on screen starts closed and in place.
  return release ? <Card key={release.code} release={release} onDismiss={dismiss} /> : null;
}

function Card({ release, onDismiss }: { release: Release; onDismiss: () => void }) {
  const [open, setOpen] = useState(false);

  return (
    <SwipeAwayCard onDismiss={onDismiss} className="py-2.5 pr-1.5 pl-3">
      <View className="flex-row items-center gap-3">
        <View className="size-9 items-center justify-center rounded-full bg-muted">
          <Icon name="circle-arrow-up" size={18} className="text-foreground" />
        </View>
        <View className="flex-1">
          <Text size="sm" weight="semibold">
            Omicron {release.name}
          </Text>
          {release.notes ? (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded: open }}
              hitSlop={12}
              onPress={() => setOpen(!open)}
              className="flex-row items-center gap-1 self-start"
            >
              <Text size="xs" tone="muted">
                What&apos;s new
              </Text>
              <Icon name={open ? "chevron-up" : "chevron-down"} size={14} className="text-muted-foreground" />
            </Pressable>
          ) : (
            <Text size="xs" tone="muted">
              A new version is out.
            </Text>
          )}
        </View>
        <Button variant="solid" size="sm" shape="pill" onPress={() => void openReleaseUpdate()}>
          Update
        </Button>
        <IconButton icon="x" label="Dismiss" size={16} className="size-8" onPress={onDismiss} />
      </View>
      {open && (
        <View className="mt-2.5 mr-1.5 border-t border-border-card pt-2.5">
          <Text size="sm">{release.notes.replace(/^[-*] /gm, "• ")}</Text>
        </View>
      )}
    </SwipeAwayCard>
  );
}
