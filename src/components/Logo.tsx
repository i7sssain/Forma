import Svg, { Circle, Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';

/**
 * Forma mark: an open "progress ring" (nutrition) wrapped around a rising bar (strength),
 * on an ember gradient tile. The same geometry is used for the app icon (assets/icon.svg).
 */
export function LogoMark({ size = 72 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 1024 1024">
      <Defs>
        <LinearGradient id="g" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor="#FF7A45" />
          <Stop offset="1" stopColor="#E23B22" />
        </LinearGradient>
      </Defs>
      <Rect width="1024" height="1024" rx="228" fill="url(#g)" />
      <Path d="M512 232 A280 280 0 1 1 260.6 388.6" stroke="#FFFFFF" strokeWidth="92" strokeLinecap="round" fill="none" />
      <Rect x="466" y="402" width="92" height="300" rx="46" fill="#FFFFFF" />
      <Circle cx="512" cy="232" r="0" fill="#FFFFFF" />
    </Svg>
  );
}
