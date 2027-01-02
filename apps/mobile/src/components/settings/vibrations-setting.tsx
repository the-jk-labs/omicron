import { SettingsRow, SettingsSection } from "@/components/settings/settings-row";
import { Switch } from "@/components/ui/switch";
import { useVibrations } from "@/lib/haptics";

export function VibrationsSetting() {
  const [enabled, setEnabled] = useVibrations();
  return (
    <SettingsSection footer="Light haptic feedback when switching tabs and reacting to posts. Saved on this device only, so reinstalling the app turns vibrations back on.">
      <SettingsRow
        icon="vibrate"
        label="Vibrations"
        trailing={<Switch checked={enabled} onCheckedChange={setEnabled} label="Vibrations" />}
      />
    </SettingsSection>
  );
}
