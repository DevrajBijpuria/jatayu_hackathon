import {
  ClipboardCheck,
  FileText,
  GitCompareArrows,
  LayoutDashboard,
  MessageSquareText,
  PlugZap,
  Users,
  type LucideIcon,
} from "lucide-react";

export type NavKey = "overview" | "ask" | "conflicts" | "circulars" | "review" | "connectors" | "users";

export const NAV_ITEMS: { href: string; key: NavKey; Icon: LucideIcon; admin?: boolean; badge?: "conflicts" | "review" }[] = [
  { href: "/", key: "overview", Icon: LayoutDashboard },
  { href: "/ask", key: "ask", Icon: MessageSquareText },
  { href: "/conflicts", key: "conflicts", Icon: GitCompareArrows, badge: "conflicts" },
  { href: "/documents", key: "circulars", Icon: FileText },
  { href: "/review", key: "review", Icon: ClipboardCheck, admin: true, badge: "review" },
  { href: "/connectors", key: "connectors", Icon: PlugZap, admin: true },
  { href: "/users", key: "users", Icon: Users, admin: true },
];
