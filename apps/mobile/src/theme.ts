/**
 * Colores de la app, sacados del icono (opción B: cabecera blanca con una
 * línea naranja). Los colores de cada turno no van aquí: los elige el
 * administrador de cada grupo.
 */
export const colors = {
  /** Azul marino del fondo del icono: títulos, botones principales, cabecera. */
  navy: '#0a1a4f',
  /** Azul del calendario: enlaces, seleccionado. */
  blue: '#1a5cf6',
  /** Fondo azul muy claro de lo seleccionado. */
  blueSoft: '#e8effe',
  /** Naranja del icono: la línea de la cabecera y el día de hoy. */
  orange: '#ff7a00',
  /** Fondo de tarjetas y casillas vacías. */
  soft: '#f3f6fc',
  /** Bordes. */
  border: '#dde5f3',
  /** Texto secundario. */
  muted: '#5b6b8c',
} as const;
