import { PrismaClient, UserRole, EmploymentStatus } from "@prisma/client";
import argon2 from "argon2";
import crypto from "crypto";
import dotenv from "dotenv";
import path from "path";
import { authenticator } from "otplib";

dotenv.config({ path: path.resolve(__dirname, "../.env") });

// Imported after dotenv.config() so FIELD_ENCRYPTION_KEY / JWT secrets are already loaded.
import { encryptField, decryptField } from "../src/lib/crypto";
import { buildStorageKey, saveFile } from "../src/lib/storage";
import { recordAudit, AuditActions } from "../src/lib/audit";
import { createDraftBatch, approveBatch, disburseBatch, computeNetPay } from "../src/modules/payroll/payroll.service";

const prisma = new PrismaClient();
const DEMO_PASSWORD = "Password123!";

function addDays(date: Date, days: number): Date {
  const d = new Date(date);
  d.setUTCDate(d.getUTCDate() + days);
  return d;
}

function commentFor(rating: number): string {
  if (rating >= 5) return "Outstanding performance; consistently exceeds expectations.";
  if (rating >= 4) return "Strong performance; meets and often exceeds expectations.";
  if (rating >= 3) return "Solid performance; meets expectations with room to grow.";
  return "Below expectations; a performance improvement plan is recommended.";
}

interface EmployeeSeed {
  fullName: string;
  nidSuffix: string;
  bankSuffix: string;
  sectorId: string;
  managerId?: string;
  position: string;
  dateJoined: string;
  phone: string;
  email: string;
  role: UserRole;
  employmentStatus?: EmploymentStatus;
  userActive?: boolean;
}

async function main() {
  const marker = await prisma.user.findUnique({ where: { email: "qa.manager@sahaj.test" } });
  if (marker) {
    console.log("Bulk demo data already seeded (qa.manager@sahaj.test exists) — skipping to avoid duplicates.");
    return;
  }

  console.log("Seeding bulk demo data for Sahaj-Karya...");

  const passwordHash = await argon2.hash(DEMO_PASSWORD, { type: argon2.argon2id });

  async function createEmployeeWithUser(opts: EmployeeSeed) {
    const employee = await prisma.employee.create({
      data: {
        fullName: opts.fullName,
        nationalId: encryptField(opts.nidSuffix),
        bankAccountNo: encryptField(opts.bankSuffix),
        sectorId: opts.sectorId,
        managerId: opts.managerId,
        position: opts.position,
        dateJoined: new Date(opts.dateJoined),
        phone: opts.phone,
        employmentStatus: opts.employmentStatus ?? "active",
      },
    });
    const user = await prisma.user.create({
      data: {
        employeeId: employee.id,
        email: opts.email,
        passwordHash,
        role: opts.role,
        passwordChangedAt: new Date(),
        isActive: opts.userActive ?? true,
      },
    });
    return { employee, user };
  }

  // ---------------------------------------------------------------------
  // Existing sectors / legit accounts from seed.ts
  // ---------------------------------------------------------------------
  const [development, design, qa, socialMedia] = await Promise.all(
    ["Development", "Design", "QA", "Social Media Management"].map((name) =>
      prisma.sector.findUniqueOrThrow({ where: { name } })
    )
  );

  const fetchByEmail = (email: string) =>
    prisma.user.findUniqueOrThrow({ where: { email }, include: { employee: true } });

  const [admin, hr, hr2, devManager, devEmp1, devEmp2, designManager, designEmp] = await Promise.all([
    fetchByEmail("admin@sahaj.test"),
    fetchByEmail("hr@sahaj.test"),
    fetchByEmail("hr2@sahaj.test"),
    fetchByEmail("manager.dev@sahaj.test"),
    fetchByEmail("employee@sahaj.test"),
    fetchByEmail("employee2@sahaj.test"),
    fetchByEmail("manager.design@sahaj.test"),
    fetchByEmail("employee3@sahaj.test"),
  ]);

  // ---------------------------------------------------------------------
  // New employees: fill out QA + Social Media sectors, add depth to Dev/Design
  // ---------------------------------------------------------------------
  const qaManager = await createEmployeeWithUser({
    fullName: "Manisha Karki",
    nidSuffix: "NID-MGR-QA-0001",
    bankSuffix: "BANK-MGR-QA-0001",
    sectorId: qa.id,
    position: "QA Lead",
    dateJoined: "2022-09-01",
    phone: "9800000009",
    email: "qa.manager@sahaj.test",
    role: "manager",
  });
  await prisma.sector.update({ where: { id: qa.id }, data: { headManagerId: qaManager.employee.id } });

  const qaEmp1 = await createEmployeeWithUser({
    fullName: "Dipesh Lama",
    nidSuffix: "NID-EMP-QA-0001",
    bankSuffix: "BANK-EMP-QA-0001",
    sectorId: qa.id,
    managerId: qaManager.employee.id,
    position: "QA Engineer",
    dateJoined: "2023-11-10",
    phone: "9800000010",
    email: "qa.employee1@sahaj.test",
    role: "employee",
  });
  const qaEmp2 = await createEmployeeWithUser({
    fullName: "Anjali Shah",
    nidSuffix: "NID-EMP-QA-0002",
    bankSuffix: "BANK-EMP-QA-0002",
    sectorId: qa.id,
    managerId: qaManager.employee.id,
    position: "QA Engineer",
    dateJoined: "2024-02-20",
    phone: "9800000011",
    email: "qa.employee2@sahaj.test",
    role: "employee",
  });
  const qaEmp3 = await createEmployeeWithUser({
    fullName: "Suresh Magar",
    nidSuffix: "NID-EMP-QA-0003",
    bankSuffix: "BANK-EMP-QA-0003",
    sectorId: qa.id,
    managerId: qaManager.employee.id,
    position: "QA Analyst",
    dateJoined: "2024-06-15",
    phone: "9800000012",
    email: "qa.employee3@sahaj.test",
    role: "employee",
    employmentStatus: "on_leave",
  });

  const smManager = await createEmployeeWithUser({
    fullName: "Nabin Bhattarai",
    nidSuffix: "NID-MGR-SM-0001",
    bankSuffix: "BANK-MGR-SM-0001",
    sectorId: socialMedia.id,
    position: "Social Media Lead",
    dateJoined: "2022-11-01",
    phone: "9800000013",
    email: "social.manager@sahaj.test",
    role: "manager",
  });
  await prisma.sector.update({ where: { id: socialMedia.id }, data: { headManagerId: smManager.employee.id } });

  const smEmp1 = await createEmployeeWithUser({
    fullName: "Pooja Tiwari",
    nidSuffix: "NID-EMP-SM-0001",
    bankSuffix: "BANK-EMP-SM-0001",
    sectorId: socialMedia.id,
    managerId: smManager.employee.id,
    position: "Content Strategist",
    dateJoined: "2023-07-01",
    phone: "9800000014",
    email: "social.employee1@sahaj.test",
    role: "employee",
  });
  const smEmp2 = await createEmployeeWithUser({
    fullName: "Rojan Shrestha",
    nidSuffix: "NID-EMP-SM-0002",
    bankSuffix: "BANK-EMP-SM-0002",
    sectorId: socialMedia.id,
    managerId: smManager.employee.id,
    position: "Social Media Executive",
    dateJoined: "2024-01-10",
    phone: "9800000015",
    email: "social.employee2@sahaj.test",
    role: "employee",
  });
  const smEmp3 = await createEmployeeWithUser({
    fullName: "Deepak Rana",
    nidSuffix: "NID-EMP-SM-0003",
    bankSuffix: "BANK-EMP-SM-0003",
    sectorId: socialMedia.id,
    managerId: smManager.employee.id,
    position: "Social Media Executive",
    dateJoined: "2022-05-01",
    phone: "9800000016",
    email: "social.employee3@sahaj.test",
    role: "employee",
    employmentStatus: "terminated",
    userActive: false,
  });

  const devEmp3 = await createEmployeeWithUser({
    fullName: "Anish Bajracharya",
    nidSuffix: "NID-EMP-DEV-0003",
    bankSuffix: "BANK-EMP-DEV-0003",
    sectorId: development.id,
    managerId: devManager.employee!.id,
    position: "Software Engineer",
    dateJoined: "2024-09-01",
    phone: "9800000017",
    email: "dev.employee3@sahaj.test",
    role: "employee",
  });
  const devEmp4 = await createEmployeeWithUser({
    fullName: "Sujata Maharjan",
    nidSuffix: "NID-EMP-DEV-0004",
    bankSuffix: "BANK-EMP-DEV-0004",
    sectorId: development.id,
    managerId: devManager.employee!.id,
    position: "Backend Engineer",
    dateJoined: "2025-01-15",
    phone: "9800000018",
    email: "dev.employee4@sahaj.test",
    role: "employee",
  });

  const designEmp2 = await createEmployeeWithUser({
    fullName: "Nikita Shrestha",
    nidSuffix: "NID-EMP-DESIGN-0002",
    bankSuffix: "BANK-EMP-DESIGN-0002",
    sectorId: design.id,
    managerId: designManager.employee!.id,
    position: "Graphic Designer",
    dateJoined: "2024-10-01",
    phone: "9800000019",
    email: "design.employee2@sahaj.test",
    role: "employee",
  });

  console.log("Created 11 new employees across QA, Social Media, Development and Design.");

  // ---------------------------------------------------------------------
  // Payroll: initial records for new employees
  // ---------------------------------------------------------------------
  async function createPayrollRecord(employeeId: string, baseSalary: number, allowances: number, taxBracket: string, effectiveFrom: string) {
    return prisma.payrollRecord.create({
      data: { employeeId, baseSalary: encryptField(String(baseSalary)), allowances, taxBracket, effectiveFrom: new Date(effectiveFrom) },
    });
  }

  await Promise.all([
    createPayrollRecord(qaManager.employee.id, 135000, 11000, "18", "2026-01-01"),
    createPayrollRecord(qaEmp1.employee.id, 78000, 4500, "12", "2026-01-01"),
    createPayrollRecord(qaEmp2.employee.id, 76000, 4500, "12", "2026-01-01"),
    createPayrollRecord(qaEmp3.employee.id, 72000, 4000, "10", "2026-01-01"),
    createPayrollRecord(smManager.employee.id, 125000, 9500, "17", "2026-01-01"),
    createPayrollRecord(smEmp1.employee.id, 70000, 4000, "10", "2026-01-01"),
    createPayrollRecord(smEmp2.employee.id, 68000, 3500, "10", "2026-01-01"),
    createPayrollRecord(smEmp3.employee.id, 65000, 3000, "8", "2026-01-01"),
    createPayrollRecord(devEmp3.employee.id, 88000, 5500, "15", "2026-01-01"),
    createPayrollRecord(devEmp4.employee.id, 92000, 6000, "15", "2026-01-01"),
    createPayrollRecord(designEmp2.employee.id, 74000, 4200, "12", "2026-01-01"),
  ]);
  console.log("Seeded initial payroll records for new employees.");

  // ---------------------------------------------------------------------
  // Leave requests (mixed types/status; approved ranges tracked for attendance)
  // ---------------------------------------------------------------------
  const approvedLeaveRanges: Record<string, { start: Date; end: Date }[]> = {};
  function trackApprovedLeave(employeeId: string, start: string, end: string) {
    (approvedLeaveRanges[employeeId] ??= []).push({ start: new Date(start), end: new Date(end) });
  }

  interface LeaveSeed {
    employeeId: string;
    type: "sick" | "annual" | "unpaid" | "other";
    start: string;
    end: string;
    reason: string;
    status: "pending" | "approved" | "rejected";
    approvedBy?: string;
  }

  const leaveSeeds: LeaveSeed[] = [
    { employeeId: devEmp1.employee!.id, type: "sick", start: "2026-03-10", end: "2026-03-11", reason: "Flu", status: "approved", approvedBy: devManager.id },
    { employeeId: devEmp2.employee!.id, type: "unpaid", start: "2026-05-12", end: "2026-05-14", reason: "Family matter", status: "approved", approvedBy: devManager.id },
    { employeeId: devEmp2.employee!.id, type: "annual", start: "2026-09-01", end: "2026-09-05", reason: "Vacation", status: "pending" },
    { employeeId: designEmp.employee!.id, type: "sick", start: "2026-02-14", end: "2026-02-15", reason: "Fever", status: "approved", approvedBy: designManager.id },
    { employeeId: designEmp.employee!.id, type: "annual", start: "2026-08-10", end: "2026-08-12", reason: "Trip", status: "pending" },
    { employeeId: devManager.employee!.id, type: "annual", start: "2026-04-20", end: "2026-04-24", reason: "Family event", status: "approved", approvedBy: hr.id },
    { employeeId: designManager.employee!.id, type: "sick", start: "2026-03-05", end: "2026-03-05", reason: "Migraine", status: "approved", approvedBy: hr.id },
    { employeeId: qaEmp1.employee.id, type: "annual", start: "2026-02-01", end: "2026-02-03", reason: "Travel", status: "approved", approvedBy: qaManager.user.id },
    { employeeId: qaEmp2.employee.id, type: "unpaid", start: "2026-04-10", end: "2026-04-11", reason: "Personal", status: "rejected", approvedBy: qaManager.user.id },
    { employeeId: qaEmp3.employee.id, type: "sick", start: "2026-07-01", end: "2026-07-31", reason: "Extended medical leave", status: "approved", approvedBy: qaManager.user.id },
    { employeeId: smEmp1.employee.id, type: "annual", start: "2026-08-15", end: "2026-08-18", reason: "Personal trip", status: "pending" },
    { employeeId: smEmp2.employee.id, type: "sick", start: "2026-05-22", end: "2026-05-22", reason: "Not feeling well", status: "approved", approvedBy: smManager.user.id },
    { employeeId: devEmp3.employee.id, type: "other", start: "2026-08-05", end: "2026-08-06", reason: "Personal reasons", status: "pending" },
    { employeeId: devEmp4.employee.id, type: "annual", start: "2026-06-10", end: "2026-06-12", reason: "Festival", status: "approved", approvedBy: devManager.id },
    { employeeId: designEmp2.employee.id, type: "sick", start: "2026-04-02", end: "2026-04-03", reason: "Cold", status: "approved", approvedBy: designManager.id },
    { employeeId: qaManager.employee.id, type: "annual", start: "2026-07-10", end: "2026-07-12", reason: "Rest", status: "approved", approvedBy: hr2.id },
    { employeeId: smManager.employee.id, type: "unpaid", start: "2026-08-20", end: "2026-08-22", reason: "Personal", status: "pending" },
  ];

  for (const leave of leaveSeeds) {
    await prisma.leaveRequest.create({
      data: {
        employeeId: leave.employeeId,
        type: leave.type,
        startDate: new Date(leave.start),
        endDate: new Date(leave.end),
        reason: leave.reason,
        status: leave.status,
        approvedBy: leave.approvedBy ?? null,
      },
    });
    if (leave.status === "approved") trackApprovedLeave(leave.employeeId, leave.start, leave.end);
  }
  console.log(`Seeded ${leaveSeeds.length} leave requests.`);

  // ---------------------------------------------------------------------
  // Performance reviews
  // ---------------------------------------------------------------------
  const reviewPairs: { employeeId: string; reviewerId: string; rating1: number; rating2?: number }[] = [
    { employeeId: devEmp1.employee!.id, reviewerId: devManager.id, rating1: 4, rating2: 4 },
    { employeeId: devEmp2.employee!.id, reviewerId: devManager.id, rating1: 4, rating2: 5 },
    { employeeId: devEmp3.employee.id, reviewerId: devManager.id, rating1: 3, rating2: 3 },
    { employeeId: devEmp4.employee.id, reviewerId: devManager.id, rating1: 4, rating2: 5 },
    { employeeId: designEmp.employee!.id, reviewerId: designManager.id, rating1: 4, rating2: 4 },
    { employeeId: designEmp2.employee.id, reviewerId: designManager.id, rating1: 3, rating2: 4 },
    { employeeId: qaEmp1.employee.id, reviewerId: qaManager.user.id, rating1: 4, rating2: 4 },
    { employeeId: qaEmp2.employee.id, reviewerId: qaManager.user.id, rating1: 3, rating2: 3 },
    { employeeId: qaEmp3.employee.id, reviewerId: qaManager.user.id, rating1: 3, rating2: 3 },
    { employeeId: smEmp1.employee.id, reviewerId: smManager.user.id, rating1: 4, rating2: 4 },
    { employeeId: smEmp2.employee.id, reviewerId: smManager.user.id, rating1: 3, rating2: 3 },
    { employeeId: smEmp3.employee.id, reviewerId: smManager.user.id, rating1: 2 }, // terminated before H1 2026 cycle
    { employeeId: devManager.employee!.id, reviewerId: hr.id, rating1: 5, rating2: 5 },
    { employeeId: designManager.employee!.id, reviewerId: hr.id, rating1: 4, rating2: 4 },
    { employeeId: qaManager.employee.id, reviewerId: hr.id, rating1: 4, rating2: 5 },
    { employeeId: smManager.employee.id, reviewerId: hr.id, rating1: 3, rating2: 4 },
    { employeeId: hr.employee!.id, reviewerId: admin.id, rating1: 4, rating2: 4 },
    { employeeId: hr2.employee!.id, reviewerId: admin.id, rating1: 4, rating2: 4 },
  ];

  let reviewCount = 0;
  for (const pair of reviewPairs) {
    await prisma.performanceReview.create({
      data: { employeeId: pair.employeeId, reviewerId: pair.reviewerId, period: "2025-H2", rating: pair.rating1, comments: commentFor(pair.rating1) },
    });
    reviewCount++;
    if (pair.rating2 !== undefined) {
      await prisma.performanceReview.create({
        data: { employeeId: pair.employeeId, reviewerId: pair.reviewerId, period: "2026-H1", rating: pair.rating2, comments: commentFor(pair.rating2) },
      });
      reviewCount++;
    }
  }
  console.log(`Seeded ${reviewCount} performance reviews.`);

  // ---------------------------------------------------------------------
  // Disciplinary cases
  // ---------------------------------------------------------------------
  const disciplinaryCases = [
    {
      employeeId: smEmp3.employee.id,
      filedBy: smManager.user.id,
      category: "Policy Violation",
      description:
        "Repeated failure to meet content publishing deadlines despite prior warnings; unauthorized use of company social media credentials for personal posts.",
      status: "closed" as const,
      createdAt: "2026-04-01",
    },
    {
      employeeId: qaEmp3.employee.id,
      filedBy: qaManager.user.id,
      category: "Attendance",
      description: "Extended unexplained absence prior to the approved leave request; documentation requested and later provided.",
      status: "closed" as const,
      createdAt: "2026-06-20",
    },
    {
      employeeId: smEmp2.employee.id,
      filedBy: smManager.user.id,
      category: "Conduct",
      description: "Complaint regarding inappropriate tone in client-facing social media replies; coaching provided.",
      status: "investigating" as const,
      createdAt: "2026-06-05",
    },
    {
      employeeId: qaEmp2.employee.id,
      filedBy: qaManager.user.id,
      category: "Policy Violation",
      description: "Minor breach of data-handling policy — shared an internal QA report link externally; access review completed, no data exposure confirmed.",
      status: "closed" as const,
      createdAt: "2026-04-15",
    },
    {
      employeeId: devEmp4.employee.id,
      filedBy: devManager.id,
      category: "Attendance",
      description: "Pattern of late check-ins over a two-week period; verbal counseling given.",
      status: "open" as const,
      createdAt: "2026-07-15",
    },
  ];

  for (const c of disciplinaryCases) {
    await prisma.disciplinaryCase.create({
      data: {
        employeeId: c.employeeId,
        filedBy: c.filedBy,
        category: c.category,
        description: encryptField(c.description),
        status: c.status,
        createdAt: new Date(c.createdAt),
      },
    });
  }
  console.log(`Seeded ${disciplinaryCases.length} disciplinary cases.`);

  // ---------------------------------------------------------------------
  // Documents (id_proof, contract, certificate) — real files written to disk
  // ---------------------------------------------------------------------
  async function seedDocument(employeeId: string, docType: "id_proof" | "contract" | "certificate", label: string, uploadedBy: string, isVerified: boolean) {
    const storageKey = buildStorageKey();
    const content = `Sahaj-Karya — ${label}\nEmployee ID: ${employeeId}\nGenerated: ${new Date().toISOString()}`;
    await saveFile(storageKey, Buffer.from(content, "utf8"));
    return prisma.document.create({
      data: {
        employeeId,
        docType,
        storageKey,
        originalName: `${label.toLowerCase().replace(/\s+/g, "-")}.pdf`,
        mimeType: "application/pdf",
        sizeBytes: Buffer.byteLength(content),
        uploadedBy,
        isVerified,
      },
    });
  }

  const allLegitEmployees = [
    { id: admin.employee!.id, recent: false },
    { id: hr.employee!.id, recent: false },
    { id: hr2.employee!.id, recent: false },
    { id: devManager.employee!.id, recent: false },
    { id: devEmp1.employee!.id, recent: false },
    { id: devEmp2.employee!.id, recent: false },
    { id: designManager.employee!.id, recent: false },
    { id: designEmp.employee!.id, recent: false },
    { id: qaManager.employee.id, recent: false },
    { id: qaEmp1.employee.id, recent: false },
    { id: qaEmp2.employee.id, recent: false },
    { id: qaEmp3.employee.id, recent: true },
    { id: smManager.employee.id, recent: false },
    { id: smEmp1.employee.id, recent: false },
    { id: smEmp2.employee.id, recent: false },
    { id: smEmp3.employee.id, recent: false },
    { id: devEmp3.employee.id, recent: true },
    { id: devEmp4.employee.id, recent: true },
    { id: designEmp2.employee.id, recent: true },
  ];

  let documentCount = 0;
  for (const emp of allLegitEmployees) {
    await seedDocument(emp.id, "id_proof", "National ID Proof", hr.id, !emp.recent);
    await seedDocument(emp.id, "contract", "Employment Contract", hr.id, true);
    documentCount += 2;
  }
  const certificateFor = [devManager.employee!.id, designManager.employee!.id, qaManager.employee.id, smManager.employee.id, devEmp1.employee!.id, devEmp4.employee.id];
  for (const employeeId of certificateFor) {
    await seedDocument(employeeId, "certificate", "Professional Certification", hr.id, true);
    documentCount++;
  }
  console.log(`Seeded ${documentCount} documents (id_proof/contract/certificate).`);

  // ---------------------------------------------------------------------
  // Tasks + submissions
  // ---------------------------------------------------------------------
  interface TaskSeed {
    title: string;
    description?: string;
    sectorId: string;
    assignedByUserId: string;
    assignedToEmployeeId: string;
    priority: "low" | "medium" | "high";
    deadline: string;
    status: "pending" | "in_progress" | "submitted" | "approved" | "rejected";
    submission?: {
      notes?: string;
      withFile?: boolean;
      reviewStatus: "pending" | "approved" | "changes_requested" | "rejected";
      reviewedBy?: string;
      reviewComment?: string;
    };
  }

  const taskSeeds: TaskSeed[] = [
    {
      title: "Refactor JWT rotation logic",
      description: "Ensure refresh token reuse detection invalidates the whole token family.",
      sectorId: development.id,
      assignedByUserId: devManager.id,
      assignedToEmployeeId: devEmp1.employee!.id,
      priority: "high",
      deadline: "2026-03-15",
      status: "approved",
      submission: { notes: "Rotated refresh tokens now invalidate the prior family on reuse detection.", withFile: true, reviewStatus: "approved", reviewedBy: devManager.id, reviewComment: "Solid work, merged." },
    },
    {
      title: "Write E2E tests for payroll batch flow",
      sectorId: development.id,
      assignedByUserId: devManager.id,
      assignedToEmployeeId: devEmp2.employee!.id,
      priority: "medium",
      deadline: "2026-08-15",
      status: "submitted",
      submission: { notes: "Added Cypress specs covering draft/approve/disburse.", withFile: true, reviewStatus: "pending" },
    },
    {
      title: "Set up CI pipeline caching",
      sectorId: development.id,
      assignedByUserId: devManager.id,
      assignedToEmployeeId: devEmp3.employee.id,
      priority: "low",
      deadline: "2026-08-20",
      status: "pending",
    },
    {
      title: "Add Redis-based rate limiter fallback",
      sectorId: development.id,
      assignedByUserId: devManager.id,
      assignedToEmployeeId: devEmp4.employee.id,
      priority: "high",
      deadline: "2026-07-10",
      status: "in_progress",
      submission: { notes: "Initial implementation attached.", withFile: true, reviewStatus: "changes_requested", reviewedBy: devManager.id, reviewComment: "Fallback doesn't handle Redis reconnect — please add retry logic." },
    },
    {
      title: "Fix XSS in task notes rendering",
      sectorId: development.id,
      assignedByUserId: devManager.id,
      assignedToEmployeeId: devEmp1.employee!.id,
      priority: "high",
      deadline: "2026-06-01",
      status: "in_progress",
      submission: { notes: "Sanitization added on the client and server.", withFile: true, reviewStatus: "changes_requested", reviewedBy: devManager.id, reviewComment: "Sanitization missing on nested fields, please rework." },
    },
    {
      title: "Submit updated national ID copy for compliance audit",
      sectorId: development.id,
      assignedByUserId: hr.id,
      assignedToEmployeeId: devEmp2.employee!.id,
      priority: "medium",
      deadline: "2026-05-01",
      status: "approved",
      submission: { notes: "Uploaded scanned copy.", reviewStatus: "approved", reviewedBy: hr.id, reviewComment: "Received, thank you." },
    },
    {
      title: "Complete annual security awareness training",
      sectorId: development.id,
      assignedByUserId: hr2.id,
      assignedToEmployeeId: devEmp3.employee.id,
      priority: "low",
      deadline: "2026-08-01",
      status: "submitted",
      submission: { notes: "Completed training module, certificate attached.", withFile: true, reviewStatus: "pending" },
    },
    {
      title: "Redesign onboarding flow wireframes",
      sectorId: design.id,
      assignedByUserId: designManager.id,
      assignedToEmployeeId: designEmp.employee!.id,
      priority: "high",
      deadline: "2026-04-01",
      status: "approved",
      submission: { notes: "Wireframes covering the new hire onboarding journey.", withFile: true, reviewStatus: "approved", reviewedBy: designManager.id, reviewComment: "Great direction, approved for dev handoff." },
    },
    {
      title: "Create Q3 social banner templates",
      sectorId: design.id,
      assignedByUserId: designManager.id,
      assignedToEmployeeId: designEmp2.employee.id,
      priority: "medium",
      deadline: "2026-07-05",
      status: "in_progress",
      submission: { notes: "First draft of banner templates.", withFile: true, reviewStatus: "changes_requested", reviewedBy: designManager.id, reviewComment: "Please align with the updated brand palette." },
    },
    {
      title: "Accessibility audit of dashboard components",
      sectorId: design.id,
      assignedByUserId: designManager.id,
      assignedToEmployeeId: designEmp.employee!.id,
      priority: "medium",
      deadline: "2026-08-10",
      status: "submitted",
      submission: { notes: "Audit report attached, several contrast issues found.", withFile: true, reviewStatus: "pending" },
    },
    {
      title: "Update brand style guide",
      sectorId: design.id,
      assignedByUserId: designManager.id,
      assignedToEmployeeId: designEmp2.employee.id,
      priority: "low",
      deadline: "2026-08-25",
      status: "pending",
    },
    {
      title: "Write regression suite for payroll module",
      sectorId: qa.id,
      assignedByUserId: qaManager.user.id,
      assignedToEmployeeId: qaEmp1.employee.id,
      priority: "high",
      deadline: "2026-04-15",
      status: "approved",
      submission: { notes: "Regression suite covering batch lifecycle and edge cases.", withFile: true, reviewStatus: "approved", reviewedBy: qaManager.user.id, reviewComment: "Coverage looks thorough." },
    },
    {
      title: "Automate leave-request API tests",
      sectorId: qa.id,
      assignedByUserId: qaManager.user.id,
      assignedToEmployeeId: qaEmp2.employee.id,
      priority: "medium",
      deadline: "2026-06-20",
      status: "in_progress",
      submission: { notes: "Automated the approve/reject flows.", withFile: true, reviewStatus: "changes_requested", reviewedBy: qaManager.user.id, reviewComment: "Missing edge cases for the reject flow." },
    },
    {
      title: "Manual test pass — attendance module edge cases",
      sectorId: qa.id,
      assignedByUserId: qaManager.user.id,
      assignedToEmployeeId: qaEmp3.employee.id,
      priority: "medium",
      deadline: "2026-08-05",
      status: "pending",
    },
    {
      title: "Investigate flaky CI test failures",
      sectorId: qa.id,
      assignedByUserId: qaManager.user.id,
      assignedToEmployeeId: qaEmp1.employee.id,
      priority: "high",
      deadline: "2026-05-20",
      status: "rejected",
      submission: { notes: "Findings attached.", reviewStatus: "rejected", reviewedBy: qaManager.user.id, reviewComment: "Root cause not identified — please dig deeper before resubmitting." },
    },
    {
      title: "Load test the disbursement endpoint",
      sectorId: qa.id,
      assignedByUserId: qaManager.user.id,
      assignedToEmployeeId: qaEmp2.employee.id,
      priority: "high",
      deadline: "2026-08-12",
      status: "submitted",
      submission: { notes: "Load test report attached.", withFile: true, reviewStatus: "pending" },
    },
    {
      title: "Draft Q3 content calendar",
      sectorId: socialMedia.id,
      assignedByUserId: smManager.user.id,
      assignedToEmployeeId: smEmp1.employee.id,
      priority: "medium",
      deadline: "2026-06-25",
      status: "approved",
      submission: { notes: "Content calendar for July-September.", withFile: true, reviewStatus: "approved", reviewedBy: smManager.user.id, reviewComment: "Approved, great variety." },
    },
    {
      title: "Respond to backlog of customer DMs",
      sectorId: socialMedia.id,
      assignedByUserId: smManager.user.id,
      assignedToEmployeeId: smEmp2.employee.id,
      priority: "low",
      deadline: "2026-07-20",
      status: "in_progress",
      submission: { notes: "Cleared about half of the backlog.", reviewStatus: "changes_requested", reviewedBy: smManager.user.id, reviewComment: "A few replies need a friendlier tone — please revise." },
    },
    {
      title: "Analyze engagement metrics for June campaign",
      sectorId: socialMedia.id,
      assignedByUserId: smManager.user.id,
      assignedToEmployeeId: smEmp1.employee.id,
      priority: "medium",
      deadline: "2026-08-01",
      status: "submitted",
      submission: { notes: "Engagement report attached.", withFile: true, reviewStatus: "pending" },
    },
    {
      title: "Publish scheduled posts for April campaign",
      sectorId: socialMedia.id,
      assignedByUserId: smManager.user.id,
      assignedToEmployeeId: smEmp3.employee.id,
      priority: "low",
      deadline: "2026-04-10",
      status: "rejected",
      submission: { notes: "Posts published as scheduled.", reviewStatus: "rejected", reviewedBy: smManager.user.id, reviewComment: "Posts published without required approval sign-off." },
    },
    {
      title: "Complete compliance e-learning module",
      sectorId: development.id,
      assignedByUserId: hr.id,
      assignedToEmployeeId: devEmp1.employee!.id,
      priority: "low",
      deadline: "2026-03-01",
      status: "approved",
      submission: { notes: "Module completed.", reviewStatus: "approved", reviewedBy: hr.id, reviewComment: "Completion confirmed." },
    },
    {
      title: "Update emergency contact information in HR system",
      sectorId: development.id,
      assignedByUserId: hr2.id,
      assignedToEmployeeId: devEmp2.employee!.id,
      priority: "low",
      deadline: "2026-08-30",
      status: "pending",
    },
    {
      title: "Sign updated NDA addendum",
      sectorId: development.id,
      assignedByUserId: hr.id,
      assignedToEmployeeId: devEmp3.employee.id,
      priority: "medium",
      deadline: "2026-07-15",
      status: "submitted",
      submission: { notes: "Signed copy attached.", withFile: true, reviewStatus: "pending" },
    },
    {
      title: "Provide bank details verification document",
      sectorId: development.id,
      assignedByUserId: hr2.id,
      assignedToEmployeeId: devEmp4.employee.id,
      priority: "medium",
      deadline: "2026-06-05",
      status: "approved",
      submission: { notes: "Bank statement attached.", withFile: true, reviewStatus: "approved", reviewedBy: hr2.id, reviewComment: "Verified." },
    },
  ];

  for (const t of taskSeeds) {
    const task = await prisma.task.create({
      data: {
        title: t.title,
        description: t.description,
        sectorId: t.sectorId,
        assignedBy: t.assignedByUserId,
        assignedTo: t.assignedToEmployeeId,
        priority: t.priority,
        deadline: new Date(t.deadline),
        status: t.status,
      },
    });
    if (t.submission) {
      let fileStorageKey: string | undefined;
      if (t.submission.withFile) {
        fileStorageKey = buildStorageKey();
        await saveFile(fileStorageKey, Buffer.from(`Deliverable for: ${t.title}\n${t.submission.notes ?? ""}`, "utf8"));
      }
      await prisma.taskSubmission.create({
        data: {
          taskId: task.id,
          submittedBy: t.assignedToEmployeeId,
          fileStorageKey,
          notes: t.submission.notes,
          reviewStatus: t.submission.reviewStatus,
          reviewedBy: t.submission.reviewedBy,
          reviewComment: t.submission.reviewComment,
        },
      });
    }
  }
  console.log(`Seeded ${taskSeeds.length} tasks (manager-assigned and HR-assigned) with matching submissions.`);

  // ---------------------------------------------------------------------
  // Attendance: ~6 trailing weeks of check-in/check-out per active employee
  // ---------------------------------------------------------------------
  const today = new Date();
  const attendanceEnd = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - 1));
  const attendanceStart = addDays(attendanceEnd, -41);

  async function seedAttendance(employeeId: string) {
    const skipRanges = approvedLeaveRanges[employeeId] ?? [];
    const rows: { employeeId: string; date: Date; checkIn: Date; checkOut: Date | null }[] = [];
    for (let d = new Date(attendanceStart); d <= attendanceEnd; d = addDays(d, 1)) {
      const dow = d.getUTCDay();
      if (dow === 0 || dow === 6) continue;
      if (skipRanges.some((r) => d >= r.start && d <= r.end)) continue;
      if (Math.random() < 0.05) continue;

      const y = d.getUTCFullYear();
      const m = d.getUTCMonth();
      const day = d.getUTCDate();
      const checkIn = new Date(Date.UTC(y, m, day, 9, Math.floor(Math.random() * 30)));
      const checkOut = Math.random() > 0.08 ? new Date(Date.UTC(y, m, day, 17 + Math.floor(Math.random() * 2), Math.floor(Math.random() * 60))) : null;
      rows.push({ employeeId, date: new Date(Date.UTC(y, m, day)), checkIn, checkOut });
    }
    if (rows.length) await prisma.attendance.createMany({ data: rows });
    return rows.length;
  }

  const activeEmployeeIds = allLegitEmployees.filter((e) => e.id !== smEmp3.employee.id).map((e) => e.id);
  let attendanceCount = 0;
  for (const employeeId of activeEmployeeIds) {
    attendanceCount += await seedAttendance(employeeId);
  }
  console.log(`Seeded ${attendanceCount} attendance (check-in/check-out) records.`);

  // ---------------------------------------------------------------------
  // Payroll batches: March (manual partial_failure) then April..August via
  // the real service (draft -> approve -> disburse), rotating maker/checker.
  // Bonus bump payroll records are inserted between May and June so
  // computeNetPay's "latest record" lookup stays chronologically correct.
  // ---------------------------------------------------------------------
  const marchEmployees = [devManager.employee!.id, devEmp1.employee!.id, devEmp2.employee!.id, designManager.employee!.id, designEmp.employee!.id];
  const marchBatch = await prisma.payrollBatch.create({
    data: {
      period: "2026-03",
      runBy: hr.id,
      approvedBy: admin.id,
      status: "partial_failure",
      createdAt: new Date("2026-03-25T09:00:00Z"),
      approvedAt: new Date("2026-03-26T09:00:00Z"),
      disbursedAt: new Date("2026-03-27T09:00:00Z"),
    },
  });
  for (const employeeId of marchEmployees) {
    const { net } = await computeNetPay(employeeId, "2026-03");
    const idempotencyKey = `${marchBatch.id}:${employeeId}:2026-03`;
    const isFailure = employeeId === devEmp2.employee!.id;
    await prisma.payrollTransaction.create({
      data: {
        batchId: marchBatch.id,
        employeeId,
        amount: net,
        idempotencyKey,
        status: isFailure ? "failed" : "success",
        gatewayRefId: isFailure ? null : `ESEWA-${crypto.createHash("sha256").update(idempotencyKey).digest("hex").slice(0, 16)}`,
        failureReason: isFailure ? "Gateway timeout — please retry" : null,
      },
    });
  }
  console.log("Seeded March 2026 payroll batch (partial_failure, manual).");

  async function runPayrollPeriod(period: string, runBy: string, approvedBy?: string, disburseBy?: string) {
    const batch = await createDraftBatch(period, runBy);
    await recordAudit({ actorId: runBy, action: AuditActions.RUN_PAYROLL, resourceType: "payroll_batch", resourceId: batch.id, metadata: { period } });

    if (!approvedBy) return batch;
    await approveBatch(batch.id, approvedBy);
    await recordAudit({ actorId: approvedBy, action: AuditActions.APPROVE_PAYROLL, resourceType: "payroll_batch", resourceId: batch.id });

    if (!disburseBy) return prisma.payrollBatch.findUniqueOrThrow({ where: { id: batch.id }, include: { transactions: true } });
    const disbursed = await disburseBatch(batch.id, disburseBy);
    await recordAudit({ actorId: disburseBy, action: AuditActions.DISBURSE_PAYROLL, resourceType: "payroll_batch", resourceId: batch.id, metadata: { status: disbursed.status } });
    return disbursed;
  }

  await runPayrollPeriod("2026-04", hr.id, admin.id, hr2.id);
  console.log("Ran April 2026 payroll batch (completed).");

  await runPayrollPeriod("2026-05", hr2.id, hr.id, admin.id);
  console.log("Ran May 2026 payroll batch (completed) — includes an unpaid-leave deduction.");

  // Mid-year bonus bump — must run after May so historical periods keep
  // using the pre-bonus salary (computeNetPay always uses the latest record).
  async function addBonus(employeeId: string, allowanceIncrease: number, effectiveFrom: string) {
    const latest = await prisma.payrollRecord.findFirstOrThrow({ where: { employeeId }, orderBy: { effectiveFrom: "desc" } });
    const baseSalary = decryptField(latest.baseSalary);
    const newAllowances = Number(latest.allowances) + allowanceIncrease;
    return prisma.payrollRecord.create({
      data: { employeeId, baseSalary: encryptField(baseSalary), allowances: newAllowances, taxBracket: latest.taxBracket, effectiveFrom: new Date(effectiveFrom) },
    });
  }

  await Promise.all([
    addBonus(devEmp1.employee!.id, 20000, "2026-06-01"),
    addBonus(devEmp2.employee!.id, 15000, "2026-06-01"),
    addBonus(designEmp.employee!.id, 12000, "2026-06-01"),
    addBonus(devManager.employee!.id, 25000, "2026-06-01"),
    addBonus(qaManager.employee.id, 20000, "2026-06-01"),
    addBonus(smManager.employee.id, 20000, "2026-06-01"),
    addBonus(qaEmp1.employee.id, 10000, "2026-06-01"),
  ]);
  console.log("Seeded mid-year bonus bump (increased allowances) for 7 employees, effective 2026-06-01.");

  await runPayrollPeriod("2026-06", admin.id, hr2.id, hr.id);
  console.log("Ran June 2026 payroll batch (completed) — reflects bonus bump.");

  await runPayrollPeriod("2026-07", hr.id, admin.id);
  console.log("Ran July 2026 payroll batch (approved, awaiting disbursement).");

  await runPayrollPeriod("2026-08", hr2.id);
  console.log("Created August 2026 payroll batch (draft).");

  console.log("\nBulk seed complete. New demo accounts (all use password: %s):", DEMO_PASSWORD);
  console.table([
    { email: "qa.manager@sahaj.test", role: "manager (QA)" },
    { email: "qa.employee1@sahaj.test", role: "employee (QA)" },
    { email: "qa.employee2@sahaj.test", role: "employee (QA)" },
    { email: "qa.employee3@sahaj.test", role: "employee (QA, on_leave)" },
    { email: "social.manager@sahaj.test", role: "manager (Social Media)" },
    { email: "social.employee1@sahaj.test", role: "employee (Social Media)" },
    { email: "social.employee2@sahaj.test", role: "employee (Social Media)" },
    { email: "social.employee3@sahaj.test", role: "employee (Social Media, terminated)" },
    { email: "dev.employee3@sahaj.test", role: "employee (Development)" },
    { email: "dev.employee4@sahaj.test", role: "employee (Development)" },
    { email: "design.employee2@sahaj.test", role: "employee (Design)" },
  ]);
}

// ---------------------------------------------------------------------
// Gap-fill: runs every time (each step is independently idempotent) so
// re-running this script after main() has already seeded the core data
// still fills in fields that were left empty on the first pass.
// ---------------------------------------------------------------------
const TASK_DESCRIPTIONS: Record<string, string> = {
  "Write E2E tests for payroll batch flow": "Cover the draft → approve → disburse lifecycle, including maker-checker rejections.",
  "Set up CI pipeline caching": "Cache node_modules and the Prisma client between CI runs to cut build time.",
  "Add Redis-based rate limiter fallback": "Fall back to an in-memory limiter when Redis is unreachable so auth endpoints stay protected.",
  "Fix XSS in task notes rendering": "Task and submission notes must be sanitized before render, including nested/rich-text fields.",
  "Submit updated national ID copy for compliance audit": "HR needs a fresh scanned copy on file ahead of the annual compliance audit.",
  "Complete annual security awareness training": "Mandatory yearly module covering phishing, password hygiene, and data handling.",
  "Redesign onboarding flow wireframes": "New-hire onboarding currently drops off at the documents step — propose a simpler flow.",
  "Create Q3 social banner templates": "Templates for the July-September campaign, aligned to the current brand guide.",
  "Accessibility audit of dashboard components": "Check color contrast, keyboard navigation, and screen-reader labels across the dashboard.",
  "Update brand style guide": "Refresh the style guide with the new color palette and typography scale.",
  "Write regression suite for payroll module": "Automated coverage for salary updates, batch creation, approval, and disbursement.",
  "Automate leave-request API tests": "Cover create/approve/reject flows and the maker-checker restriction on self-approval.",
  "Manual test pass — attendance module edge cases": "Focus on missing checkouts, duplicate check-ins, and cross-timezone edge cases.",
  "Investigate flaky CI test failures": "The payroll suite intermittently fails on CI but passes locally — find the root cause.",
  "Load test the disbursement endpoint": "Simulate a full-company payroll run to check throughput and gateway timeout handling.",
  "Draft Q3 content calendar": "Plan post cadence and themes for July through September across all channels.",
  "Respond to backlog of customer DMs": "Clear the support inbox backlog and flag any recurring complaints to the team.",
  "Analyze engagement metrics for June campaign": "Pull reach/engagement numbers for the June campaign and summarize learnings.",
  "Publish scheduled posts for April campaign": "Publish the pre-approved April campaign posts on schedule across all platforms.",
  "Complete compliance e-learning module": "Short mandatory module on data protection and acceptable use policy.",
  "Update emergency contact information in HR system": "Annual refresh of emergency contact details on file with HR.",
  "Sign updated NDA addendum": "Countersign the updated NDA addendum covering the new client engagement.",
  "Provide bank details verification document": "Upload a recent bank statement so payroll can verify the account on file.",
};

async function fillGaps() {
  console.log("\nFilling gaps in previously-seeded data (safe to re-run)...");

  let descUpdated = 0;
  for (const [title, description] of Object.entries(TASK_DESCRIPTIONS)) {
    const result = await prisma.task.updateMany({ where: { title, description: null }, data: { description } });
    descUpdated += result.count;
  }
  console.log(`Filled description on ${descUpdated} tasks.`);

  const fetchByEmail = (email: string) => prisma.user.findUniqueOrThrow({ where: { email } });
  const [admin, hr, devManager, devEmp1, designEmp] = await Promise.all([
    fetchByEmail("admin@sahaj.test"),
    fetchByEmail("hr@sahaj.test"),
    fetchByEmail("manager.dev@sahaj.test"),
    fetchByEmail("employee@sahaj.test"),
    fetchByEmail("employee3@sahaj.test"),
  ]);

  async function seedPasswordHistory(userId: string, oldPlaintextPasswords: string[]) {
    const existing = await prisma.passwordHistory.count({ where: { userId } });
    if (existing > 0) return 0;
    for (let i = 0; i < oldPlaintextPasswords.length; i++) {
      const hash = await argon2.hash(oldPlaintextPasswords[i], { type: argon2.argon2id });
      await prisma.passwordHistory.create({
        data: { userId, passwordHash: hash, createdAt: addDays(new Date(), -120 + i * 30) },
      });
    }
    return oldPlaintextPasswords.length;
  }

  let historyAdded = 0;
  historyAdded += await seedPasswordHistory(admin.id, ["OldAdminPass1!", "OldAdminPass2!"]);
  historyAdded += await seedPasswordHistory(hr.id, ["OldHrPass1!", "OldHrPass2!"]);
  historyAdded += await seedPasswordHistory(devManager.id, ["OldManagerPass1!"]);
  historyAdded += await seedPasswordHistory(devEmp1.id, ["OldEmployeePass1!", "OldEmployeePass2!"]);
  historyAdded += await seedPasswordHistory(designEmp.id, ["OldDesignPass1!"]);
  console.log(`Seeded ${historyAdded} password-history rows (superseded passwords, not the current login).`);

  async function enableMfa(user: { id: string; email: string; mfaEnabled: boolean }) {
    if (user.mfaEnabled) return null;
    const secret = authenticator.generateSecret();
    await prisma.user.update({
      where: { id: user.id },
      data: { mfaSecret: encryptField(secret), mfaEnabled: true, mfaPendingSecret: null },
    });
    return { email: user.email, secret, otpauthUrl: authenticator.keyuri(user.email, "Sahaj-Karya", secret) };
  }

  const mfaResults = [];
  for (const u of [admin, devEmp1]) {
    const full = await prisma.user.findUniqueOrThrow({ where: { id: u.id } });
    const result = await enableMfa(full);
    if (result) mfaResults.push(result);
  }

  if (mfaResults.length) {
    console.log(`Enabled MFA for ${mfaResults.length} demo account(s). Add these to an authenticator app to log in:`);
    console.table(mfaResults.map((r) => ({ email: r.email, base32Secret: r.secret })));
  } else {
    console.log("MFA already enabled on target demo accounts — nothing to do.");
  }
}

async function run() {
  await main();
  await fillGaps();
}

run()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
