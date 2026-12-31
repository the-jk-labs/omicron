import * as Haptics from "expo-haptics";
import { useMMKVBoolean } from "react-native-mmkv";
import { storage } from "@/lib/storage";

// Device-only on purpose (the app opts out of Android backup), so reinstalling turns vibrations back on.
const KEY = "vibrations";

/** A light tick for tab changes and toggles, silent when the person turned vibrations off. */
export function selectionHaptic() {
  if (storage.getBoolean(KEY) === false) return;
  void Haptics.selectionAsync();
}

/** Whether this device ticks on tab changes and toggles: on unless its owner turned vibrations off. */
export function useVibrations(): [boolean, (enabled: boolean) => void] {
  const [saved, setSaved] = useMMKVBoolean(KEY, storage);
  return [saved ?? true, setSaved];
}
