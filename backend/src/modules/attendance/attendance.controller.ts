import { Request, Response } from "../../types/http";
import { prisma } from "../../lib/prisma";
import { HttpError } from "../../middleware/errorHandler";

function todayDateOnly(): Date {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

export async function getMyAttendance(req: Request, res: Response) {
  if (!req.user!.employeeId) throw new HttpError(400, "Only employees with a linked profile have attendance records");

  const record = await prisma.attendance.findUnique({
    where: { employeeId_date: { employeeId: req.user!.employeeId, date: todayDateOnly() } },
  });

  return res.json(record);
}

export async function checkIn(req: Request, res: Response) {
  if (!req.user!.employeeId) throw new HttpError(400, "Only employees with a linked profile can check in");

  const date = todayDateOnly();
  const existing = await prisma.attendance.findUnique({ where: { employeeId_date: { employeeId: req.user!.employeeId, date } } });
  if (existing) throw new HttpError(409, "Already checked in today");

  const record = await prisma.attendance.create({
    data: { employeeId: req.user!.employeeId, date, checkIn: new Date() },
  });

  return res.status(201).json(record);
}

export async function checkOut(req: Request, res: Response) {
  if (!req.user!.employeeId) throw new HttpError(400, "Only employees with a linked profile can check out");

  const date = todayDateOnly();
  const existing = await prisma.attendance.findUnique({ where: { employeeId_date: { employeeId: req.user!.employeeId, date } } });
  if (!existing) throw new HttpError(409, "You must check in before checking out");
  if (existing.checkOut) throw new HttpError(409, "Already checked out today");

  const record = await prisma.attendance.update({
    where: { id: existing.id },
    data: { checkOut: new Date() },
  });

  return res.json(record);
}

export async function getTeamAttendance(req: Request, res: Response) {
  const where = req.user!.role === "manager" ? { employee: { sectorId: req.user!.sectorId ?? "" } } : {};

  const records = await prisma.attendance.findMany({
    where,
    include: { employee: { select: { fullName: true, id: true, sectorId: true } } },
    orderBy: { date: "desc" },
    take: 200,
  });

  return res.json(records);
}
