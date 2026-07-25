import { PrismaClient } from "@prisma/client";
import argon2 from "argon2";
import dotenv from "dotenv";
import path from "path";

dotenv.config({ path: path.resolve(__dirname, "../.env") });

// Imported after dotenv.config() so FIELD_ENCRYPTION_KEY is already loaded.
import { encryptField } from "../src/lib/crypto";

const prisma = new PrismaClient();

const DEMO_PASSWORD = "Password123!";

async function main() {
  const existing = await prisma.user.findUnique({ where: { email: "admin@sahaj.test" } });
  if (existing) {
    console.log("Demo data already seeded (admin@sahaj.test exists) — skipping to avoid duplicates.");
    console.log("To reseed from scratch, delete the seeded rows first (e.g. via Supabase Table Editor or `prisma studio`).");
    return;
  }

  console.log("Seeding Sahaj-Karya demo data...");

  const passwordHash = await argon2.hash(DEMO_PASSWORD, { type: argon2.argon2id });

  const [development, design, qa, socialMedia] = await Promise.all(
    ["Development", "Design", "QA", "Social Media Management"].map((name) => prisma.sector.upsert({ where: { name }, update: {}, create: { name } }))
  );

  // --- Admin / CEO ---
  const adminEmployee = await prisma.employee.create({
    data: {
      fullName: "Aarav Shrestha",
      nationalId: encryptField("NID-ADMIN-0001"),
      bankAccountNo: encryptField("BANK-ADMIN-0001"),
      sectorId: development.id,
      position: "Chief Executive Officer",
      dateJoined: new Date("2021-01-10"),
      phone: "9800000001",
    },
  });
  const admin = await prisma.user.create({
    data: {
      employeeId: adminEmployee.id,
      email: "admin@sahaj.test",
      passwordHash,
      role: "admin",
      passwordChangedAt: new Date(),
    },
  });

  // --- HR Staff (x2, to demonstrate peer-isolation) ---
  const hrEmployee = await prisma.employee.create({
    data: {
      fullName: "Priya Gurung",
      nationalId: encryptField("NID-HR-0001"),
      bankAccountNo: encryptField("BANK-HR-0001"),
      sectorId: development.id,
      position: "HR Manager",
      dateJoined: new Date("2021-03-01"),
      phone: "9800000002",
    },
  });
  const hr = await prisma.user.create({
    data: { employeeId: hrEmployee.id, email: "hr@sahaj.test", passwordHash, role: "hr_staff", passwordChangedAt: new Date() },
  });

  const hr2Employee = await prisma.employee.create({
    data: {
      fullName: "Bibek Thapa",
      nationalId: encryptField("NID-HR-0002"),
      bankAccountNo: encryptField("BANK-HR-0002"),
      sectorId: development.id,
      position: "HR Executive",
      dateJoined: new Date("2022-02-14"),
      phone: "9800000003",
    },
  });
  await prisma.user.create({
    data: { employeeId: hr2Employee.id, email: "hr2@sahaj.test", passwordHash, role: "hr_staff", passwordChangedAt: new Date() },
  });

  // --- Development sector: manager + employees ---
  const devManagerEmployee = await prisma.employee.create({
    data: {
      fullName: "Sanjay Koirala",
      nationalId: encryptField("NID-MGR-DEV-0001"),
      bankAccountNo: encryptField("BANK-MGR-DEV-0001"),
      sectorId: development.id,
      position: "Engineering Manager",
      dateJoined: new Date("2021-06-01"),
      phone: "9800000004",
    },
  });
  const devManager = await prisma.user.create({
    data: { employeeId: devManagerEmployee.id, email: "manager.dev@sahaj.test", passwordHash, role: "manager", passwordChangedAt: new Date() },
  });
  await prisma.sector.update({ where: { id: development.id }, data: { headManagerId: devManagerEmployee.id } });

  const devEmp1 = await prisma.employee.create({
    data: {
      fullName: "Rabin Tamang",
      nationalId: encryptField("NID-EMP-DEV-0001"),
      bankAccountNo: encryptField("BANK-EMP-DEV-0001"),
      sectorId: development.id,
      managerId: devManagerEmployee.id,
      position: "Software Engineer",
      dateJoined: new Date("2023-01-15"),
      phone: "9800000005",
    },
  });
  const devEmp1User = await prisma.user.create({
    data: { employeeId: devEmp1.id, email: "employee@sahaj.test", passwordHash, role: "employee", passwordChangedAt: new Date() },
  });

  const devEmp2 = await prisma.employee.create({
    data: {
      fullName: "Sarita Rai",
      nationalId: encryptField("NID-EMP-DEV-0002"),
      bankAccountNo: encryptField("BANK-EMP-DEV-0002"),
      sectorId: development.id,
      managerId: devManagerEmployee.id,
      position: "QA Engineer",
      dateJoined: new Date("2023-05-20"),
      phone: "9800000006",
    },
  });
  await prisma.user.create({
    data: { employeeId: devEmp2.id, email: "employee2@sahaj.test", passwordHash, role: "employee", passwordChangedAt: new Date() },
  });

  // --- Design sector: manager + employee (used to demonstrate cross-sector isolation) ---
  const designManagerEmployee = await prisma.employee.create({
    data: {
      fullName: "Alina Basnet",
      nationalId: encryptField("NID-MGR-DESIGN-0001"),
      bankAccountNo: encryptField("BANK-MGR-DESIGN-0001"),
      sectorId: design.id,
      position: "Design Lead",
      dateJoined: new Date("2022-04-11"),
      phone: "9800000007",
    },
  });
  await prisma.user.create({
    data: { employeeId: designManagerEmployee.id, email: "manager.design@sahaj.test", passwordHash, role: "manager", passwordChangedAt: new Date() },
  });
  await prisma.sector.update({ where: { id: design.id }, data: { headManagerId: designManagerEmployee.id } });

  const designEmp = await prisma.employee.create({
    data: {
      fullName: "Kritika Adhikari",
      nationalId: encryptField("NID-EMP-DESIGN-0001"),
      bankAccountNo: encryptField("BANK-EMP-DESIGN-0001"),
      sectorId: design.id,
      managerId: designManagerEmployee.id,
      position: "UI/UX Designer",
      dateJoined: new Date("2023-08-01"),
      phone: "9800000008",
    },
  });
  await prisma.user.create({
    data: { employeeId: designEmp.id, email: "employee3@sahaj.test", passwordHash, role: "employee", passwordChangedAt: new Date() },
  });

  // --- Payroll records ---
  const payrollSeed: [string, number, number, string][] = [
    [adminEmployee.id, 250000, 20000, "25"],
    [hrEmployee.id, 120000, 10000, "20"],
    [hr2Employee.id, 95000, 8000, "15"],
    [devManagerEmployee.id, 150000, 12000, "20"],
    [devEmp1.id, 85000, 5000, "15"],
    [devEmp2.id, 80000, 5000, "15"],
    [designManagerEmployee.id, 130000, 10000, "18"],
    [designEmp.id, 75000, 4000, "12"],
  ];

  for (const [employeeId, baseSalary, allowances, taxBracket] of payrollSeed) {
    await prisma.payrollRecord.create({
      data: {
        employeeId,
        baseSalary: encryptField(String(baseSalary)),
        allowances,
        taxBracket,
        effectiveFrom: new Date("2026-01-01"),
      },
    });
  }

  // --- Sample leave request ---
  await prisma.leaveRequest.create({
    data: {
      employeeId: devEmp1.id,
      type: "annual",
      startDate: new Date("2026-08-01"),
      endDate: new Date("2026-08-03"),
      reason: "Family event",
      status: "pending",
    },
  });

  // --- Sample task ---
  const task = await prisma.task.create({
    data: {
      title: "Implement login rate limiting",
      description: "Add IP + account based rate limiting to the auth endpoints.",
      sectorId: development.id,
      assignedBy: devManager.id,
      assignedTo: devEmp1.id,
      priority: "high",
      deadline: new Date("2026-07-25"),
      status: "in_progress",
    },
  });
  console.log(`Seeded demo task ${task.id}`);

  console.log("\nSeed complete. Demo accounts (all use password: %s):", DEMO_PASSWORD);
  console.table([
    { email: "admin@sahaj.test", role: "admin" },
    { email: "hr@sahaj.test", role: "hr_staff" },
    { email: "hr2@sahaj.test", role: "hr_staff (peer-isolation demo)" },
    { email: "manager.dev@sahaj.test", role: "manager (Development)" },
    { email: "manager.design@sahaj.test", role: "manager (Design)" },
    { email: "employee@sahaj.test", role: "employee (Development)" },
    { email: "employee2@sahaj.test", role: "employee (Development)" },
    { email: "employee3@sahaj.test", role: "employee (Design)" },
  ]);

  void admin;
  void hr;
  void devEmp1User;
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
