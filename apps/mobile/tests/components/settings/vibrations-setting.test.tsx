import { fireEvent, render, screen } from "@testing-library/react-native";
import * as Haptics from "expo-haptics";
import { Pressable, Text } from "react-native";
import { describe, expect, test, vi } from "vitest";
import { VibrationsSetting } from "@/components/settings/vibrations-setting";
import { selectionHaptic } from "@/lib/haptics";

// Only the switch itself is stood in for, so a press follows the same state and callback as the real one.
vi.mock("@/components/ui/switch", () => ({
  Switch: ({
    checked,
    onCheckedChange,
    label,
  }: {
    checked: boolean;
    onCheckedChange: (checked: boolean) => void;
    label: string;
  }) => (
    <Pressable
      role="switch"
      accessibilityLabel={label}
      accessibilityState={{ checked }}
      onPress={() => onCheckedChange(!checked)}
    >
      <Text>{checked ? "on" : "off"}</Text>
    </Pressable>
  ),
}));

vi.mock("@/components/ui/icon", () => ({ Icon: () => null }));

describe("VibrationsSetting", () => {
  test("shows the switch on by default and turns vibrations off when pressed", async () => {
    await render(<VibrationsSetting />);
    const toggle = screen.getByRole("switch", { name: "Vibrations" });
    expect(toggle).toBeChecked();

    await fireEvent.press(toggle);

    expect(screen.getByRole("switch", { name: "Vibrations" })).not.toBeChecked();
    selectionHaptic();
    expect(Haptics.selectionAsync).not.toHaveBeenCalled();
  });

  test("turning vibrations back on makes tab ticks play again", async () => {
    await render(<VibrationsSetting />);
    const toggle = screen.getByRole("switch", { name: "Vibrations" });
    await fireEvent.press(toggle);
    await fireEvent.press(toggle);

    expect(screen.getByRole("switch", { name: "Vibrations" })).toBeChecked();
    selectionHaptic();
    expect(Haptics.selectionAsync).toHaveBeenCalledOnce();
  });
});
