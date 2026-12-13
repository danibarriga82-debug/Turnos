import * as SecureStore from 'expo-secure-store';

/** Preferencias guardadas en el teléfono (no en el servidor): solo valen en este teléfono. */
export const prefs = {
  get: (key: string) => SecureStore.getItemAsync(key),
  set: (key: string, value: string) => SecureStore.setItemAsync(key, value),
};
