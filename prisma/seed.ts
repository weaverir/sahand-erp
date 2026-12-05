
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
  await prisma.permission.upsert({ where: { key: "sales.customer.classify" }, update: {}, create: { key: "sales.customer.classify", name: "دسته‌بندی و برچسب‌گذاری مشتریان", moduleId: crmSalesModule.id, resource: "customer", action: "classify" } });
  permissionCount++;
  await prisma.permission.upsert({ where: { key: "sales.customer.classification.manage" }, update: {}, create: { key: "sales.customer.classification.manage", name: "مدیریت دسته‌بندی‌ها و برچسب‌های مشتریان", moduleId: crmSalesModule.id, resource: "customer", action: "classification_manage" } });
  permissionCount++;

  // CRM activity permissions are independent of commercial customer editing.
  for (const [action, name] of [["view", "مشاهده ارتباطات مشتریان"], ["create", "ثبت ارتباط با مشتری"]] as const) {
    await prisma.permission.upsert({ where: { key: `sales.customer_activity.${action}` }, update: {}, create: { key: `sales.customer_activity.${action}`, name, moduleId: crmSalesModule.id, resource: "customer_activity", action } });
    permissionCount++;
  }

  // CRM follow-up visibility and updates are independent from customer editing.
  for (const [action, name] of [["view", "مشاهده کارتابل پیگیری مشتریان"], ["update", "تغییر وضعیت و موعد پیگیری مشتریان"]] as const) {
    await prisma.permission.upsert({ where: { key: `sales.customer_followup.${action}` }, update: {}, create: { key: `sales.customer_followup.${action}`, name, moduleId: crmSalesModule.id, resource: "customer_followup", action } });
    permissionCount++;
  }

  for (const [action, name] of [["view", "مشاهده فرصت‌های فروش"], ["create", "ثبت فرصت فروش"], ["update", "ویرایش و تعیین نتیجه فرصت فروش"]] as const) {
    await prisma.permission.upsert({ where: { key: `sales.customer_opportunity.${action}` }, update: {}, create: { key: `sales.customer_opportunity.${action}`, name, moduleId: crmSalesModule.id, resource: "customer_opportunity", action } });
    permissionCount++;
  }

  // Product definition requests are separate from item/BOM writes.
  for (const [moduleKey, action, name] of [
    ["sales", "view", "مشاهده درخواست‌های تعریف محصول"],
    ["sales", "create", "ثبت درخواست تعریف محصول"],
    ["production", "view", "مشاهده درخواست‌های فنی محصول"],
    ["production", "review", "بررسی و تعیین تکلیف درخواست فنی محصول"],
  ] as const) {
    const requestModule = await prisma.module.findUniqueOrThrow({ where: { key: moduleKey } });
    await prisma.permission.upsert({ where: { key: `${moduleKey}.product_request.${action}` }, update: {}, create: { key: `${moduleKey}.product_request.${action}`, name, moduleId: requestModule.id, resource: "product_request", action } });
    permissionCount++;
  }

  // Make-to-stock demand permissions, without automatic role grants.
  for (const [moduleKey, action, name] of [
    ["sales", "view", "مشاهده درخواست‌های تولید مازاد"],
    ["sales", "create", "ثبت درخواست تولید مازاد"],
    ["production", "view", "مشاهده کارتابل تولید مازاد"],
    ["production", "review", "تأیید یا رد درخواست تولید مازاد"],
    ["production", "approve", "آزادسازی دستور ساخت تولید مازاد"],
  ] as const) {
    const requestModule = await prisma.module.findUniqueOrThrow({ where: { key: moduleKey } });
    await prisma.permission.upsert({ where: { key: `${moduleKey}.stock_production_request.${action}` }, update: {}, create: { key: `${moduleKey}.stock_production_request.${action}`, name, moduleId: requestModule.id, resource: "stock_production_request", action } });
    permissionCount++;
  }

  await prisma.permission.upsert({ where: { key: "sales.final_invoice.approve" }, update: {}, create: { key: "sales.final_invoice.approve", name: "صدور فاکتور نهایی فروش", moduleId: crmSalesModule.id, resource: "final_invoice", action: "approve" } });
  permissionCount++;

  const settlementModule = await prisma.module.findUniqueOrThrow({ where: { key: "accounting" } });
  for (const [action, name] of [["view", "مشاهده پرونده مالی پیش‌فاکتور"], ["create", "ثبت شواهد پرداخت پیش‌فاکتور"], ["update", "تعیین وضعیت و اصلاح ثبت پرداخت"], ["approve", "تأیید شرایط مالی پیش‌فاکتور"]] as const) {
    await prisma.permission.upsert({ where: { key: `accounting.sales_settlement.${action}` }, update: {}, create: { key: `accounting.sales_settlement.${action}`, name, moduleId: settlementModule.id, resource: "sales_settlement", action } });
    permissionCount++;
  }

  for (const [action, name] of [["view", "مشاهده مشخصات حقوقی فروشنده"], ["update", "ثبت و ویرایش مشخصات حقوقی فروشنده"]] as const) {
    await prisma.permission.upsert({ where: { key: `accounting.company_profile.${action}` }, update: {}, create: { key: `accounting.company_profile.${action}`, name, moduleId: settlementModule.id, resource: "company_profile", action } });
    permissionCount++;
  }

  for (const [resource, action, name] of [["cheque","view","مشاهده خزانه چک"],["cheque","transfer","واگذاری و تعیین تکلیف چک واگذارشده"],["cheque","evidence","ثبت مشخصات و تصاویر چک"],["cheque","image_view","مشاهده تصویر چک"],["notification","receive","دریافت اعلان سررسید چک"]] as const) {
    const key=`accounting.${resource}.${action}`;
    await prisma.permission.upsert({where:{key},update:{},create:{key,name,moduleId:settlementModule.id,resource,action}});
    permissionCount++;
  }

  for (const [action, name] of [["view", "مشاهده صورتحساب مشتریان"], ["print", "چاپ صورتحساب مشتریان"]] as const) {
    const key=`accounting.customer_statement.${action}`;
    await prisma.permission.upsert({where:{key},update:{},create:{key,name,moduleId:settlementModule.id,resource:"customer_statement",action}});
    permissionCount++;
  }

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
    if (permission.key === "sales.final_invoice.approve" || permission.key.startsWith("accounting.sales_settlement.") || permission.key.startsWith("accounting.company_profile.") || permission.key.startsWith("accounting.cheque.") || permission.key.startsWith("accounting.customer_statement.") || permission.key.includes(".product_request.") || permission.key.includes(".stock_production_request.") || permission.key === "correspondence.oversight.view" || permission.key.startsWith("correspondence.task.") || permission.key.startsWith("correspondence.referral.") || /\.(?:task_)?notification\.receive$/.test(permission.key)) continue;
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
