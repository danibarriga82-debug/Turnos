import { useSyncExternalStore } from 'react';
import { prefs } from './prefs';

/**
 * Modo noche: claro, oscuro o como el teléfono. Se guarda en cada teléfono
 * (o navegador), no en la cuenta. Al principio, claro, como siempre.
 */
export type Appearance = 'light' | 'dark' | 'system';

const KEY = 'turnos.appearance';
let current: Appearance = 'light';
let loaded = false;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

void prefs.get(KEY).then((value) => {
  if (value === 'light' || value === 'dark' || value === 'system') current = value;
  loaded = true;
  notify();
}).catch(() => { loaded = true; notify(); });

/** Elegir el modo: se guarda y la app se vuelve a pintar con él. */
export function setAppearance(next: Appearance) {
  current = next;
  notify();
  void prefs.set(KEY, next).catch(() => undefined);
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** El modo elegido, y si ya se ha leído lo guardado (para no pintar la app en claro y luego en oscuro). */
export function useAppearance(): { appearance: Appearance; loaded: boolean } {
  const appearance = useSyncExternalStore(subscribe, () => current);
  const ready = useSyncExternalStore(subscribe, () => loaded);
  return { appearance, loaded: ready };
}
