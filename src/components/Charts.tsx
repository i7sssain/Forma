import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { BarChart, LineChart } from 'react-native-gifted-charts';

import { Txt } from '@/components/ui';
import { shortDate } from '@/i18n';
import { spacing, useTheme } from '@/theme';

export interface SeriesPoint {
  date: string; // YYYY-MM-DD
  value: number;
}

/** Picks evenly spaced indexes to label so the x-axis never crowds. */
function labelEvery(n: number, maxLabels = 5) {
  return Math.max(1, Math.ceil(n / maxLabels));
}

function bounds(values: number[], padRatio = 0.1) {
  const min = Math.min(...values);
  const max = Math.max(...values);
  const pad = Math.max((max - min) * padRatio, Math.abs(max) * 0.01, 0.5);
  return { min: min - pad, max: max + pad };
}

/**
 * Line chart for a time series of real user data. Touch and drag to inspect values.
 * `secondary` is drawn as a second line (e.g. 7-day trend over raw weigh-ins).
 */
export function TrendChart({
  data, secondary, color, secondaryColor, format, height = 180, testID, emptyLabel, area = true,
}: {
  data: SeriesPoint[];
  secondary?: SeriesPoint[];
  color: string;
  secondaryColor?: string;
  format: (v: number) => string;
  height?: number;
  testID?: string;
  emptyLabel?: string;
  area?: boolean;
}) {
  const theme = useTheme();
  const { t } = useTranslation();
  const [width, setWidth] = useState(0);
  if (data.length < 2) {
    return (
      <View testID={testID} onLayout={(e) => setWidth(e.nativeEvent.layout.width)} style={{ height, alignItems: 'center', justifyContent: 'center' }}>
        <Txt variant="footnote" color="textTertiary" align="center">{emptyLabel ?? t('charts.notEnoughData')}</Txt>
      </View>
    );
  }
  // Align the secondary series to the primary's dates so both lines share the x-axis.
  const secByDate = new Map((secondary ?? []).map((p) => [p.date, p.value]));
  const all = [...data.map((p) => p.value), ...(secondary ?? []).map((p) => p.value)];
  const { min, max } = bounds(all);
  const offset = Math.floor(min);
  const every = labelEvery(data.length);
  const yLabelWidth = 40;
  const plotWidth = Math.max(0, width - yLabelWidth - 24);
  const spacingX = data.length > 1 ? plotWidth / (data.length - 1) : plotWidth;
  const toItem = (p: SeriesPoint, i: number) => ({
    value: p.value - offset,
    label: i % every === 0 || i === data.length - 1 ? shortDate(p.date).replace(/^\S+,?\s/, '') : '',
    date: p.date,
    raw: p.value,
  });
  const items = data.map(toItem);
  const items2 = secondary ? data.map((p, i) => ({ ...toItem({ date: p.date, value: secByDate.get(p.date) ?? p.value }, i), label: '' })) : undefined;
  const sections = 4;
  const step = Math.max((max - offset) / sections, 0.0001);

  return (
    <View testID={testID} onLayout={(e) => setWidth(e.nativeEvent.layout.width)} style={{ minHeight: height + 30 }}>
      {width > 0 ? (
        <LineChart
          data={items}
          data2={items2}
          height={height}
          width={plotWidth}
          spacing={spacingX}
          initialSpacing={4}
          endSpacing={4}
          color1={color}
          color2={secondaryColor ?? theme.textSecondary}
          thickness1={secondary ? 1.5 : 2.5}
          thickness2={2.5}
          hideDataPoints1={data.length > 40}
          dataPointsColor1={color}
          dataPointsRadius1={2.5}
          hideDataPoints2
          curved={!secondary}
          areaChart={area && !secondary}
          startFillColor1={color}
          endFillColor1={color}
          startOpacity1={0.25}
          endOpacity1={0.02}
          maxValue={max - offset}
          noOfSections={sections}
          stepValue={step}
          yAxisOffset={0}
          formatYLabel={(l: string) => format(Number(l) + offset)}
          yAxisLabelWidth={yLabelWidth}
          yAxisTextStyle={{ color: theme.textTertiary, fontSize: 10 }}
          xAxisLabelTextStyle={{ color: theme.textTertiary, fontSize: 10, width: 60, marginLeft: -20 }}
          rulesColor={theme.separator}
          rulesType="solid"
          xAxisColor={theme.separator}
          yAxisColor="transparent"
          disableScroll
          adjustToWidth
          pointerConfig={{
            pointerStripColor: theme.textTertiary,
            pointerStripWidth: 1,
            pointerColor: color,
            radius: 5,
            pointerLabelWidth: 120,
            pointerLabelHeight: 44,
            activatePointersOnLongPress: false,
            autoAdjustPointerLabelPosition: true,
            pointerLabelComponent: (pts: { date?: string; raw?: number }[]) => {
              const p = pts[0];
              const s = pts[1];
              if (!p?.date) return null;
              return (
                <View style={{ backgroundColor: theme.surfaceElevated, borderRadius: 8, padding: 6, borderWidth: 0.5, borderColor: theme.border }}>
                  <Txt variant="caption2" color="textSecondary">{shortDate(p.date)}</Txt>
                  <Txt variant="caption" weight="700" tabular>{format(p.raw ?? 0)}{s?.raw != null && secondary ? ` · ${t('charts.trend')} ${format(s.raw)}` : ''}</Txt>
                </View>
              );
            },
          }}
        />
      ) : null}
    </View>
  );
}

/** Bar chart for daily/weekly totals, with an optional target line. */
export function Bars({
  data, color, format, target, height = 160, testID, colorFor,
}: {
  data: SeriesPoint[];
  color: string;
  format: (v: number) => string;
  target?: number | null;
  height?: number;
  testID?: string;
  colorFor?: (p: SeriesPoint) => string;
}) {
  const theme = useTheme();
  const { t } = useTranslation();
  const [width, setWidth] = useState(0);
  const [selected, setSelected] = useState<number | null>(null);
  if (!data.length || data.every((d) => !d.value)) {
    return (
      <View testID={testID} onLayout={(e) => setWidth(e.nativeEvent.layout.width)} style={{ height, alignItems: 'center', justifyContent: 'center' }}>
        <Txt variant="footnote" color="textTertiary">{t('charts.noData')}</Txt>
      </View>
    );
  }
  const max = Math.max(...data.map((d) => d.value), target ?? 0) * 1.1 || 1;
  const yLabelWidth = 40;
  const plotWidth = Math.max(0, width - yLabelWidth - 16);
  const slot = plotWidth / data.length;
  const barWidth = Math.max(2, Math.min(28, slot * 0.65));
  const every = labelEvery(data.length, 6);
  const sel = selected != null ? data[selected] : null;
  return (
    <View testID={testID} onLayout={(e) => setWidth(e.nativeEvent.layout.width)} style={{ minHeight: height + 50, gap: spacing.xs }}>
      <Txt variant="caption" color="textSecondary" tabular style={{ minHeight: 16 }}>
        {sel ? `${shortDate(sel.date)}: ${format(sel.value)}` : target ? t('charts.target', { value: format(target) }) : ' '}
      </Txt>
      {width > 0 ? (
        <BarChart
          data={data.map((d, i) => ({
            value: d.value,
            label: i % every === 0 ? shortDate(d.date).replace(/^\S+,?\s/, '') : '',
            frontColor: selected === i ? theme.text : colorFor ? colorFor(d) : color,
            onPress: () => setSelected(i === selected ? null : i),
          }))}
          height={height}
          width={plotWidth}
          barWidth={barWidth}
          spacing={Math.max(1, slot - barWidth)}
          initialSpacing={(slot - barWidth) / 2}
          barBorderRadius={Math.min(4, barWidth / 2)}
          maxValue={max}
          noOfSections={4}
          formatYLabel={(l: string) => format(Number(l))}
          yAxisLabelWidth={yLabelWidth}
          yAxisTextStyle={{ color: theme.textTertiary, fontSize: 10 }}
          xAxisLabelTextStyle={{ color: theme.textTertiary, fontSize: 10, width: 60, marginLeft: -20 }}
          rulesColor={theme.separator}
          rulesType="solid"
          xAxisColor={theme.separator}
          yAxisColor="transparent"
          disableScroll
          showReferenceLine1={!!target}
          referenceLine1Position={target ?? 0}
          referenceLine1Config={{ color: theme.textSecondary, dashWidth: 4, dashGap: 4, thickness: 1 }}
        />
      ) : null}
    </View>
  );
}
