import { act, renderHook } from "@testing-library/react-native";
import * as Haptics from "expo-haptics";
import { describe, expect, test } from "vitest";
import { selectionHaptic, useVibrations } from "@/lib/haptics";

describe("selectionHaptic", () => {
  test("ticks by default", () => {
    selectionHaptic();
    expect(Haptics.selectionAsync).toHaveBeenCalledOnce();
  });

  test("stays silent once vibrations are turned off", async () => {
    const { result } = await renderHook(() => useVibrations());
    await act(() => result.current[1](false));
    selectionHaptic();
    expect(Haptics.selectionAsync).not.toHaveBeenCalled();
  });

  test("ticks again once turned back on", async () => {
    const { result } = await renderHook(() => useVibrations());
    await act(() => result.current[1](false));
    await act(() => result.current[1](true));
    selectionHaptic();
    expect(Haptics.selectionAsync).toHaveBeenCalledOnce();
  });
});

describe("useVibrations", () => {
  test("is on until someone turns it off", async () => {
    const { result } = await renderHook(() => useVibrations());
    expect(result.current[0]).toBe(true);
  });

  test("turning it off updates the setting and holds on the next launch", async () => {
    const first = await renderHook(() => useVibrations());
    await act(() => first.result.current[1](false));
    expect(first.result.current[0]).toBe(false);
    await first.unmount();

    const next = await renderHook(() => useVibrations());
    expect(next.result.current[0]).toBe(false);
  });
});
