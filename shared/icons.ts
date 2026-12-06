// Icon names a habit or page can use. The web app maps each to a lucide icon.
export const ICON_NAMES = [
  'circle', 'droplet', 'glass-water', 'coffee', 'apple', 'salad', 'pill', 'heart-pulse',
  'dumbbell', 'bike', 'footprints', 'activity', 'flame', 'mountain', 'waves', 'leaf',
  'book-open', 'pen-line', 'brain', 'graduation-cap', 'languages', 'code', 'music', 'palette',
  'moon', 'sun', 'sunrise', 'bed', 'bath', 'sparkles', 'smile', 'wind',
  'phone-off', 'timer', 'target', 'check-circle', 'piggy-bank', 'wallet', 'home', 'users',
  'briefcase', 'calendar', 'star', 'zap', 'cigarette-off', 'wine-off', 'sprout', 'camera',
] as const;

export type IconName = (typeof ICON_NAMES)[number];

export function isIconName(s: unknown): s is IconName {
  return typeof s === 'string' && (ICON_NAMES as readonly string[]).includes(s);
}
