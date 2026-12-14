import { useId, type ReactNode } from 'react';
import { Image, Platform, StyleSheet, View, useWindowDimensions, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { themeMode } from './theme';

/** Los dos azules del degradado de la marca (del marino del icono al azul del calendario). */
export function brandColors(): [string, string] {
  return themeMode() === 'dark' ? ['#101a3f', '#2a4fc4'] : ['#0a1a4f', '#1a5cf6'];
}

/**
 * Caja con el degradado de la marca y dos círculos de luz de adorno. En la web
 * es CSS; en el móvil, un dibujo (react-native-svg) detrás del contenido.
 */
export function GradientBox({ style, children, circles = true }: { style?: StyleProp<ViewStyle>; children?: ReactNode; circles?: boolean }) {
  const id = useId().replace(/:/g, '');
  const [from, to] = brandColors();
  const web = Platform.OS === 'web'
    ? ({ backgroundImage: `linear-gradient(135deg, ${from} 0%, ${to} 100%)` } as unknown as ViewStyle)
    : null;
  return (
    <View style={[decor.box, { backgroundColor: from }, web, style]}>
      <Svg style={StyleSheet.absoluteFill} width="100%" height="100%" preserveAspectRatio="none" pointerEvents="none">
        {Platform.OS !== 'web' && (
          <>
            <Defs>
              <LinearGradient id={`g${id}`} x1="0" y1="0" x2="1" y2="1">
                <Stop offset="0" stopColor={from} />
                <Stop offset="1" stopColor={to} />
              </LinearGradient>
            </Defs>
            <Rect x="0" y="0" width="100%" height="100%" fill={`url(#g${id})`} />
          </>
        )}
      </Svg>
      {circles && (
        <Svg style={StyleSheet.absoluteFill} width="100%" height="100%" pointerEvents="none">
          <Circle cx="92%" cy="8%" r="90" fill="#fff" opacity={0.07} />
          <Circle cx="100%" cy="70%" r="60" fill="#ff7a00" opacity={0.18} />
          <Circle cx="4%" cy="100%" r="70" fill="#fff" opacity={0.05} />
        </Svg>
      )}
      {children}
    </View>
  );
}

/** Colores de muestra de los turnos (mañana, tarde, noche, libre, vacaciones). */
const CHIPS = ['#4f8cff', '#ff9f43', '#7b61ff', 'rgba(255,255,255,0.18)', '#2ecc71'];
/** Una semana tipo de un ciclo, para el dibujo de cuadrante. */
const WEEKS = [
  [0, 0, 1, 1, 2, 3, 3],
  [2, 3, 0, 0, 1, 1, 2],
  [3, 3, 4, 4, 4, 0, 0],
  [1, 1, 2, 2, 3, 3, 0],
];

/** Los lectores de pantalla se saltan los adornos (en la web no hace falta: el dibujo no tiene texto). */
const hidden = Platform.OS === 'web' ? {} : { accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' as const };

/** Dibujo de un cuadrante con casillas de colores, de adorno. */
export function RosterArt({ cell = 18, gap = 6, opacity = 1 }: { cell?: number; gap?: number; opacity?: number }) {
  const width = 7 * cell + 6 * gap;
  const height = WEEKS.length * cell + (WEEKS.length - 1) * gap;
  return (
    <Svg width={width} height={height} opacity={opacity} {...hidden}>
      {WEEKS.flatMap((week, r) => week.map((c, d) => (
        <Rect key={`${r}-${d}`} x={d * (cell + gap)} y={r * (cell + gap)} width={cell} height={cell} rx={cell / 4} fill={CHIPS[c]} />
      )))}
    </Svg>
  );
}

const decor = StyleSheet.create({
  box: { overflow: 'hidden', position: 'relative' },
});

/**
 * Fondo de las pantallas: un degradado azul muy suave arriba y el logo de la
 * app, grande y casi transparente, abajo a la derecha. Va quieto detrás del
 * contenido (no se desplaza) y no recibe toques.
 */
export function PageBackground() {
  const { width, height } = useWindowDimensions();
  const dark = themeMode() === 'dark';
  const id = useId().replace(/:/g, '');
  const top = dark ? '#1a2550' : '#dfe8ff';
  const size = Math.min(Math.max(width, height) * 0.62, 560);
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none" {...hidden}>
      {Platform.OS === 'web' ? (
        <View style={[StyleSheet.absoluteFill, { backgroundImage: `linear-gradient(180deg, ${top} 0%, transparent 55%)` } as unknown as ViewStyle]} />
      ) : (
        <Svg style={StyleSheet.absoluteFill} width="100%" height="100%">
          <Defs>
            <LinearGradient id={`p${id}`} x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={top} stopOpacity={1} />
              <Stop offset="0.55" stopColor={top} stopOpacity={0} />
            </LinearGradient>
          </Defs>
          <Rect x="0" y="0" width="100%" height="100%" fill={`url(#p${id})`} />
        </Svg>
      )}
      <Image
        source={require('../assets/logo-watermark.png')}
        style={{ position: 'absolute', width: size, height: size, right: -size * 0.18, bottom: -size * 0.12,
          opacity: dark ? 0.08 : 0.11, transform: [{ rotate: '-12deg' }] }}
      />
    </View>
  );
}
