import { useRef, type ReactNode } from 'react';
import { PanResponder, View } from 'react-native';

/**
 * Deslizar el dedo a la izquierda o a la derecha (C6): pasa al periodo
 * siguiente o al anterior, como las flechas. Solo cuenta un gesto claramente
 * horizontal, para no estorbar al desplazamiento hacia arriba y abajo.
 * La pantalla que lo usa debe dejar el «volver atrás» del iPhone solo en el
 * borde (fullScreenGestureEnabled: false): en iOS 26 funciona desde cualquier
 * punto y se adelanta a la app.
 */
export function Swipe({ onNext, onPrevious, children }: { onNext: () => void; onPrevious: () => void; children: ReactNode }) {
  const actions = useRef({ onNext, onPrevious });
  actions.current = { onNext, onPrevious };
  const horizontal = (dx: number, dy: number) => Math.abs(dx) > 24 && Math.abs(dx) > Math.abs(dy) * 2;
  const responder = useRef(PanResponder.create({
    onMoveShouldSetPanResponderCapture: (_, g) => horizontal(g.dx, g.dy),
    onPanResponderTerminationRequest: () => false,
    onPanResponderRelease: (_, g) => {
      if (Math.abs(g.dx) < 50 || !horizontal(g.dx, g.dy)) return;
      if (g.dx < 0) actions.current.onNext();
      else actions.current.onPrevious();
    },
  })).current;
  return <View {...responder.panHandlers}>{children}</View>;
}
