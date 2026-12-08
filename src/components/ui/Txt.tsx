import { Text, type TextProps, type TextStyle } from 'react-native';
import { type as typeScale, useTheme, type ThemeColors, type TypeVariant } from '@/theme';

export interface TxtProps extends TextProps {
  variant?: TypeVariant;
  color?: keyof ThemeColors | string;
  weight?: TextStyle['fontWeight'];
  align?: TextStyle['textAlign'];
  /** tabular digits so numbers don't jitter while changing */
  tabular?: boolean;
}

export function Txt({ variant = 'body', color = 'text', weight, align, tabular, style, ...rest }: TxtProps) {
  const theme = useTheme();
  const resolved = (theme as unknown as Record<string, string>)[color] ?? color;
  return (
    <Text
      {...rest}
      style={[
        typeScale[variant],
        { color: resolved, textAlign: align ?? 'auto' },
        weight ? { fontWeight: weight } : null,
        tabular ? { fontVariant: ['tabular-nums'] } : null,
        style,
      ]}
    />
  );
}
