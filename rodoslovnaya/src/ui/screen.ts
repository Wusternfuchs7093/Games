/** Phones hide the browser bars in full screen. Not every browser allows it, then nothing happens. */
export async function toggleFullscreen(): Promise<void> {
  try {
    if (document.fullscreenElement) return await document.exitFullscreen();
    await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
    await (screen.orientation as ScreenOrientation & { lock?(o: string): Promise<void> }).lock?.('landscape');
  } catch { /* not allowed */ }
}
export const canFullscreen = (): boolean => document.fullscreenEnabled === true;

/** Small settings of this device. */
export const device = {
  get(key: string): string | null { try { return localStorage.getItem(`rodoslovnaya.${key}`); } catch { return null; } },
  set(key: string, v: string): void { try { localStorage.setItem(`rodoslovnaya.${key}`, v); } catch { /* no storage */ } },
};
