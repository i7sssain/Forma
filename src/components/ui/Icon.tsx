import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import { type ColorValue, View } from 'react-native';
import { isRTL } from '@/i18n';
import { useTheme } from '@/theme';

/** App icon names → SF Symbol (iOS) and Material Symbol (web previews). */
const ICONS = {
  today: ['sun.max.fill', 'wb_sunny'],
  food: ['fork.knife', 'restaurant'],
  workouts: ['dumbbell.fill', 'fitness_center'],
  progress: ['chart.line.uptrend.xyaxis', 'show_chart'],
  profile: ['person.crop.circle.fill', 'account_circle'],
  plus: ['plus', 'add'],
  minus: ['minus', 'remove'],
  chevronForward: ['chevron.right', 'chevron_right'],
  chevronBack: ['chevron.left', 'chevron_left'],
  chevronDown: ['chevron.down', 'expand_more'],
  barcode: ['barcode.viewfinder', 'barcode_scanner'],
  search: ['magnifyingglass', 'search'],
  water: ['drop.fill', 'water_drop'],
  flame: ['flame.fill', 'local_fire_department'],
  steps: ['figure.walk', 'directions_walk'],
  star: ['star', 'star'],
  starFill: ['star.fill', 'star'],
  trash: ['trash', 'delete'],
  edit: ['pencil', 'edit'],
  copy: ['doc.on.doc', 'content_copy'],
  move: ['arrow.right.arrow.left', 'swap_horiz'],
  clock: ['clock', 'schedule'],
  timer: ['timer', 'timer'],
  check: ['checkmark', 'check'],
  close: ['xmark', 'close'],
  more: ['ellipsis', 'more_horiz'],
  photo: ['photo', 'photo'],
  camera: ['camera.fill', 'photo_camera'],
  scale: ['scalemass.fill', 'monitor_weight'],
  ruler: ['ruler', 'straighten'],
  heart: ['heart.fill', 'favorite'],
  bell: ['bell.fill', 'notifications'],
  globe: ['globe', 'language'],
  moon: ['moon.fill', 'dark_mode'],
  share: ['square.and.arrow.up', 'ios_share'],
  shield: ['lock.shield.fill', 'shield'],
  person: ['person.fill', 'person'],
  target: ['target', 'target'],
  trophy: ['trophy.fill', 'emoji_events'],
  list: ['list.bullet', 'list'],
  reorder: ['arrow.up.arrow.down', 'swap_vert'],
  bolt: ['bolt.fill', 'bolt'],
  refresh: ['arrow.clockwise', 'refresh'],
  calendar: ['calendar', 'calendar_today'],
  info: ['info.circle', 'info'],
  warning: ['exclamationmark.triangle.fill', 'warning'],
  verified: ['checkmark.seal.fill', 'verified'],
  cloud: ['icloud.fill', 'cloud'],
  book: ['book.fill', 'menu_book'],
  grid: ['square.grid.2x2.fill', 'grid_view'],
  play: ['play.fill', 'play_arrow'],
  stop: ['stop.fill', 'stop'],
  sync: ['arrow.triangle.2.circlepath', 'sync'],
  history: ['clock.arrow.circlepath', 'history'],
  link: ['link', 'link'],
  units: ['ruler.fill', 'square_foot'],
  person2: ['person.2.fill', 'group'],
  chart: ['chart.bar.fill', 'bar_chart'],
  recipe: ['frying.pan.fill', 'skillet'],
  meal: ['takeoutbag.and.cup.and.straw.fill', 'lunch_dining'],
  logout: ['rectangle.portrait.and.arrow.right', 'logout'],
  download: ['square.and.arrow.down', 'download'],
  superset: ['link.circle.fill', 'link'],
  note: ['note.text', 'sticky_note_2'],
  sparkles: ['sparkles', 'auto_awesome'],
  paste: ['doc.on.clipboard', 'content_paste'],
  circle: ['circle', 'radio_button_unchecked'],
  checkCircle: ['checkmark.circle.fill', 'check_circle'],
  mic: ['mic.fill', 'mic'],
  repeat: ['arrow.clockwise', 'replay'],
} as const;

export type IconName = keyof typeof ICONS;

const DIRECTIONAL: IconName[] = ['chevronForward', 'chevronBack'];

export function Icon({ name, size = 20, color, weight }: { name: IconName; size?: number; color?: ColorValue; weight?: SymbolViewProps['weight'] }) {
  const theme = useTheme();
  const [ios, web] = ICONS[name];
  const flip = isRTL() && DIRECTIONAL.includes(name);
  return (
    <View style={flip ? { transform: [{ scaleX: -1 }] } : undefined}>
      <SymbolView
        name={{ ios, android: web, web } as SymbolViewProps['name']}
        size={size}
        tintColor={color ?? theme.text}
        weight={weight}
        resizeMode="scaleAspectFit"
        fallback={<View style={{ width: size, height: size }} />}
      />
    </View>
  );
}
