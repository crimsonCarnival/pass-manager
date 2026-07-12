import { platform } from "@tauri-apps/plugin-os";

/** True on Android/iOS. Drives mobile-layout branches app-wide — platform-gated,
 * not viewport-gated, so a narrow desktop window keeps the desktop layout. */
export function isMobilePlatform(): boolean {
  return platform() === "android" || platform() === "ios";
}
