/**
 * Colores de la app, sacados del icono (opción B: cabecera blanca con una
 * línea naranja). Los colores de cada turno no van aquí: los elige el
 * administrador de cada grupo.
 *
 * Modo noche: cada color claro tiene su pareja oscura (DARK). El modo lo
 * decide appearance.ts; aquí solo se guarda cuál está puesto. Los estilos
 * que usan estos colores se hacen con themed(), que los vuelve a calcular al
 * cambiar de modo.
 */
import type { ColorSchemeName } from 'react-native';

export type ThemeMode = 'light' | 'dark';

let mode: ThemeMode = 'light';

/** Cambia el modo. Solo lo llama la raíz de la app (_layout.tsx), que luego vuelve a pintarlo todo. */
export function setThemeMode(next: ThemeMode) {
  mode = next;
}

export function themeMode(): ThemeMode {
  return mode;
}

export function modeFrom(scheme: ColorSchemeName | null | undefined): ThemeMode {
  return scheme === 'dark' ? 'dark' : 'light';
}

/** Pareja oscura de cada color claro de la app. */
const DARK: Record<string, string> = {
  // Fondos
  '#fff': '#0e1426',
  '#f3f6fc': '#182038',
  '#f4f7fb': '#172038',
  '#f5f6f8': '#151c31',
  '#f6f7f9': '#161d33',
  '#eceef1': '#1c2440',
  '#eef1f5': '#1d2542',
  '#eceff3': '#262d40',
  '#eee': '#2a3148',
  '#e8effe': '#1d2b52',
  '#d9e4fd': '#24356a',
  '#fff4e5': '#3a2a12',
  '#fff4d6': '#3a2c0c',
  '#e3f5e8': '#123222',
  '#fde6e6': '#3d1616',
  // Bordes
  '#dde5f3': '#2a3552',
  '#eef1f6': '#222b45',
  '#ddd': '#333d58',
  '#ccd3db': '#3a4560',
  '#b9d3fb': '#3a5394',
  '#c5ccd6': '#4a5470',
  // Textos
  '#000': '#eef2fb',
  '#111': '#eef2fb',
  '#333': '#d3d9e6',
  '#444': '#c2c9d8',
  '#555': '#a9b2c4',
  '#666': '#9ba4b7',
  '#777': '#8d97ab',
  '#999': '#7c869a',
  '#0a1a4f': '#e3e9ff',
  '#5b6b8c': '#9aa7c4',
  '#1a5cf6': '#7ea6ff',
  '#1b4f9c': '#8fb4ff',
  '#c62828': '#ff7a7a',
  '#d32f2f': '#ff6b6b',
  '#8a5a00': '#ffcf70',
  '#1b6b2f': '#7ddc98',
  '#a32020': '#ff8c8c',
};

/** El color que toca en el modo puesto: el mismo en el claro, su pareja en el oscuro. */
export function tone(light: string): string {
  return mode === 'dark' ? DARK[light] ?? light : light;
}

export const colors = {
  /** Azul marino del fondo del icono: títulos, botones principales, cabecera. */
  get navy() { return tone('#0a1a4f'); },
  /** Azul del calendario: enlaces, seleccionado. */
  get blue() { return tone('#1a5cf6'); },
  /** Fondo azul muy claro de lo seleccionado. */
  get blueSoft() { return tone('#e8effe'); },
  /** Naranja del icono: la línea de la cabecera y el día de hoy. */
  orange: '#ff7a00',
  /** Fondo de tarjetas y casillas vacías. */
  get soft() { return tone('#f3f6fc'); },
  /** Bordes. */
  get border() { return tone('#dde5f3'); },
  /** Texto secundario. */
  get muted() { return tone('#5b6b8c'); },
  /** Fondo de las pantallas. */
  get bg() { return tone('#fff'); },
  /** Texto normal. */
  get text() { return tone('#000'); },
  /** Fondo de los botones principales: en el modo noche, un azul que se vea sobre el fondo oscuro. */
  get buttonBg() { return mode === 'dark' ? '#2f5fe0' : '#0a1a4f'; },
};

/**
 * Estilos que dependen del modo: se calculan la primera vez que se usan en
 * cada modo. Se usa igual que StyleSheet.create:
 *   const local = themed(() => StyleSheet.create({ ... }));
 */
export function themed<T extends object>(make: () => T): T {
  const cache: Partial<Record<ThemeMode, T>> = {};
  const current = () => (cache[mode] ??= make());
  return new Proxy({} as T, {
    get: (_, key) => current()[key as keyof T],
    has: (_, key) => key in current(),
    ownKeys: () => Reflect.ownKeys(current()),
    getOwnPropertyDescriptor: (_, key) => Reflect.getOwnPropertyDescriptor(current(), key),
  });
}
