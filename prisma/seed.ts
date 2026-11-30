
import {
  PrismaClient,
  DataScope,
} from "../generated/prisma/client";

const prisma = new PrismaClient();

const modules = [
  {
    key: "dashboard",
    name: "داشبورد",
    resources: ["dashboard"],
    actions: ["view"],
  },
  {
    key: "items",
    name: "مدیریت کالا",
    resources: ["items"],
    actions: ["view", "create", "update", "delete", "export"],
  },
  {
    key: "warehouse",
    name: "انبارداری",
    resources: [
      "stock",
      "goods_receipt",
      "goods_issue",
      "stock_transfer",
      "warehouse",
    ],
    actions: [
      "view",
      "create",
      "update",
      "delete",
      "approve",
      "cancel",
      "export",
    ],
  },
  {
    key: "production",
    name: "مدیریت تولید",
    resources: [
      "work_order",
      "production_run",
      "material_consumption",
      "production_output",
    ],
    actions: [
      "view",
      "create",
      "update",
      "delete",
      "approve",
      "cancel",
      "start",
      "stop",
      "export",
    ],
  },
  {
    key: "sales",
    name: "فروش و سفارشات",
    resources: [
      "customer",
      "quotation",
      "sales_order",
      "delivery",
    ],
    actions: [
      "view",
      "create",
      "update",
      "delete",
      "approve",
      "cancel",
      "export",
    ],
  },
  {
    key: "quality",
    name: "کنترل کیفیت",
    resources: [
      "inspection",
      "quality_report",
    ],
    actions: [
      "view",
      "create",
      "update",
      "approve",
      "reject",
      "export",
    ],
  },
  {
    key: "users",
    name: "مدیریت کاربران",
    resources: [
      "user",
      "role",
      "permission",
    ],
    actions: [
      "view",
      "create",
      "update",
      "delete",
      "assign",
      "export",
    ],
  },
  {
    key: "reports",
    name: "گزارش‌ها",
    resources: ["reports"],
    actions: ["view", "export"],
  },
  {
    key: "settings",
    name: "تنظیمات سیستم",
    resources: ["settings"],
    actions: ["view", "update"],
  },
  {
    key: "hr",
    name: "منابع انسانی",
    resources: [
      "personnel",
      "recruitment",
      "attendance",
      "shift",
    ],
    actions: [
      "view",
      "create",
      "update",
      "delete",
      "approve",
      "export",
    ],
  },
  {
    key: "organization",
    name: "ساختار سازمانی",
    resources: [
      "department",
      "position",
      "assignment",
    ],
    actions: [
      "view",
      "create",
      "update",
      "delete",
      "assign",
    ],
  },
  {
    key: "correspondence",
    name: "مکاتبات",
    resources: ["letter"],
    actions: [
      "view",
      "create",
      "update",
      "delete",
      "approve",
      "forward",
      "reply",
    ],
  },
  {
    key: "attendance",
    name: "حضور و غیاب",
    resources: [
      "attendance",
      "shift",
      "shift_assignment",
      "holiday_calendar",
    ],
    actions: [
      "view",
      "create",
      "update",
      "delete",
      "assign",
      "approve",
      "export",
    ],
  },
  {
    key: "accounting",
    name: "حسابداری و حقوق",
    resources: [
      "payroll",
      "payslip",
    ],
    actions: [
      "view",
      "create",
      "update",
      "approve",
      "export",
    ],
  },
];

async function main() {
  console.log("شروع ثبت ماژول‌ها و مجوزها...");

  let permissionCount = 0;

  for (const moduleData of modules) {
    const {
      resources,
      actions,
      ...moduleInfo
    } = moduleData;

    const savedModule = await prisma.module.upsert({
      where: {
        key: moduleInfo.key,
      },
      update: {
        name: moduleInfo.name,
        isActive: true,
      },
      create: moduleInfo,
    });

    console.log(`ماژول ثبت شد: ${savedModule.name}`);

    for (const resource of resources) {
      for (const action of actions) {
        const key =
          `${savedModule.key}.${resource}.${action}`;

        await prisma.permission.upsert({
          where: {
            key,
          },
          update: {
            name: `${savedModule.name} - ${resource} - ${action}`,
            moduleId: savedModule.id,
            resource,
            action,
          },
          create: {
            key,
            name: `${savedModule.name} - ${resource} - ${action}`,
            moduleId: savedModule.id,
            resource,
            action,
          },
        });

        permissionCount++;
      }
    }
  }

  // CRM ownership permission is independent from ordinary customer editing.
  const crmSalesModule = await prisma.module.findUniqueOrThrow({ where: { key: "sales" } });
  await prisma.permission.upsert({ where: { key: "sales.customer.assign" }, update: {}, create: { key: "sales.customer.assign", name: "تخصیص و اشتراک مشتریان", moduleId: crmSalesModule.id, resource: "customer", action: "assign" } });
  permissionCount++;

  // Register the five narrowly scoped task permissions on a fresh database too.
  // No implicit system-admin grant; do not restore an explicitly denied HR grant.
  const taskModule = await prisma.module.findUniqueOrThrow({ where: { key: "correspondence" } });
  const taskPermissions = [
    ["view", "مشاهده وظایف"], ["create", "صدور وظیفه"],
    ["update", "گزارش اجرای وظیفه"], ["review", "بررسی نتیجه وظیفه"],
    ["oversight", "نظارت سراسری وظایف"],
  ] as const;
  for (const [action, name] of taskPermissions) {
    await prisma.permission.upsert({
      where: { key: `correspondence.task.${action}` },
      update: {},
      create: { key: `correspondence.task.${action}`, name, moduleId: taskModule.id, resource: "task", action },
    });
    permissionCount++;
  }

  const referralPermissions = [
    ["skip_up", "ارجاع با عبور از مدیر مستقیم"], ["down", "ارجاع به زیرمجموعه"],
    ["cross_unit", "ارجاع به واحد دیگر"], ["same_unit", "ارجاع به همکار خارج از زنجیره"],
  ] as const;
  for (const [action, name] of referralPermissions) {
    await prisma.permission.upsert({ where: { key: `correspondence.referral.${action}` }, update: {}, create: { key: `correspondence.referral.${action}`, name, moduleId: taskModule.id, resource: "referral", action } });
    permissionCount++;
  }

  // Notification grants are managed independently; never reset existing decisions.
  const notificationPermissions = [
    ["correspondence", "notification", "اعلان مکاتبات"],
    ["correspondence", "task_notification", "اعلان وظایف"],
    ["attendance", "notification", "اعلان مرخصی"],
    ["sales", "notification", "اعلان فروش"],
    ["production", "notification", "اعلان تولید"],
    ["warehouse", "notification", "اعلان انبار"],
  ] as const;
  for (const [moduleKey, resource, name] of notificationPermissions) {
    const notificationModule = await prisma.module.findUniqueOrThrow({ where: { key: moduleKey } });
    await prisma.permission.upsert({ where: { key: `${moduleKey}.${resource}.receive` }, update: {}, create: { key: `${moduleKey}.${resource}.receive`, name, moduleId: notificationModule.id, resource, action: "receive" } });
    permissionCount++;
  }

  const adminRole = await prisma.role.upsert({
    where: {
      key: "system_admin",
    },
    update: {
      name: "مدیر سیستم",
      isSystem: true,
      isActive: true,
    },
    create: {
      key: "system_admin",
      name: "مدیر سیستم",
      description:
        "دسترسی کامل به تمام بخش‌های سیستم",
      isSystem: true,
    },
  });

  const allPermissions =
    await prisma.permission.findMany({
      select: {
        id: true,
        key: true,
      },
    });

  for (const permission of allPermissions) {
    if (permission.key === "correspondence.oversight.view" || permission.key.startsWith("correspondence.task.") || permission.key.startsWith("correspondence.referral.") || /\.(?:task_)?notification\.receive$/.test(permission.key)) continue;
    await prisma.rolePermission.upsert({
      where: {
        roleId_permissionId: {
          roleId: adminRole.id,
          permissionId: permission.id,
        },
      },
      update: {
        isAllowed: true,
        scope: DataScope.ALL,
      },
      create: {
        roleId: adminRole.id,
        permissionId: permission.id,
        isAllowed: true,
        scope: DataScope.ALL,
      },
    });
  }

  console.log("--------------------------------");
  console.log("ثبت مجوزها با موفقیت انجام شد.");
  console.log(`تعداد ماژول‌ها: ${modules.length}`);
  console.log(
    `تعداد مجوزهای پردازش‌شده: ${permissionCount}`
  );
  console.log(
    `تعداد کل مجوزهای دیتابیس: ${allPermissions.length}`
  );
  console.log(
    "دسترسی کامل مدیر سیستم برقرار شد."
  );
}

main()
  .catch((error) => {
    console.error("خطا در اجرای Seed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
