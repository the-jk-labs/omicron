import { act } from "@testing-library/react-native";
import { useImperativeHandle, useState, type ReactNode, type Ref } from "react";
import { View } from "react-native";

// TrueSheet stand-in: present() shows the content; dismiss() holds the close until finishDismiss(), as the slide-out would.
type Handle = { present: () => Promise<void>; dismiss: () => Promise<void> };
let closing: (() => void) | null = null;

/** Ends the dismissal in flight: hides the content, then fires `onDidDismiss`. */
export async function finishDismiss() {
  const close = closing;
  closing = null;
  await act(async () => close?.());
}

export function TrueSheet({
  ref,
  onDidDismiss,
  children,
}: {
  ref?: Ref<Handle>;
  onDidDismiss?: () => void;
  children?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  useImperativeHandle(ref, () => ({
    present: async () => setOpen(true),
    dismiss: () =>
      new Promise<void>((resolve) => {
        closing = () => {
          setOpen(false);
          onDidDismiss?.();
          resolve();
        };
      }),
  }));
  return open ? <View testID="sheet">{children}</View> : null;
}
