import { UserRole } from "@prisma/client";

declare global {
  namespace Express {
    interface Request {
      user?: {
        id: string;
        role: UserRole;
        employeeId: string | null;
        sectorId: string | null;
      };
      stepUpVerified?: boolean;
    }
  }
}

export {};
