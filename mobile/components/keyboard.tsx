import type { ReactNode } from 'react';
import type { ScrollViewProps } from 'react-native';
import { KeyboardAwareScrollView, KeyboardProvider } from 'react-native-keyboard-controller';

/**
 * En Android moderno la app se dibuja detrás del teclado (edge-to-edge) y la pantalla no se
 * encoge sola. KeyboardProvider + KeyboardAwareScrollView desplazan el contenido hasta el campo
 * activo y permiten seguir haciendo scroll con el teclado abierto.
 */
export function KeyboardRoot({ children }: { children: ReactNode }) {
  return <KeyboardProvider>{children}</KeyboardProvider>;
}

export function KeyboardScroll(props: ScrollViewProps & { children: ReactNode }) {
  return <KeyboardAwareScrollView bottomOffset={24} extraKeyboardSpace={16} {...props} />;
}
