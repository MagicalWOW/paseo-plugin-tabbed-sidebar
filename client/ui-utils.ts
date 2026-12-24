import { Platform, type TextInputKeyPressEvent } from "react-native";

export function handleEnterKey(event: TextInputKeyPressEvent, onSubmit: () => void): void {
  if (Platform.OS !== "web") return;
  const native = event.nativeEvent as {
    key?: string;
    shiftKey?: boolean;
    altKey?: boolean;
    isComposing?: boolean;
  };
  if (native.key === "Enter" && !native.shiftKey && !native.altKey && !native.isComposing) {
    event.preventDefault?.();
    onSubmit();
  }
}
