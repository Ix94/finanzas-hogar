import type { ReactNode } from 'react';
import { ScrollView, type ScrollViewProps } from 'react-native';

/** En la web el navegador ya se encarga del teclado. */
export function KeyboardRoot({ children }: { children: ReactNode }) {
  return <>{children}</>;
}

export function KeyboardScroll(props: ScrollViewProps & { children: ReactNode }) {
  return <ScrollView {...props} />;
}
