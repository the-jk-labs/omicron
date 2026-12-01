import { fireEvent, render, screen } from "@testing-library/react-native";
import type { ReactNode } from "react";
import { Pressable, Text } from "react-native";
import { describe, expect, test, vi } from "vitest";
import { MenuSheet, Sheet, useSheet } from "@/components/ui/sheet";
import { finishDismiss } from "../../support/true-sheet";

vi.mock("@lodev09/react-native-true-sheet", () => import("../../support/true-sheet"));
vi.mock("@/hooks/use-theme-colors", () => ({ useThemeColors: (names: string[]) => names }));
vi.mock("@/components/ui/icon", () => ({ Icon: () => null }));
vi.mock("@/components/ui/pressable", async () => {
  const { Pressable: Press } = await import("react-native");
  return {
    PressableScale: ({ onPress, children }: { onPress: () => void; children?: ReactNode }) => (
      <Press onPress={onPress}>{children}</Press>
    ),
  };
});

function Controls({ sheet }: { sheet: ReturnType<typeof useSheet> }) {
  return (
    <>
      <Pressable onPress={sheet.present}>
        <Text>Open</Text>
      </Pressable>
      <Pressable onPress={sheet.dismiss}>
        <Text>Close</Text>
      </Pressable>
    </>
  );
}

function Plain({ onDismiss }: { onDismiss: () => void }) {
  const sheet = useSheet();
  return (
    <>
      <Controls sheet={sheet} />
      <Sheet sheetRef={sheet.ref} title="Options" onDismiss={onDismiss}>
        <Text>Body</Text>
      </Sheet>
    </>
  );
}

function Menu({ share, edit, onDismiss }: { share: () => void; edit: () => void; onDismiss: () => void }) {
  const sheet = useSheet();
  return (
    <>
      <Controls sheet={sheet} />
      <MenuSheet
        sheetRef={sheet.ref}
        onDismiss={onDismiss}
        items={[
          { label: "Share", icon: "share-2", afterClose: true, onPress: share },
          { label: "Edit", icon: "pencil", onPress: edit },
        ]}
      />
    </>
  );
}

describe("Sheet", () => {
  test("present shows the title and content; dismiss hides them and calls onDismiss once closed", async () => {
    const onDismiss = vi.fn<() => void>();
    await render(<Plain onDismiss={onDismiss} />);
    expect(screen.queryByText("Body")).toBeNull();

    await fireEvent.press(screen.getByText("Open"));
    expect(screen.getByText("Options")).toBeOnTheScreen();
    expect(screen.getByText("Body")).toBeOnTheScreen();

    await fireEvent.press(screen.getByText("Close"));
    expect(onDismiss).not.toHaveBeenCalled();
    await finishDismiss();
    expect(screen.queryByText("Body")).toBeNull();
    expect(onDismiss).toHaveBeenCalledOnce();
  });

  test("opens again after a dismiss", async () => {
    const onDismiss = vi.fn<() => void>();
    await render(<Plain onDismiss={onDismiss} />);
    await fireEvent.press(screen.getByText("Open"));
    await fireEvent.press(screen.getByText("Close"));
    await finishDismiss();

    await fireEvent.press(screen.getByText("Open"));
    expect(screen.getByText("Body")).toBeOnTheScreen();
    await fireEvent.press(screen.getByText("Close"));
    await finishDismiss();
    expect(onDismiss).toHaveBeenCalledTimes(2);
  });
});

describe("MenuSheet", () => {
  test("an afterClose item waits for the sheet to finish closing", async () => {
    const [share, edit, onDismiss] = [vi.fn<() => void>(), vi.fn<() => void>(), vi.fn<() => void>()];
    await render(<Menu share={share} edit={edit} onDismiss={onDismiss} />);
    await fireEvent.press(screen.getByText("Open"));
    await fireEvent.press(screen.getByText("Share"));
    expect(share).not.toHaveBeenCalled();
    await finishDismiss();
    expect(share).toHaveBeenCalledOnce();
    expect(onDismiss).toHaveBeenCalledOnce();
  });

  test("other items run at once, and a later plain close runs nothing left over", async () => {
    const [share, edit, onDismiss] = [vi.fn<() => void>(), vi.fn<() => void>(), vi.fn<() => void>()];
    await render(<Menu share={share} edit={edit} onDismiss={onDismiss} />);
    await fireEvent.press(screen.getByText("Open"));
    await fireEvent.press(screen.getByText("Edit"));
    expect(edit).toHaveBeenCalledOnce();
    await finishDismiss();

    await fireEvent.press(screen.getByText("Open"));
    await fireEvent.press(screen.getByText("Close"));
    await finishDismiss();
    expect(share).not.toHaveBeenCalled();
    expect(onDismiss).toHaveBeenCalledTimes(2);
  });

  test("an afterClose item runs once, not again on the next close", async () => {
    const [share, edit, onDismiss] = [vi.fn<() => void>(), vi.fn<() => void>(), vi.fn<() => void>()];
    await render(<Menu share={share} edit={edit} onDismiss={onDismiss} />);
    await fireEvent.press(screen.getByText("Open"));
    await fireEvent.press(screen.getByText("Share"));
    await finishDismiss();

    await fireEvent.press(screen.getByText("Open"));
    await fireEvent.press(screen.getByText("Close"));
    await finishDismiss();
    expect(share).toHaveBeenCalledOnce();
  });
});
