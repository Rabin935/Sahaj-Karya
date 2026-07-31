import argon2 from "argon2";
import { Employee, UserRole } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import { decryptField, encryptField, maskSecret } from "../../lib/crypto";
import { HttpError } from "../../middleware/errorHandler";

export function serializeEmployee(
  employee: Employee,
  viewer: { role: UserRole; employeeId: string | null },
  targetUserRole?: UserRole | null
) {
  const isSelf = viewer.employeeId === employee.id;
  // Peer-isolation rule: HR Staff cannot see another HR Staff member's sensitive fields. Admin is exempt.
  const isPrivileged = viewer.role === "admin" || (viewer.role === "hr_staff" && targetUserRole !== "hr_staff");
  const isSelfOrPrivileged = isSelf || isPrivileged;

  return {
    id: employee.id,
    fullName: employee.fullName,
    position: employee.position,
    sectorId: employee.sectorId,
    managerId: employee.managerId,
    dateJoined: employee.dateJoined,
    employmentStatus: employee.employmentStatus,
    phone: employee.phone,
    avatarUrl: employee.avatarUrl,
    nationalId: isSelfOrPrivileged ? maskSecret(decryptField(employee.nationalId), 4) : undefined,
    bankAccountNo: isSelfOrPrivileged ? maskSecret(decryptField(employee.bankAccountNo)) : undefined,
  };
}

export async function assertSectorExists(sectorId: string) {
  const sector = await prisma.sector.findUnique({ where: { id: sectorId } });
  if (!sector) throw new HttpError(400, "sectorId does not reference an existing sector");
}

export function encryptEmployeeSecrets(input: { nationalId: string; bankAccountNo: string }) {
  return {
    nationalId: encryptField(input.nationalId),
    bankAccountNo: encryptField(input.bankAccountNo),
  };
}

export async function createEmployeeWithUser(input: {
  fullName: string;
  email: string;
  password: string;
  role: UserRole;
  nationalId: string;
  bankAccountNo: string;
  sectorId: string;
  managerId?: string | null;
  position: string;
  dateJoined: Date;
  phone?: string;
}) {
  await assertSectorExists(input.sectorId);

  const existing = await prisma.user.findUnique({ where: { email: input.email.toLowerCase() } });
  if (existing) throw new HttpError(409, "A user with this email already exists");

  const passwordHash = await argon2.hash(input.password, { type: argon2.argon2id });
  const { nationalId, bankAccountNo } = encryptEmployeeSecrets(input);

  return prisma.$transaction(async (tx) => {
    const employee = await tx.employee.create({
      data: {
        fullName: input.fullName,
        nationalId,
        bankAccountNo,
        sectorId: input.sectorId,
        managerId: input.managerId ?? null,
        position: input.position,
        dateJoined: input.dateJoined,
        phone: input.phone,
      },
    });

    const user = await tx.user.create({
      data: {
        employeeId: employee.id,
        email: input.email.toLowerCase(),
        passwordHash,
        role: input.role,
      },
    });

    return { employee, user };
  });
}
