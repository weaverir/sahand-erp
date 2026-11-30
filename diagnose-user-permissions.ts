
import { prisma } from "./libs/prisma";

async function main() {
  const username = process.argv[2];

  if (!username) {
    throw new Error("Please provide a username.");
  }

  const connection = await prisma.$queryRaw`
    SELECT
      current_database() AS database_name,
      current_schema() AS schema_name,
      inet_server_addr()::text AS server_address,
      inet_server_port() AS server_port,
      NOW()::text AS database_time
  `;

  console.log("\n========== DATABASE ==========");
  console.table(connection);

  const user = await prisma.user.findUnique({
    where: { username },
    select: {
      id: true,
      username: true,
      fullName: true,
      isActive: true,
      accessLevel: true,
    },
  });

  console.log("\n========== USER ==========");
  console.log(user);

  if (!user) {
    console.log("User not found.");
    return;
  }

  const tables = await prisma.$queryRaw`
    SELECT
      table_name,
      string_agg(
        column_name,
        ', ' ORDER BY ordinal_position
      ) AS columns
    FROM information_schema.columns
    WHERE table_schema = current_schema()
      AND (
        table_name ILIKE '%permission%'
        OR table_name ILIKE '%role%'
        OR table_name ILIKE '%assignment%'
        OR table_name ILIKE '%grant%'
        OR table_name ILIKE '%scope%'
        OR table_name = 'Module'
      )
    GROUP BY table_name
    ORDER BY table_name
  `;

  console.log("\n========== PERMISSION TABLES ==========");
  console.log(JSON.stringify(tables, null, 2));

  const assignments = await prisma.employeeAssignment.findMany({
    where: {
      userId: user.id,
    },
    select: {
      id: true,
      status: true,
      isPrimary: true,
      startDate: true,
      endDate: true,
    },
  });

  console.log("\n========== ASSIGNMENTS ==========");
  console.table(assignments);

  const roles = await prisma.userRole.findMany({
    where: {
      userId: user.id,
    },
    select: {
      isActive: true,
      expiresAt: true,
      role: {
        select: {
          key: true,
          name: true,
          isActive: true,
          permissions: {
            select: {
              isAllowed: true,
              scope: true,
              permission: {
                select: {
                  key: true,
                  module: {
                    select: {
                      isActive: true,
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
  });

  console.log("\n========== USER ROLES ==========");
  console.log(JSON.stringify(roles, null, 2));
}

main()
  .catch(console.error)
  .finally(() => prisma.$disconnect());
