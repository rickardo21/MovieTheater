import { useSyncExternalStore } from "react";

// Stato della finestra Impostazioni, aperta dal pulsante profilo di ogni scheda
let opened = false;
const listeners = new Set<() => void>();

const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export const openSettings = () => {
  opened = true;
  emit();
};

export const closeSettings = () => {
  if (!opened) return;
  opened = false;
  emit();
};

export const useSettingsOpen = () => useSyncExternalStore(subscribe, () => opened);
