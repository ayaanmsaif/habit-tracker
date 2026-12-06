import {
  Activity, Apple, Bath, Bed, BookOpen, Brain, Briefcase, Calendar, Camera, CigaretteOff, Circle, CircleCheck, Code,
  Coffee, Droplet, Dumbbell, EighthNotes, FaceSlightlySmiling, Flame, Footprints, GlassWater, GraduationCap, HeartPulse,
  House, Languages, Leaf, Moon, Mountain, Palette, PenLine, PersonCycling, PhoneOff, PiggyBank, Pill, Salad, Sparkles,
  Sprout, Star, Sun, Sunrise, Target, Timer, Users, Wallet, WavesHorizontal, Wind, WineOff, Zap,
  type LucideIcon,
} from 'lucide-react';
import type { IconName } from '../../shared/icons.ts';

export const ICONS: Record<IconName, LucideIcon> = {
  circle: Circle,
  droplet: Droplet,
  'glass-water': GlassWater,
  coffee: Coffee,
  apple: Apple,
  salad: Salad,
  pill: Pill,
  'heart-pulse': HeartPulse,
  dumbbell: Dumbbell,
  bike: PersonCycling,
  footprints: Footprints,
  activity: Activity,
  flame: Flame,
  mountain: Mountain,
  waves: WavesHorizontal,
  leaf: Leaf,
  'book-open': BookOpen,
  'pen-line': PenLine,
  brain: Brain,
  'graduation-cap': GraduationCap,
  languages: Languages,
  code: Code,
  music: EighthNotes,
  palette: Palette,
  moon: Moon,
  sun: Sun,
  sunrise: Sunrise,
  bed: Bed,
  bath: Bath,
  sparkles: Sparkles,
  smile: FaceSlightlySmiling,
  wind: Wind,
  'phone-off': PhoneOff,
  timer: Timer,
  target: Target,
  'check-circle': CircleCheck,
  'piggy-bank': PiggyBank,
  wallet: Wallet,
  home: House,
  users: Users,
  briefcase: Briefcase,
  calendar: Calendar,
  star: Star,
  zap: Zap,
  'cigarette-off': CigaretteOff,
  'wine-off': WineOff,
  sprout: Sprout,
  camera: Camera,
};

export function Icon({ name, ...props }: { name: string | null | undefined } & React.ComponentProps<LucideIcon>) {
  const C = (name && ICONS[name as IconName]) || Circle;
  return <C {...props} />;
}

export const hue = (color: string) => `var(--c-${color})`;
