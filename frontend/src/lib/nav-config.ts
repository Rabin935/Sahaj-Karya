import {
  LayoutDashboard,
  Users,
  UserCircle,
  Banknote,
  CalendarClock,
  ListChecks,
  Clock,
  Star,
  ShieldAlert,
  FileText,
  Building2,
  UserCog,
  ScrollText,
  type LucideIcon,
} from "lucide-react";
import type { Role } from "./api/types";

export interface NavItem {
  label: string;
  href: string;
  icon: LucideIcon;
  roles: Role[];
}

const ALL_ROLES: Role[] = ["employee", "manager", "hr_staff", "admin"];

export const NAV_ITEMS: NavItem[] = [
  { label: "Dashboard", href: "/dashboard", icon: LayoutDashboard, roles: ALL_ROLES },
  { label: "My Profile", href: "/profile", icon: UserCircle, roles: ALL_ROLES },
  { label: "Employees", href: "/employees", icon: Users, roles: ["manager", "hr_staff", "admin"] },
  { label: "Payroll", href: "/payroll", icon: Banknote, roles: ALL_ROLES },
  { label: "Leave", href: "/leave", icon: CalendarClock, roles: ALL_ROLES },
  { label: "Tasks", href: "/tasks", icon: ListChecks, roles: ALL_ROLES },
  { label: "Attendance", href: "/attendance", icon: Clock, roles: ALL_ROLES },
  { label: "Performance Reviews", href: "/reviews", icon: Star, roles: ALL_ROLES },
  { label: "Disciplinary Cases", href: "/disciplinary", icon: ShieldAlert, roles: ["hr_staff", "admin"] },
  { label: "Documents", href: "/documents", icon: FileText, roles: ALL_ROLES },
  { label: "Sectors", href: "/sectors", icon: Building2, roles: ["admin"] },
  { label: "Users & Roles", href: "/admin/users", icon: UserCog, roles: ["admin"] },
  { label: "Audit Logs", href: "/admin/audit-logs", icon: ScrollText, roles: ["admin"] },
];

export const ROLE_LABELS: Record<Role, string> = {
  employee: "Employee",
  manager: "Manager",
  hr_staff: "HR Staff",
  admin: "Admin",
};
