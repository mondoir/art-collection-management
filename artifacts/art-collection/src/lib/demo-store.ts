import { createInitialDemoStore, type DemoStore } from "./demo-data";

const STORE_KEY = "mondoir_real_demo_store_v3";

export function loadStore(): DemoStore {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as DemoStore;
      if (parsed && Array.isArray(parsed.artworks)) return parsed;
    }
  } catch {
    console.warn("Demo storage unavailable; using initial examples.");
  }
  return createInitialDemoStore();
}

export function saveStore(store: DemoStore): void {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(store));
  } catch {
    throw new Error("Unable to save to demo storage.");
  }
}

export function resetDemoStore(): void {
  try {
    localStorage.removeItem(STORE_KEY);
  } catch {
    throw new Error("Unable to clear demo storage.");
  }
}
