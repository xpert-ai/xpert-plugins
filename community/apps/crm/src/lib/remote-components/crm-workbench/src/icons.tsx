import {
  Banknote,
  Building2,
  Calendar,
  Check,
  ChevronDown,
  FileText,
  Hash,
  Home,
  LayoutGrid,
  Link,
  List,
  Mail,
  MessageSquare,
  MessageSquarePlus,
  MoreHorizontal,
  Pencil,
  Phone,
  Plus,
  RefreshCw,
  Save,
  Search,
  Square,
  Table2,
  Target,
  UserRound,
  Workflow,
  X,
  type RoundedIcon,
} from "@xpert-ai/plugin-shadcn-ui";
declare const React: typeof import("react");

const icons = new Map<string, RoundedIcon>([
  ["home", Home],
  ["message", MessageSquare],
  ["message-plus", MessageSquarePlus],
  ["building", Building2],
  ["person", UserRound],
  ["target", Target],
  ["check", Check],
  ["note", FileText],
  ["grid", LayoutGrid],
  ["workflow", Workflow],
  ["search", Search],
  ["list", List],
  ["plus", Plus],
  ["refresh", RefreshCw],
  ["more", MoreHorizontal],
  ["chevron", ChevronDown],
  ["close", X],
  ["save", Save],
  ["edit", Pencil],
  ["table", Table2],
  ["link", Link],
  ["mail", Mail],
  ["phone", Phone],
  ["calendar", Calendar],
  ["money", Banknote],
  ["hash", Hash],
]);

export function Icon({ name }: { name: string }) {
  const Glyph = icons.get(name) ?? Square;
  return (
    <Glyph
      className="crm20-icon"
      size={16}
      aria-hidden="true"
      focusable="false"
    />
  );
}
