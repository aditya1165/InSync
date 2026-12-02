// Lucide icons, bundled (A-11). Vocabulary icons are addressed by their vocabulary name (D7, DR4-5); a
// few layout icons (the `</>` mark, section and type icons) are decorative. Icons are always paired with
// text, so they are hidden from assistive technology.
import type { LucideIcon } from 'lucide-react';
import {
  Activity,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronsUpDown,
  ChevronUp,
  Circle,
  CircleAlert,
  CircleCheck,
  CircleHelp,
  CircleSlash,
  ClipboardList,
  CloudOff,
  CodeXml,
  FileSearch,
  GitMerge,
  History,
  Info,
  Lightbulb,
  Link2,
  Moon,
  ListChecks,
  LoaderCircle,
  Lock,
  MessageSquareText,
  MessagesSquare,
  Network,
  OctagonAlert,
  Sparkles,
  Sun,
  Ticket,
  Trash2,
  TriangleAlert,
  X,
} from 'lucide-react';
import type { Icon as VocabularyIcon } from '#shared/vocabulary.ts';

const VOCABULARY_ICONS: Record<VocabularyIcon, LucideIcon> = {
  history: History,
  'git-merge': GitMerge,
  'list-checks': ListChecks,
  network: Network,
  check: Check,
  x: X,
  'help-circle': CircleHelp,
  'circle-slash': CircleSlash,
  'arrow-right': ArrowRight,
  circle: Circle,
  'trash-2': Trash2,
  'alert-triangle': TriangleAlert,
  'alert-octagon': OctagonAlert,
  'alert-circle': CircleAlert,
  'check-circle': CircleCheck,
  'cloud-off': CloudOff,
  sparkles: Sparkles,
  info: Info,
  loader: LoaderCircle,
  lock: Lock,
};

const LAYOUT_ICONS = {
  'code-xml': CodeXml,
  evidence: FileSearch,
  why: Lightbulb,
  discussion: MessagesSquare,
  'next-actions': ClipboardList,
  impact: Activity,
  link: Link2,
  'chevron-down': ChevronDown,
  'chevron-up': ChevronUp,
  'chevrons-up-down': ChevronsUpDown,
  sun: Sun,
  moon: Moon,
  'my-work': Ticket,
  'team-activity': MessageSquareText,
} satisfies Record<string, LucideIcon>;
export type LayoutIcon = keyof typeof LAYOUT_ICONS;

export function Icon({ name, size = 16, spin = false }: { name: VocabularyIcon | LayoutIcon; size?: number; spin?: boolean }) {
  const Component = (VOCABULARY_ICONS as Record<string, LucideIcon>)[name] ?? (LAYOUT_ICONS as Record<string, LucideIcon>)[name];
  if (!Component) return null;
  return (
    <span data-icon={name} aria-hidden="true" style={{ display: 'inline-flex' }}>
      <Component size={size} strokeWidth={1.75} className={spin ? 'spin' : undefined} />
    </span>
  );
}
