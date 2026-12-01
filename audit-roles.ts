
import { prisma } from "./libs/prisma";

async function main() {
  const roles = await prisma.role.findMany({
    orderBy: { key: "asc" },
    include: {
      permissions: {
        include: {
          permission: {
            include: {
              module: true,
            },
          },
        },
      },
    },
  });

  console.log("\n========== ROLES ==========");

  console.table(
    roles.map((role) => ({
      key: role.key,
      name: role.name,
      active: role.isActive,
      system: role.isSystem,
      total: role.permissions.length,
      allowed: role.permissions.filter(
        (p) => p.isAllowed
      ).length,
      global: role.permissions.filter(
        (p) => p.isAllowed && p.scope === "ALL"
      ).length,
    }))
  );

  for (const role of roles) {
    console.log(`\n========== ${role.key} ==========`);

    console.table(
      role.permissions.map((p) => ({
        permission: p.permission.key,
        scope: p.scope,
        allowed: p.isAllowed,
        moduleActive: p.permission.module.isActive,
      }))
    );
  }

  const permissions = await prisma.permission.findMany({
    include: {
      module: true,
    },
    orderBy: { key: "asc" },
  });

  const assigned = new Set(
    roles
      .filter((role) => role.isActive)
      .flatMap((role) =>
        role.permissions
          .filter((p) => p.isAllowed)
          .map((p) => p.permissionId)
      )
  );

  console.log("\n========== PERMISSIONS WITHOUT ACTIVE ROLE GRANTS ==========");

  console.table(
    permissions
      .filter((p) => !assigned.has(p.id))
      .map((p) => ({
        permission: p.key,
        module: p.module.key,
        active: p.module.isActive,
      }))
  );

  console.log("\n========== SUMMARY ==========");
  console.log("Total roles:", roles.length);
  console.log("Total permissions:", permissions.length);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
