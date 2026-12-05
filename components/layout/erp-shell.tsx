"use client";
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import type { ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  ArrowDownLeft,
  ArrowLeftRight,
  PackageSearch,
  PackagePlus,
  Boxes,
  Building2,
  Cable,
  Calculator,
  BarChart3,
  CalendarDays,
  Clock3,
  MapPin,
  ScanFace,
  ChevronDown,
  ClipboardList,
  Wallet,
  ClipboardCheck,
  Factory,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Network,
  Search,
  ShieldCheck,
  Settings2,
  ShoppingCart,
  Sun,
  Users,
  UserCheck,
  Warehouse,
  X,
  Zap,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useThemeStore } from "@/stores/theme.store";
import { useUIStore } from "@/stores/ui.store";
import NotificationBell from "@/components/notifications/notification-bell";
import ScheduleNotificationBell from "@/components/orders/schedule-notification-bell";
interface ErpShellProps {
  children: ReactNode;
}
interface CurrentUser {
  id: string;
  username: string;
  fullName: string;
  email?: string | null;
}
interface NavItem {
  title: string;
  href: string;
  icon: LucideIcon;
  permission?: string | readonly string[];
  requiredPermissions?: readonly string[];
  requiredGlobalPermissions?: readonly string[];
  anyGlobalPermissions?: readonly string[];
  group?: ProductionGroupId | WarehouseGroupId | SalesGroupId;
}
/**
* * Tailwind theme handling:*
* **
* * The existing project uses:*
* * document.documentElement.dataset.theme = theme*
* **
* * All colors below use Tailwind's group-data variant*
* * instead of relying on Tailwind's darkMode configuration.*
* */
/* Navigation Configuration */
const mainNavigation: NavItem[] = [
  { title: "داشبورد", href: "/dashboard", icon: LayoutDashboard, permission: "dashboard.dashboard.view" },
  { title: "نامه‌نگاری سازمانی و کارتابل", href: "/correspondence", icon: ClipboardList },
  { title: "وظایف و دستورات مدیریتی", href: "/tasks", icon: ClipboardCheck, permission: "correspondence.task.view" },
  { title: "ثبت ورود و خروج", href: "/attendance/mobile", icon: ScanFace, permission: "attendance.attendance.create" },
  { title: "ترددهای من", href: "/attendance/my", icon: Clock3 },
  { title: "شیفت‌های استثنایی من", href: "/attendance/exceptional-shifts", icon: CalendarDays },
  { title: "درخواست و مانده مرخصی من", href: "/attendance/leave", icon: CalendarDays },
  { title: "کارتابل تأیید مرخصی", href: "/attendance/leave/reviews", icon: ClipboardCheck },
];
const hrNavigation: NavItem[] = [
  { title: "نظارت بر مکاتبات", href: "/correspondence/oversight", icon: ClipboardList, requiredGlobalPermissions: ["correspondence.oversight.view"] },
  { title: "داشبورد حضور و غیاب", href: "/hr/attendance", icon: Clock3, permission: "attendance.attendance.view" },
  { title: "کارکرد ماهانه", href: "/hr/attendance/monthly", icon: CalendarDays, permission: "attendance.attendance.view" },
  { title: "بررسی اصلاحات تردد", href: "/hr/attendance/corrections", icon: ClipboardCheck, permission: "attendance.attendance.update" },
  { title: "مانده و افتتاحیه مرخصی", href: "/hr/leave", icon: CalendarDays, permission: "attendance.attendance.view" },
  { title: "نظارت و بررسی مرخصی", href: "/hr/leave/requests", icon: ClipboardCheck, permission: "attendance.attendance.view" },
  { title: "مدیریت شیفت و برنامه هفتگی", href: "/hr/shifts", icon: Clock3, permission: "attendance.shift.view" },
  { title: "مدیریت تقویم تعطیلات", href: "/hr/holidays", icon: CalendarDays, permission: "attendance.attendance.view" },
  { title: "تأیید پرونده‌های استخدامی", href: "/hr/recruitment", icon: UserCheck, permission: ["hr.recruitment.view", "hr.recruitment.initial.review.hr", "hr.recruitment.documents.review.hr"] },
  { title: "مدیریت بیومتریک پرسنل", href: "/hr/personnel/biometrics", icon: ScanFace, requiredGlobalPermissions: ["hr.personnel.view", "hr.personnel.update"] },
  { title: "فهرست کارکنان", href: "/hr/personnel", icon: Users, permission: "hr.personnel.view" },
  { title: "کارکنان فعلی", href: "/hr/personnel/current", icon: UserCheck, permission: "hr.personnel.view" },
  { title: "کارکنان سابق", href: "/hr/personnel/former", icon: Users, permission: "hr.personnel.view" },
];
const organizationNavigation: NavItem[] = [
  { title: "محدوده مکانی حضور و غیاب", href: "/organization/attendance-locations", icon: MapPin, requiredGlobalPermissions: ["organization.locations.manage"] },
  {
    title: "چارت سازمانی",
    href: "/organization",
    icon: Network,
    permission: "organization.chart.view",
  },
];
type ProductionGroupId = "planning" | "operations" | "quality" | "equipment";
const productionGroups: { id: ProductionGroupId; title: string; icon: LucideIcon }[] = [
  { id: "planning", title: "سفارش و برنامه‌ریزی", icon: CalendarDays },
  { id: "operations", title: "اجرای تولید و گردش پک", icon: Factory },
  { id: "quality", title: "کیفیت و راندمان", icon: BarChart3 },
  { id: "equipment", title: "اطلاعات پایه و تجهیزات", icon: Settings2 },
];
const productionNavigation: NavItem[] = [
  { title: "نمای کلی تولید", href: "/production", icon: Factory, permission: "production.work_order.view" },
  { title: "درخواست‌های تولید مازاد", href: "/production/stock-requests", group: "planning", icon: ClipboardList, requiredGlobalPermissions: ["production.work_order.view", "production.stock_production_request.view", "items.items.view"] },
  { title: "درخواست‌های فنی محصول", href: "/production/product-requests", group: "planning", icon: ClipboardList, requiredGlobalPermissions: ["production.work_order.view", "production.product_request.view", "items.items.view"] },
  { title: "سفارش‌ها و تأیید تولید", href: "/production/incoming-orders", group: "planning", icon: ClipboardCheck, requiredGlobalPermissions: ["production.work_order.view", "production.sales_review.view"] },
  { title: "کالاها و ساختار BOM", href: "/items", group: "equipment", icon: Cable, permission: "items.items.view" },
  {
    title: "بررسی نیاز مواد (MRP)",
    href: "/production/mrp", group: "planning",
    icon: ClipboardCheck,
    requiredPermissions: ["items.items.view", "production.work_order.view", "warehouse.stock.view"],
  },
  { title: "دستگاه‌های تولید", href: "/production/machines", group: "equipment", icon: Factory, permission: "production.work_order.view" },
  { title: "جلسه شیفت و تخصیص دستگاه", href: "/production/shifts", group: "planning", icon: Users, permission: "production.work_order.view" },
  { title: "مسیر ساخت و ایستگاه‌ها", href: "/production/routings", group: "equipment", icon: ClipboardList, permission: "production.work_order.view" },
  { title: "اسکن QR پک (اپراتور)", href: "/production/stations/scan", group: "operations", icon: ClipboardCheck, permission: "production.work_order.view" },
  { title: "گردش پک و اسکن QR", href: "/production/stations", group: "operations", icon: ClipboardCheck, requiredGlobalPermissions: ["production.work_order.view"] },
  { title: "مصرف و ضایعات ایستگاه‌ها", href: "/production/consumption", group: "operations", icon: ClipboardCheck, permission: "production.work_order.view" },
  { title: "تحلیل کیفیت و علت ضایعات", href: "/production/quality", icon: ShieldCheck, group: "quality", permission: "production.work_order.view" },
  { title: "داشبورد پایش تولید", href: "/production/overview", group: "quality", icon: BarChart3, permission: "production.work_order.view" },
  { title: "ظرفیت ساعتی دستگاه", href: "/production/standards", group: "equipment", icon: Calculator, permission: "production.work_order.view" },
  { title: "برگشت مانده مواد به انبار", href: "/production/returns", group: "operations", icon: ArrowLeftRight, permission: "production.work_order.view" },
  { title: "تخصیص هوشمند اپراتور و دستگاه", href: "/production/shifts/planning", group: "planning", icon: Users, requiredGlobalPermissions: ["production.work_order.view"] },
  { title: "کنترل کیفیت مستقل تولید", href: "/production/inspections", group: "quality", icon: ShieldCheck, requiredGlobalPermissions: ["production.work_order.view"], anyGlobalPermissions: ["production.quality.plan.approve", "production.quality.approve"] },
  { title: "مغایرت مواد و BOM", href: "/production/material-variance", group: "quality", icon: ClipboardCheck, requiredGlobalPermissions: ["production.work_order.view", "warehouse.stock.view", "items.items.view"] },
  { title: "اهداف روزانه تولید", href: "/production/daily-targets", group: "quality", icon: BarChart3, requiredGlobalPermissions: ["production.work_order.view", "production.performance.target.view"] },
  { title: "راندمان هدف روزانه", href: "/production/daily-performance", group: "quality", icon: BarChart3, requiredGlobalPermissions: ["production.work_order.view", "production.performance.target.view", "production.performance.view"] },
  { title: "راندمان اپراتورها", href: "/production/operator-performance", group: "quality", icon: BarChart3, requiredGlobalPermissions: ["production.work_order.view", "production.performance.view"] },
  { title: "تحویل محصول نهایی به انبار", href: "/production/finished-receipts", group: "operations", icon: PackagePlus, requiredGlobalPermissions: ["production.work_order.view", "warehouse.stock.view", "items.items.view"], anyGlobalPermissions: ["production.finished_receipt.request", "production.finished_receipt.receive", "production.finished_receipt.quality"] },
  { title: "مرکز یکپارچه برنامه‌ریزی (SIPE)", href: "/production/aps/center", group: "planning", icon: BarChart3, requiredGlobalPermissions: ["production.work_order.view"] },
  { title: "برنامه‌ریزی و نسخه مصوب (APS) / اعتبار منابع", href: "/production/aps", group: "planning", icon: CalendarDays, requiredGlobalPermissions: ["production.work_order.view", "production.aps.view"] },
  { title: "تعمیرات و نگهداری (CMMS)", href: "/production/maintenance", group: "equipment", icon: Settings2, requiredGlobalPermissions: ["production.work_order.view", "production.maintenance.view"] },
  { title: "اتصال و پایش دستگاه‌های صنعتی", href: "/production/device-telemetry", group: "equipment", icon: Network, requiredGlobalPermissions: ["production.work_order.view", "production.telemetry.view"] },
];
type SalesGroupId = "commercial" | "crm" | "product-supply";
const salesGroups: { id: SalesGroupId; title: string; icon: LucideIcon }[] = [
  { id: "commercial", title: "فروش و اسناد", icon: ClipboardList },
  { id: "crm", title: "ارتباط با مشتری", icon: Users },
  { id: "product-supply", title: "محصول و تأمین", icon: PackageSearch },
];
const salesNavigation: NavItem[] = [
  { title: "نمای کلی فروش", href: "/sales", icon: ShoppingCart, permission: "sales.sales_order.view" },
  { title: "پیش‌فاکتورها", href: "/sales/quotations", group: "commercial", icon: ClipboardList, requiredGlobalPermissions: ["sales.quotation.view", "sales.customer.view", "items.items.view"] },
  { title: "پایش تولید برای فروش", href: "/sales/production", group: "product-supply", icon: Factory, requiredGlobalPermissions: ["sales.sales_order.view", "production.work_order.view", "items.items.view"] },
  { title: "درخواست تولید مازاد", href: "/sales/stock-requests", group: "product-supply", icon: PackagePlus, requiredGlobalPermissions: ["sales.sales_order.view", "sales.stock_production_request.view", "items.items.view"] },
  { title: "درخواست تعریف محصول", href: "/sales/product-requests", group: "product-supply", icon: PackagePlus, requiredGlobalPermissions: ["sales.sales_order.view", "sales.product_request.view", "items.items.view"] },
  { title: "کاتالوگ محصولات نهایی", href: "/sales/catalog", group: "product-supply", icon: PackageSearch, requiredGlobalPermissions: ["sales.sales_order.view", "items.items.view", "production.work_order.view"] },
  { title: "بانک مشتریان و CRM", href: "/sales/customers", group: "crm", icon: Users, permission: "sales.customer.view" },
  { title: "فرصت‌ها و قیف فروش", href: "/sales/opportunities", group: "crm", icon: BarChart3, requiredPermissions: ["sales.customer_opportunity.view", "sales.customer.view"] },
  { title: "کارتابل پیگیری مشتریان", href: "/sales/customers/follow-ups", group: "crm", icon: CalendarDays, requiredPermissions: ["sales.customer_followup.view", "sales.customer.view"] },
  { title: "سفارش‌های مشتری (CRM) و تغییر موعد", href: "/sales/orders", group: "commercial", icon: ClipboardList, requiredGlobalPermissions: ["sales.sales_order.view"] },
];
type WarehouseGroupId = "kits" | "inbound" | "outbound" | "inventory" | "supply";
const warehouseGroups: { id: WarehouseGroupId; title: string; icon: LucideIcon }[] = [
  { id: "kits", title: "تحویل مواد به تولید", icon: Boxes },
  { id: "inbound", title: "ورود کالا و کنترل کیفیت", icon: PackagePlus },
  { id: "outbound", title: "آماده‌سازی ارسال", icon: ShoppingCart },
  { id: "inventory", title: "موجودی و ردیابی", icon: PackageSearch },
  { id: "supply", title: "تأمین و خرید", icon: ClipboardList },
];
const warehouseNavigation: NavItem[] = [
  { title: "نمای کلی انبار", href: "/warehouse", icon: Warehouse, permission: "warehouse.stock.view" },
  { title: "موجودی کالا", href: "/warehouse/stock", icon: PackageSearch, permission: "warehouse.stock.view", group: "inventory" },
  { title: "رزروهای فعال (فروش و تولید)", href: "/warehouse/reservations", icon: ClipboardList, permission: "warehouse.stock.view", group: "inventory" },
  { title: "گردش‌های انبار", href: "/warehouse/movements", icon: ArrowLeftRight, permission: "warehouse.stock.view", group: "inventory" },
  { title: "فیش خروج عمومی", href: "/warehouse/issue-slips", icon: ClipboardList, requiredGlobalPermissions: ["warehouse.stock.view", "items.items.view", "warehouse.goods_issue.view"], group: "outbound" },
  { title: "QR و برچسب نوع کالا", href: "/warehouse/item-labels", icon: PackageSearch, requiredGlobalPermissions: ["warehouse.stock.view", "items.items.view"], group: "inventory" },
  { title: "ردیابی بچ و تطبیق موجودی", href: "/warehouse/batch-trace", icon: PackageSearch, requiredGlobalPermissions: ["warehouse.stock.view", "items.items.view"], group: "inventory" },
  { title: "بسته‌بندی سفارش", href: "/warehouse/packing-manifests", icon: ClipboardCheck, requiredGlobalPermissions: ["warehouse.stock.view", "items.items.view", "sales.sales_order.view", "production.work_order.view", "warehouse.packing.view"], group: "outbound" },
  { title: "پیش‌بررسی بسته‌بندی سفارش", href: "/warehouse/packing-readiness", icon: ClipboardCheck, requiredGlobalPermissions: ["warehouse.stock.view", "items.items.view", "sales.sales_order.view", "production.work_order.view"], group: "outbound" },
  { title: "انبارگردانی و شمارش فیزیکی", href: "/warehouse/stock-counts", icon: ClipboardCheck, requiredGlobalPermissions: ["warehouse.stock.view", "items.items.view", "warehouse.stock_count.view"], group: "inventory" },
  { title: "رسید کالا", href: "/warehouse/receipts", icon: PackagePlus, permission: "warehouse.goods_receipt.view", group: "inbound" },
  { title: "کنترل کیفیت ورودی", href: "/warehouse/quality", icon: ClipboardCheck, permission: "warehouse.goods_receipt.view", group: "inbound" },
  { title: "اندازه‌گیری رول و وزن", href: "/warehouse/measurements", icon: ClipboardCheck, permission: "warehouse.stock.view", group: "inbound" },
  { title: "تأمین‌کنندگان", href: "/warehouse/suppliers", icon: Building2, permission: "warehouse.goods_receipt.create", group: "inbound" },
  { title: "تأمین کسری و پیگیری خرید", href: "/warehouse/production-supply", icon: ClipboardList, requiredGlobalPermissions: ["warehouse.stock.view", "items.items.view", "warehouse.purchase_request.view"], group: "supply" },
  { title: "تأمین پیشگیرانه مواد و پیش‌بینی موجودی", href: "/warehouse/production-supply/preventive", icon: BarChart3, requiredGlobalPermissions: ["warehouse.stock.view", "items.items.view", "production.work_order.view"], group: "supply" },
  { title: "درخواست خرید", href: "/warehouse/purchase-requests", icon: ClipboardList, requiredGlobalPermissions: ["warehouse.stock.view", "items.items.view", "warehouse.purchase_request.view"], group: "supply" },
  { title: "سفارش خرید", href: "/warehouse/purchase-orders", icon: ShoppingCart, requiredGlobalPermissions: ["warehouse.stock.view", "items.items.view", "warehouse.purchase_request.view", "warehouse.purchase_order.view"], group: "supply" },
  { title: "پیش‌نمایش مواد پک", href: "/warehouse/issue-plan", icon: Boxes, requiredGlobalPermissions: ["warehouse.stock.view", "production.work_order.view"], group: "kits" },
  { title: "حواله و تحویل QR پک‌ها / تکمیل مواد", href: "/warehouse/material-kits", icon: Boxes, requiredGlobalPermissions: ["warehouse.stock.view", "production.work_order.view"], group: "kits" },
  { title: "دریافت برگشت QR تولید", href: "/warehouse/production-returns", icon: PackagePlus, permission: "warehouse.stock.view", group: "kits" },
];
const accountingNavigation: NavItem[] = [
  { title: "طرف حساب‌ها و صورتحساب", href: "/accounting/counterparties", icon: Users, requiredGlobalPermissions: ["accounting.sales_settlement.view", "accounting.customer_statement.view"] },
  { title: "خزانه و مدیریت چک‌ها", href: "/accounting/cheques", icon: Wallet, requiredGlobalPermissions: ["accounting.sales_settlement.view", "accounting.cheque.view"] },
  { title: "کارتابل مالی فروش", href: "/accounting/settlements", icon: ClipboardList, requiredGlobalPermissions: ["accounting.sales_settlement.view"] },
  { title: "مشخصات حقوقی فروشنده", href: "/accounting/company-profile", icon: Building2, requiredGlobalPermissions: ["accounting.company_profile.view"] },
  { title: "نمای کلی حسابداری", href: "/accounting", icon: Calculator, permission: "accounting.payroll.view" },
];

type NavigationPermissions = {
  keys: Set<string>;
  global: Set<string>;
};
function parseNavigationPermissions(value: unknown): NavigationPermissions {
  const data = value && typeof value === "object"
    ? value as { permissions?: unknown; globalPermissions?: unknown }
    : {};
  const keys = new Set<string>(Array.isArray(data.permissions)
    ? data.permissions.filter((key: unknown): key is string => typeof key === "string")
    : []);
  const global = new Set<string>(Array.isArray(data.globalPermissions)
    ? data.globalPermissions.filter((key: unknown): key is string => typeof key === "string" && keys.has(key))
    : []);
  return { keys, global };
}
function hasNavigationPermission(
  item: NavItem,
  permissions: NavigationPermissions
): boolean {
  if (item.requiredPermissions?.some((key) => !permissions.keys.has(key))) {
    return false;
  }
  if (item.requiredGlobalPermissions?.some((key) => !permissions.global.has(key))) {
    return false;
  }
  if (item.anyGlobalPermissions && !item.anyGlobalPermissions.some((key) => permissions.global.has(key))) {
    return false;
  }
  if (!item.permission) return true;
  return Array.isArray(item.permission)
    ? item.permission.some((key) => permissions.keys.has(key))
    : permissions.keys.has(item.permission as string);
}
function isActive(pathname: string, href: string) {
  return (
    pathname === href ||
    pathname.startsWith(`${href}/`)
  );
}
// Normalize common Persian/Arabic keyboard variants without changing permissions or URLs.
function normalizeNavSearch(value: string) {
  return value.toLocaleLowerCase("fa").replace(/ي|ى/g, "ی").replace(/ك/g, "ک")
    .replace(/[\u200c\u200d]/g, " ").replace(/\s+/g, " ").trim();
}
function matchesNavSearch(item: NavItem, search: string) {
  const query = normalizeNavSearch(search);
  return normalizeNavSearch(item.title).includes(query) ||
    Boolean(item.group && [...productionGroups, ...warehouseGroups].some(group => group.id === item.group && normalizeNavSearch(group.title).includes(query)));
}
/* Tailwind UI Classes */
const navBase = [
  "erp-workspace-nav group relative flex w-full items-center gap-3",
  "rounded-xl px-3.5 py-3 text-right text-[13px]",
  "font-medium transition-all duration-300 ease-out",
  "focus-visible:outline-2 focus-visible:outline-blue-400",
  "motion-safe:hover:-translate-x-0.5",
].join(" ");
const navInactive = [
  "text-slate-600 hover:bg-slate-900/5",
  "hover:text-slate-900",
  "group-data-[theme=dark]/theme:text-slate-300",
  "group-data-[theme=dark]/theme:hover:bg-white/[0.075]",
  "group-data-[theme=dark]/theme:hover:text-white",
].join(" ");
const navActive = [
  "border border-blue-500/20",
  "bg-gradient-to-l from-blue-500/20",
  "via-indigo-500/10 to-transparent",
  "text-blue-700 shadow-sm shadow-blue-500/10",
  "group-data-[theme=dark]/theme:text-blue-200",
  "group-data-[theme=dark]/theme:border-blue-400/20",
  "group-data-[theme=dark]/theme:shadow-blue-950/30",
].join(" ");
const iconButton = [
  "erp-workspace-tool relative inline-flex size-10 shrink-0",
  "items-center justify-center rounded-xl",
  "border border-slate-200/70",
  "bg-white/60 text-slate-600",
  "shadow-sm backdrop-blur-md",
  "transition-all duration-300 ease-out",
  "hover:-translate-y-0.5",
  "hover:border-blue-400/40",
  "hover:bg-blue-500/10 hover:text-blue-600",
  "active:scale-95",
  "focus-visible:outline-2",
  "focus-visible:outline-blue-400",
  "disabled:cursor-not-allowed",
  "disabled:opacity-50",
  "group-data-[theme=dark]/theme:border-white/10",
  "group-data-[theme=dark]/theme:bg-white/[0.055]",
  "group-data-[theme=dark]/theme:text-slate-300",
  "group-data-[theme=dark]/theme:hover:text-blue-200",
].join(" ");
/* Animated Navigation Section */
function SidebarNavLink({ item, active, focusable, onNavigate }: {
  item: NavItem;
  active: boolean;
  focusable: boolean;
  onNavigate: () => void;
}) {
  const Icon = item.icon;
  return (
    <Link
      href={item.href}
      onClick={onNavigate}
      tabIndex={focusable ? 0 : -1}
      aria-current={active ? "page" : undefined}
      className={[navBase, "py-2.5 text-xs", active ? navActive : navInactive].join(" ")}
    >
      <Icon size={16} className="shrink-0 transition-transform duration-300 group-hover:scale-110" />
      <span className="min-w-0 flex-1">{item.title}</span>
      {active && <ArrowDownLeft size={13} className="shrink-0 text-blue-400" />}
    </Link>
  );
}
function ProductionNavGroup({ group, items, activeHref, pathname, parentExpanded, searching, onNavigate }: {
  group: (typeof productionGroups)[number] | (typeof warehouseGroups)[number] | (typeof salesGroups)[number];
  items: NavItem[];
  activeHref: string | undefined;
  pathname: string;
  parentExpanded: boolean;
  searching: boolean;
  onNavigate: () => void;
}) {
  const [override, setOverride] = useState<{ pathname: string; open: boolean } | null>(null);
  const active = items.some(item => item.href === activeHref);
  const expanded = searching || (override?.pathname === pathname ? override.open : active);
  if (!items.length) return null;
  const id = `erp-${warehouseGroups.some(g => g.id === group.id) ? "warehouse" : salesGroups.some(g => g.id === group.id) ? "sales" : "production"}-group-${group.id}`;
  const Icon = group.icon;
  return (
    <div className="space-y-1">
      <button type="button" aria-expanded={expanded} aria-controls={id}
        tabIndex={parentExpanded ? 0 : -1}
        disabled={searching}
        onClick={() => setOverride({ pathname, open: !expanded })}
        className={[navBase, "py-2.5 text-xs", active ? navActive : navInactive].join(" ")}>
        <Icon size={16} className="shrink-0" />
        <span className="min-w-0 flex-1">{group.title}</span>
        <ChevronDown size={14} className={`shrink-0 text-slate-400 transition-transform duration-300 ${expanded ? "rotate-180" : ""}`} />
      </button>
      <div id={id} hidden={!expanded} className="mr-2 space-y-1 border-r border-slate-200/80 pr-2 group-data-[theme=dark]/theme:border-white/10">
        {items.map(item => <SidebarNavLink key={item.href} item={item} active={item.href === activeHref} focusable={parentExpanded && expanded} onNavigate={onNavigate} />)}
      </div>
    </div>
  );
}

function AnimatedNavSection({
  id,
  title,
  icon: SectionIcon,
  items,
  pathname,
  search,
  permissions,
  onNavigate,
}: {
  id: string;
  title: string;
  icon: LucideIcon;
  items: NavItem[];
  pathname: string;
  search: string;
  permissions: NavigationPermissions;
  onNavigate: () => void;
}) {
  const accessibleItems = items.filter(item => hasNavigationPermission(item, permissions));
  const filteredItems = accessibleItems.filter(item => matchesNavSearch(item, search));
  // Resolve the most specific route across all visible-permission items, not just one group.
  const activeHref = accessibleItems.filter(item => isActive(pathname, item.href))
    .sort((a, b) => b.href.length - a.href.length)[0]?.href;
  const sectionIsActive = filteredItems.some(item => item.href === activeHref);
  // Remember manual collapse/expand per route without synchronously setting state in an effect.
  const [expandedOverride, setExpandedOverride] = useState<{
    pathname: string;
    isOpen: boolean;
  } | null>(null);
  const expanded = Boolean(search.trim()) ||
    (expandedOverride?.pathname === pathname
      ? expandedOverride.isOpen
      : sectionIsActive);
  if (!filteredItems.length) return null;
  return (
    <section className="space-y-1">
      <button
        type="button"
        onClick={(event) => {
          event.stopPropagation();
          setExpandedOverride({ pathname, isOpen: !expanded });
        }}
        aria-expanded={expanded}
        aria-controls={id}
        className={[
          navBase,
          sectionIsActive ? navActive : navInactive,
        ].join(" ")}
      >
        <span
          className={[
            "flex size-8 shrink-0 items-center",
            "justify-center rounded-lg",
            "transition-all duration-300",
            sectionIsActive
              ? "bg-blue-500/15 text-blue-500 group-data-[theme=dark]/theme:text-blue-300"
              : "bg-slate-500/5 text-slate-500 group-hover:bg-blue-500/10 group-hover:text-blue-500 group-data-[theme=dark]/theme:bg-white/5 group-data-[theme=dark]/theme:text-slate-400",
          ].join(" ")}
        >
          <SectionIcon size={18} />
        </span>
        <span className="min-w-0 flex-1">
          {title}
        </span>
        <ChevronDown
          size={16}
          className={[
            "shrink-0 text-slate-400",
            "transition-transform duration-300 ease-out",
            expanded ? "rotate-180" : "",
          ].join(" ")}
        />
      </button>
      <div
        id={id}
        aria-hidden={!expanded}
        inert={!expanded}
        className={[
          "grid transition-[grid-template-rows,opacity]",
          "duration-300 ease-out",
          expanded
            ? "grid-rows-[1fr] opacity-100"
            : "grid-rows-[0fr] opacity-0",
        ].join(" ")}
      >
        <div className="min-h-0 overflow-hidden">
          <nav className="mr-5 mt-2 mb-3 space-y-1 border-r border-slate-200/80 pr-3 group-data-[theme=dark]/theme:border-white/10">
            {(id === "erp-production-submenu" || id === "erp-warehouse-submenu" || id === "erp-sales-submenu") ? (
              <>
                {filteredItems.filter(item => !item.group).map(item => (
                  <SidebarNavLink key={item.href} item={item} active={item.href === activeHref} focusable={expanded} onNavigate={onNavigate} />
                ))}
                {(id === "erp-production-submenu" ? productionGroups : id === "erp-sales-submenu" ? salesGroups : warehouseGroups).map(group => (
                  <ProductionNavGroup key={group.id} group={group} items={filteredItems.filter(item => item.group === group.id)} activeHref={activeHref} pathname={pathname} parentExpanded={expanded} searching={Boolean(search.trim())} onNavigate={onNavigate} />
                ))}
              </>
            ) : (
              filteredItems.map(item => (
                <SidebarNavLink key={item.href} item={item} active={item.href === activeHref} focusable={expanded} onNavigate={onNavigate} />
              ))
            )}
          </nav>
        </div>
      </div>
    </section>
  );
}
/* Iran Date and Time */
const iranDateFormatter = new Intl.DateTimeFormat(
  "fa-IR-u-ca-persian",
  {
    timeZone: "Asia/Tehran",
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }
);
const iranTimeFormatter = new Intl.DateTimeFormat(
  "fa-IR",
  {
    timeZone: "Asia/Tehran",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }
);
function IranDateTime() {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    const updateClock = () => setNow(new Date());
    const frame = window.requestAnimationFrame(updateClock);
    const timer = window.setInterval(updateClock, 1000);
    return () => {
      window.cancelAnimationFrame(frame);
      window.clearInterval(timer);
    };
  }, []);
  return (
    <div
      aria-label="تاریخ و ساعت رسمی ایران"
      className="hidden items-center gap-2.5 rounded-xl border border-slate-200/70 bg-white/60 px-3.5 py-2.5 text-xs text-slate-600 shadow-sm backdrop-blur-md transition-colors duration-300 sm:inline-flex group-data-[theme=dark]/theme:border-white/10 group-data-[theme=dark]/theme:bg-white/[0.055] group-data-[theme=dark]/theme:text-slate-300"
    >
      <CalendarDays
        size={16}
        className="shrink-0 text-blue-500 group-data-[theme=dark]/theme:text-blue-300"
        aria-hidden="true"
      />
      <span className="whitespace-nowrap">
        {now
          ? iranDateFormatter.format(now)
          : "تاریخ ایران"}
      </span>
      <span className="h-4 w-px bg-slate-200 group-data-[theme=dark]/theme:bg-white/15" />
      <span
        dir="ltr"
        suppressHydrationWarning
        className="font-bold tabular-nums text-slate-800 group-data-[theme=dark]/theme:text-white"
      >
        {now
          ? iranTimeFormatter.format(now)
          : "--:--"}
      </span>
    </div>
  );
}
/* ERP Shell */
export default function ErpShell({
  children,
}: ErpShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const theme = useThemeStore((state) => state.theme);
  const toggleTheme = useThemeStore(
    (state) => state.toggleTheme
  );
  const mobileMenuOpen = useUIStore(
    (state) => state.mobileMenuOpen
  );
  const closeMobileMenu = useUIStore(
    (state) => state.closeMobileMenu
  );
  const toggleMobileMenu = useUIStore(
    (state) => state.toggleMobileMenu
  );
  const [search, setSearch] = useState("");
  const [user, setUser] =
    useState<CurrentUser | null>(null);
  const [permissions, setPermissions] =
    useState<NavigationPermissions>(() => parseNavigationPermissions(null));
  const [userLoading, setUserLoading] =
    useState(true);
  const [loggingOut, setLoggingOut] =
    useState(false);
  const [logoutError, setLogoutError] =
    useState("");
  /* Theme */
  useEffect(() => {
    void useThemeStore.persist.rehydrate();
  }, []);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);
  /* Mobile Menu */
  useEffect(() => {
    closeMobileMenu();
  }, [pathname, closeMobileMenu]);
  useEffect(() => {
    if (!mobileMenuOpen) return;
    const drawer = document.getElementById("erp-main-sidebar");
    if (!drawer || window.innerWidth >= 1024) {
      closeMobileMenu();
      return;
    }
    document.getElementById("erp-mobile-menu-close")?.focus();
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeMobileMenu();
        return;
      }
      if (event.key !== "Tab") return;
      const focusable = Array.from(drawer.querySelectorAll<HTMLElement>(
        'a[href], button, input, select, textarea, [tabindex]'
      )).filter(element => element.tabIndex >= 0 && !element.matches(":disabled") &&
        !element.closest("[inert], [hidden]") && element.getClientRects().length > 0 &&
        window.getComputedStyle(element).visibility === "visible");
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!first || !last) { event.preventDefault(); drawer.focus(); return; }
      if (!focusable.includes(document.activeElement as HTMLElement) ||
          (event.shiftKey ? document.activeElement === first : document.activeElement === last)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      }
    };
    const handleResize = () => {
      if (window.innerWidth >= 1024) {
        closeMobileMenu();
      }
    };
    const previousOverflow =
      document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", handleEscape);
    window.addEventListener("resize", handleResize);
    return () => {
      document.body.style.overflow = previousOverflow;
      if (window.innerWidth < 1024 &&
          (drawer.contains(document.activeElement) || document.activeElement === document.body)) {
        window.requestAnimationFrame(() => {
          if (drawer.getAttribute("aria-modal") !== "true") {
            document.getElementById("erp-mobile-menu-trigger")?.focus();
          }
        });
      }
      window.removeEventListener(
        "keydown",
        handleEscape
      );
      window.removeEventListener(
        "resize",
        handleResize
      );
    };
  }, [mobileMenuOpen, closeMobileMenu]);
  /* Current User */
  useEffect(() => {
    let cancelled = false;
    async function loadCurrentUser() {
      try {
        const [userResponse, permissionResponse] =
          await Promise.all([
            fetch("/api/auth/me", {
              credentials: "same-origin",
              cache: "no-store",
            }),
            fetch("/api/auth/permissions", {
              credentials: "same-origin",
              cache: "no-store",
            }),
          ]);
        const userResult = await userResponse.json();
        const permissionResult =
          await permissionResponse.json();
        if (
          !userResponse.ok ||
          !userResult?.success ||
          !userResult?.data
        ) {
          if (userResponse.status === 401) {
            router.replace("/");
          }
          return;
        }
        if (!cancelled) {
          setUser(userResult.data as CurrentUser);
          setPermissions(permissionResponse.ok && permissionResult?.success
            ? parseNavigationPermissions(permissionResult.data)
            : parseNavigationPermissions(null));
        }
      } catch {
        if (!cancelled) {
          setUser(null);
          setPermissions(parseNavigationPermissions(null));
        }
      } finally {
        if (!cancelled) {
          setUserLoading(false);
        }
      }
    }
    void loadCurrentUser();
    return () => {
      cancelled = true;
    };
  }, [router]);
  /* Refresh Permissions */
  useEffect(() => {
    const refreshPermissions = async () => {
      try {
        const response = await fetch(
          "/api/auth/permissions",
          {
            credentials: "same-origin",
            cache: "no-store",
          }
        );
        if (!response.ok) return;
        const result = await response.json();
        const keys = result?.data?.permissions;
        if (
          result?.success &&
          Array.isArray(keys)
        ) {
          setPermissions(parseNavigationPermissions(result.data));
        }
      } catch {
        // Keep the last known menu while offline.
      }
    };
    const onVisibility = () => {
      if (
        document.visibilityState === "visible"
      ) {
        void refreshPermissions();
      }
    };
    window.addEventListener(
      "focus",
      refreshPermissions
    );
    document.addEventListener(
      "visibilitychange",
      onVisibility
    );
    return () => {
      window.removeEventListener(
        "focus",
        refreshPermissions
      );
      document.removeEventListener(
        "visibilitychange",
        onVisibility
      );
    };
  }, []);
  /* Logout */
  const handleLogout = useCallback(
    async () => {
      if (loggingOut) return;
      setLoggingOut(true);
      setLogoutError("");
      try {
        const response = await fetch(
          "/api/auth/logout",
          {
            method: "POST",
            credentials: "same-origin",
            headers: {
              Accept: "application/json",
            },
          }
        );
        const result = await response
          .json()
          .catch(() => null);
        if (
          !response.ok ||
          !result?.success
        ) {
          throw new Error(
            result?.message ||
              "خروج از حساب انجام نشد. دوباره تلاش کنید."
          );
        }
        setUser(null);
        router.replace("/");
        router.refresh();
      } catch (error) {
        setLogoutError(
          error instanceof Error
            ? error.message
            : "خطا در خروج از حساب کاربری."
        );
        setLoggingOut(false);
      }
    },
    [loggingOut, router]
  );
  /* Navigation State */
  const allNavigation = useMemo(
    () => [
      ...mainNavigation,
      ...productionNavigation,
      ...salesNavigation,
      ...warehouseNavigation,
      ...accountingNavigation,
      ...hrNavigation,
      ...organizationNavigation,
    ],
    []
  );
  const currentPage =
    allNavigation
      .filter((item) => hasNavigationPermission(item, permissions) && isActive(pathname, item.href))
      .sort((a, b) => b.href.length - a.href.length)[0]?.title ?? "سامانه مدیریت سهند";
  const visibleMainItems = mainNavigation.filter(item =>
    hasNavigationPermission(item, permissions) && matchesNavSearch(item, search));
  const searchResultCount = allNavigation.filter(item =>
    hasNavigationPermission(item, permissions) && matchesNavSearch(item, search)).length;
  const handleNavigate = useCallback(() => {
    setSearch("");
    closeMobileMenu();
  }, [closeMobileMenu]);
  const displayName =
    user?.fullName?.trim() ||
    (userLoading
      ? "در حال دریافت..."
      : "کاربر سامانه");
  const username = user?.username
    ? `@${user.username}`
    : "";
  const avatarLetter =
    displayName !== "کاربر سامانه" &&
    displayName !== "در حال دریافت..."
      ? displayName.charAt(0)
      : "س";
  /* Render */
  return (
    <div
      dir="rtl"
      data-theme={theme}
      className="erp-workspace group/theme relative isolate min-h-screen overflow-x-clip bg-slate-50 text-slate-900 transition-colors duration-500 data-[theme=dark]:bg-[#090e24] data-[theme=dark]:text-slate-100"
    >
      <div className="erp-workspace-frame relative z-10 flex min-h-screen w-full gap-0 p-3 sm:p-4 lg:gap-5 lg:p-5">
        {!mobileMenuOpen && <a href="#erp-page-content" className="erp-workspace-skip">رفتن به محتوای صفحه</a>}
        {/* Mobile Overlay */}
        {mobileMenuOpen && (
          <button
            type="button"
            aria-label="بستن منو"
            tabIndex={-1}
            aria-hidden="true"
            onClick={closeMobileMenu}
            className="fixed inset-0 z-[80] bg-slate-950/75 backdrop-blur-sm lg:hidden"
          />
        )}
        {/* Sidebar */}
        <aside
          id="erp-main-sidebar"
          role={mobileMenuOpen ? "dialog" : undefined}
          aria-modal={mobileMenuOpen ? true : undefined}
          aria-label="منوی سامانه سهند"
          tabIndex={-1}
          onClick={(event) => {
            event.stopPropagation();
          }}
          className={[
            "erp-workspace-sidebar fixed bottom-3 right-3 top-3 z-[90]",
            "flex w-[min(340px,calc(100vw-24px))]",
            "flex-col overflow-x-hidden overflow-y-auto",
            "rounded-3xl border border-slate-200/70",
            "bg-white/95 p-4",
            "shadow-[0_25px_80px_rgba(0,0,0,0.25)]",
            "backdrop-blur-2xl",
            "transition-[transform,visibility,background-color,border-color]",
            "duration-300 ease-out",
            "group-data-[theme=dark]/theme:border-white/10",
            "group-data-[theme=dark]/theme:bg-[#10172f]/95",
            "group-data-[theme=dark]/theme:shadow-black/40",
            "lg:sticky lg:top-5 lg:bottom-auto",
            "lg:z-20 lg:h-[calc(100vh-40px)]",
            "lg:w-[280px] lg:shrink-0",
            "lg:translate-x-0 lg:visible",
            "lg:rounded-[26px]",
            mobileMenuOpen
              ? "visible translate-x-0"
              : "invisible translate-x-[calc(100%+24px)] lg:visible",
          ].join(" ")}
        >
          {/* Brand */}
          <div className="mb-6 flex shrink-0 items-center gap-3 border-b border-slate-200/70 px-1 pb-5 group-data-[theme=dark]/theme:border-white/10">
            <div className="relative flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-blue-400/25 bg-gradient-to-br from-blue-500 to-indigo-700 text-white shadow-lg shadow-blue-500/20">
              <div className="absolute inset-0 bg-gradient-to-tr from-transparent to-white/20" />
              <Zap
                size={24}
                strokeWidth={2.4}
                className="relative drop-shadow-lg"
              />
            </div>
            <div className="min-w-0 flex-1">
              <div
                dir="ltr"
                className="text-left text-base font-black tracking-[0.09em] text-slate-900 group-data-[theme=dark]/theme:text-white"
              >
                SAHAND ERP
              </div>
              <div
                dir="ltr"
                className="mt-1 text-left text-[9px] font-semibold tracking-[0.12em] text-slate-400"
              >
                ENTERPRISE MANAGEMENT
              </div>
            </div>
            <button
              type="button"
              id="erp-mobile-menu-close"
              className={`${iconButton} lg:hidden`}
              onClick={closeMobileMenu}
              aria-label="بستن منو"
            >
              <X size={19} />
            </button>
          </div>
          <div className="erp-workspace-search-wrap">
            <label htmlFor="erp-navigation-search" className="erp-workspace-search-label">جستجوی مسیرها</label>
            <div className="erp-workspace-search">
              <Search size={17} aria-hidden="true" className="shrink-0" />
              <input id="erp-navigation-search" type="search" autoComplete="off"
                value={search} onChange={event => setSearch(event.target.value)}
                placeholder="نام صفحه یا بخش..." />
              {search && <button type="button" aria-label="پاک کردن جستجو" onClick={() => {
                setSearch("");
                document.getElementById("erp-navigation-search")?.focus();
              }}><X size={16} aria-hidden="true" /></button>}
            </div>
            {search.trim() && <p role="status" className="erp-workspace-search-status">
              {searchResultCount ? `${searchResultCount.toLocaleString("fa-IR")} مسیر قابل دسترسی` : "مسیر قابل دسترسی با این عنوان پیدا نشد."}
            </p>}
          </div>
          {/* Main Navigation */}
          <div className="mb-3 px-3 text-[11px] font-bold tracking-wide text-slate-400 group-data-[theme=dark]/theme:text-slate-500">
            منوی اصلی
          </div>
          <nav className="space-y-1" aria-label="منوی اصلی">
            {visibleMainItems.map((item) => {
              const Icon = item.icon;
              const active = isActive(
                pathname,
                item.href
              );
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={handleNavigate}
                  aria-current={
                    active ? "page" : undefined
                  }
                  className={[
                    navBase,
                    active
                      ? navActive
                      : navInactive,
                  ].join(" ")}
                >
                  <span
                    className={[
                      "flex size-8 shrink-0 items-center justify-center rounded-lg transition-all duration-300 group-hover:scale-110",
                      active
                        ? "bg-blue-500/15 text-blue-500 group-data-[theme=dark]/theme:text-blue-300"
                        : "bg-slate-500/5 text-slate-500 group-hover:bg-blue-500/10 group-hover:text-blue-500 group-data-[theme=dark]/theme:bg-white/5 group-data-[theme=dark]/theme:text-slate-400",
                    ].join(" ")}
                  >
                    <Icon size={18} />
                  </span>
                  <span className="min-w-0 flex-1">
                    {item.title}
                  </span>
                  {active && (
                    <ArrowDownLeft
                      size={14}
                      className="shrink-0 text-blue-400"
                    />
                  )}
                </Link>
              );
            })}
          </nav>
          {/* Operational sections; only real, permission-guarded routes are linked. */}
          <div className="mb-3 mt-6 border-t border-slate-200/70 px-3 pt-5 text-[11px] font-bold tracking-wide text-slate-400 group-data-[theme=dark]/theme:border-white/10 group-data-[theme=dark]/theme:text-slate-500">
            عملیات سازمان
          </div>
          <nav className="space-y-1" aria-label="واحدهای عملیاتی">
            <AnimatedNavSection
              id="erp-production-submenu"
              title="تولید"
              icon={Factory}
              items={productionNavigation}
              pathname={pathname}
              search={search}
              permissions={permissions}
              onNavigate={handleNavigate}
            />
            <AnimatedNavSection
              id="erp-sales-submenu"
              title="فروش"
              icon={ShoppingCart}
              items={salesNavigation}
              pathname={pathname}
              search={search}
              permissions={permissions}
              onNavigate={handleNavigate}
            />
            <AnimatedNavSection
              id="erp-warehouse-submenu"
              title="انبار"
              icon={Warehouse}
              items={warehouseNavigation}
              pathname={pathname}
              search={search}
              permissions={permissions}
              onNavigate={handleNavigate}
            />
            <AnimatedNavSection
              id="erp-accounting-submenu"
              title="حسابداری"
              icon={Calculator}
              items={accountingNavigation}
              pathname={pathname}
              search={search}
              permissions={permissions}
              onNavigate={handleNavigate}
            />
          </nav>
          <div className="mb-3 mt-6 border-t border-slate-200/70 px-3 pt-5 text-[11px] font-bold tracking-wide text-slate-400 group-data-[theme=dark]/theme:border-white/10 group-data-[theme=dark]/theme:text-slate-500">
            سازمان و کارکنان
          </div>
          <nav className="space-y-1" aria-label="سازمان و کارکنان">
            <AnimatedNavSection
              id="erp-hr-submenu"
              title="منابع انسانی"
              icon={Users}
              items={hrNavigation}
              pathname={pathname}
              search={search}
              permissions={permissions}
              onNavigate={handleNavigate}
            />
            <AnimatedNavSection
              id="erp-organization-submenu"
              title="ساختار سازمانی"
              icon={Network}
              items={organizationNavigation}
              pathname={pathname}
              search={search}
              permissions={permissions}
              onNavigate={handleNavigate}
            />
          </nav>
          {/* Reserved for future management modules: intentionally no links. */}
          <div className="mb-3 mt-7 border-t border-slate-200/70 px-3 pt-6 text-[11px] font-bold tracking-wide text-slate-400 group-data-[theme=dark]/theme:border-white/10 group-data-[theme=dark]/theme:text-slate-500">
            مدیریت
          </div>
          {!search.trim() && (
            <div
              aria-label="بخش مدیریت فعلاً بدون زیرمنو است"
              className="flex items-center gap-3 rounded-xl border border-dashed border-slate-200/80 px-3.5 py-3 text-[13px] text-slate-400 group-data-[theme=dark]/theme:border-white/10 group-data-[theme=dark]/theme:text-slate-500"
            >
              <Settings2 size={17} aria-hidden="true" />
              <span className="flex-1">مدیریت</span>
              <span className="text-[11px]">فعلاً بدون زیرمنو</span>
            </div>
          )}
          {/* User Section */}
          <div className="mt-auto shrink-0 pt-8">
            <div className="rounded-2xl border border-slate-200/70 bg-slate-100/70 p-3 shadow-sm transition-colors duration-300 group-data-[theme=dark]/theme:border-white/10 group-data-[theme=dark]/theme:bg-white/[0.055]">
              <div className="flex items-center gap-3">
                <div
                  aria-hidden="true"
                  className="flex size-11 shrink-0 items-center justify-center rounded-xl border border-blue-400/20 bg-gradient-to-br from-blue-500/20 to-violet-500/20 text-lg font-black text-blue-600 group-data-[theme=dark]/theme:text-blue-200"
                >
                  {avatarLetter}
                </div>
                <div className="min-w-0 flex-1">
                  <strong
                    title={displayName}
                    className="block truncate text-sm font-bold text-slate-900 group-data-[theme=dark]/theme:text-white"
                  >
                    {displayName}
                  </strong>
                  <small
                    title={user?.username || ""}
                    className="mt-1 block truncate text-xs text-slate-500 group-data-[theme=dark]/theme:text-slate-400"
                  >
                    {username ||
                      (userLoading
                        ? " "
                        : "حساب کاربری")}
                  </small>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    void handleLogout();
                  }}
                  disabled={
                    loggingOut || userLoading
                  }
                  aria-label="خروج از حساب کاربری"
                  title="خروج از حساب"
                  className={[
                    iconButton,
                    "hover:border-red-400/30",
                    "hover:bg-red-500/10",
                    "hover:text-red-500",
                  ].join(" ")}
                >
                  {loggingOut ? (
                    <span
                      aria-hidden="true"
                      className="size-4 animate-spin rounded-full border-2 border-current border-l-transparent motion-reduce:animate-none"
                    />
                  ) : (
                    <LogOut size={18} />
                  )}
                </button>
              </div>
              {logoutError && (
                <p
                  role="alert"
                  className="mt-3 text-xs leading-6 text-red-500"
                >
                  {logoutError}
                </p>
              )}
              <div className="mt-3 border-t border-slate-200/70 pt-3 text-center text-[10px] text-slate-400 group-data-[theme=dark]/theme:border-white/10">
                {loggingOut
                  ? "در حال خروج..."
                  : "خروج امن از سامانه"}
              </div>
            </div>
          </div>
        </aside>
        {/* Main Content */}
        <main className="erp-workspace-main min-w-0 flex-1" inert={mobileMenuOpen}>
          {/* Top Navbar */}
          <header className="erp-workspace-header relative mb-5 flex min-h-[82px] flex-wrap items-center justify-between gap-4 rounded-3xl border border-slate-200/70 bg-white/75 px-4 py-4 shadow-xl shadow-slate-900/5 backdrop-blur-2xl transition-all duration-500 sm:px-6 group-data-[theme=dark]/theme:border-white/10 group-data-[theme=dark]/theme:bg-[#151b37]/75 group-data-[theme=dark]/theme:shadow-black/10">
            <div className="min-w-0 flex-1">
              <h1 className="erp-workspace-title text-lg font-black tracking-tight text-slate-900 sm:text-xl group-data-[theme=dark]/theme:text-white">
                {currentPage}
              </h1>
              <p className="mt-1.5 text-xs leading-5 text-slate-500 group-data-[theme=dark]/theme:text-slate-400">
                مرکز کنترل و مدیریت یکپارچه سهند
              </p>
            </div>
            <div className="erp-workspace-actions flex flex-wrap items-center gap-2 sm:gap-3">
              {/* Mobile Menu */}
              <button
                type="button"
                id="erp-mobile-menu-trigger"
                className={`${iconButton} lg:hidden`}
                onClick={toggleMobileMenu}
                aria-label={
                  mobileMenuOpen
                    ? "بستن منو"
                    : "باز کردن منو"
                }
                aria-expanded={mobileMenuOpen}
                aria-controls="erp-main-sidebar"
              >
                {mobileMenuOpen ? (
                  <X size={19} />
                ) : (
                  <Menu size={19} />
                )}
              </button>
              {/* Date */}
              <IranDateTime />
              {/* Theme */}
              <button
                type="button"
                className={iconButton}
                onClick={toggleTheme}
                aria-label="تغییر حالت روز و شب"
                title="تغییر تم"
              >
                <span className="transition-transform duration-500 hover:rotate-12">
                  {theme === "dark" ? (
                    <Sun size={18} />
                  ) : (
                    <Moon size={18} />
                  )}
                </span>
              </button>
              {/* Notifications */}
              {user && !loggingOut && <NotificationBell key={user.id} className={iconButton}/>}
              {user && !loggingOut && permissions.global.has("sales.sales_order.view") ? (
                <ScheduleNotificationBell key={`${user.id}:sales`} desk="sales" className={iconButton}/>
              ) : user && !loggingOut && permissions.global.has("production.work_order.view") && permissions.global.has("production.sales_review.view") ? (
                <ScheduleNotificationBell key={`${user.id}:production`} desk="production" className={iconButton}/>
              ) : null}
            </div>
          </header>
          {/* Page Content */}
          <div id="erp-page-content" tabIndex={-1} className="erp-workspace-content relative min-w-0 pb-6">
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}
