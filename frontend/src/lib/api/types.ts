export type Role = "employee" | "manager" | "hr_staff" | "admin";

export interface AuthUser {
  id: string;
  email: string;
  role: Role;
  employeeId: string | null;
}

export interface Sector {
  id: string;
  name: string;
  headManagerId: string | null;
}

export type EmploymentStatus = "active" | "on_leave" | "terminated";

export interface Employee {
  id: string;
  fullName: string;
  position: string;
  sectorId: string;
  managerId: string | null;
  dateJoined: string;
  employmentStatus: EmploymentStatus;
  phone: string | null;
  avatarUrl?: string | null;
  nationalId?: string;
  bankAccountNo?: string;
  userId?: string | null;
  email?: string | null;
  role?: Role | null;
  accountActive?: boolean | null;
}

export interface PayrollRecord {
  id: string;
  baseSalary: number;
  allowances: number;
  taxBracket: string;
  effectiveFrom: string;
}

export type PayrollBatchStatus = "draft" | "approved" | "disbursing" | "completed" | "partial_failure";
export type TransactionStatus = "pending" | "success" | "failed";

export interface PayrollTransaction {
  id: string;
  batchId: string;
  employeeId: string;
  amount: string | number;
  gatewayRefId: string | null;
  status: TransactionStatus;
  failureReason: string | null;
  createdAt: string;
  batch?: { period: string; status: PayrollBatchStatus };
}

export interface PayrollBatch {
  id: string;
  period: string;
  status: PayrollBatchStatus;
  runBy: string;
  createdAt: string;
  approvedAt: string | null;
  disbursedAt: string | null;
  transactions: PayrollTransaction[];
}

export interface PayrollOverviewRow {
  employeeId: string;
  fullName: string;
  position: string;
  sectorName: string;
  baseSalary: number | null;
  lastPaidAt: string | null;
  currentStatus: TransactionStatus;
  currentAmount: number | null;
  currentGatewayRefId: string | null;
}

export interface PayrollOverviewResponse {
  period: string;
  managers: PayrollOverviewRow[];
  employees: PayrollOverviewRow[];
}

export interface PayPreview {
  net: number;
  baseSalary: number;
  allowances: number;
  unpaidDays: number;
  tax: number;
}

export interface PayResult {
  transaction: { id: string; status: TransactionStatus; gatewayRefId: string | null; amount: number };
  alreadyPaid: boolean;
  message?: string;
}

export interface PayAllResult {
  period: string;
  total: number;
  succeeded: number;
  failed: number;
  alreadyPaid: number;
  skipped: number;
}

export interface TransactionHistoryRow {
  id: string;
  employeeId: string;
  employeeName: string;
  period: string;
  amount: number;
  gatewayRefId: string | null;
  status: TransactionStatus;
  failureReason: string | null;
  processedByEmail: string | null;
  createdAt: string;
}

export interface TransactionHistoryParams {
  employeeId?: string;
  status?: TransactionStatus;
  period?: string;
  dateFrom?: string;
  dateTo?: string;
  page?: number;
  pageSize?: number;
}

export type LeaveType = "sick" | "annual" | "unpaid" | "other";
export type LeaveStatus = "pending" | "approved" | "rejected";

export interface LeaveRequest {
  id: string;
  employeeId: string;
  type: LeaveType;
  startDate: string;
  endDate: string;
  reason: string | null;
  status: LeaveStatus;
  approvedBy: string | null;
  createdAt: string;
  employee?: { id: string; fullName: string };
}

export interface PerformanceReview {
  id: string;
  employeeId: string;
  reviewerId: string;
  period: string;
  rating: number;
  comments: string | null;
  createdAt: string;
}

export type DisciplinaryStatus = "open" | "investigating" | "closed";

export interface DisciplinaryCase {
  id: string;
  employeeId: string;
  filedBy: string;
  category: string;
  description: string;
  status: DisciplinaryStatus;
  createdAt: string;
}

export type DocType = "id_proof" | "contract" | "certificate" | "payslip";

export interface AppDocument {
  id: string;
  employeeId: string;
  docType: DocType;
  storageKey: string;
  originalName?: string;
  mimeType?: string;
  sizeBytes?: number;
  isVerified: boolean;
  createdAt: string;
  employee?: { id: string; fullName: string };
}

export type TaskPriority = "low" | "medium" | "high";
export type TaskStatus = "pending" | "in_progress" | "submitted" | "approved" | "rejected";
export type SubmissionReviewStatus = "pending" | "approved" | "changes_requested" | "rejected";

export interface TaskSubmission {
  id: string;
  taskId: string;
  submittedBy: string;
  fileStorageKey: string | null;
  notes: string | null;
  reviewStatus: SubmissionReviewStatus;
  reviewComment: string | null;
  createdAt: string;
}

export interface Task {
  id: string;
  title: string;
  description: string | null;
  sectorId: string;
  assignedBy: string;
  assignedTo: string;
  priority: TaskPriority;
  deadline: string | null;
  status: TaskStatus;
  createdAt: string;
  submissions: TaskSubmission[];
  assignedToEmployee?: { id: string; fullName: string };
}

export interface Attendance {
  id: string;
  employeeId: string;
  checkIn: string | null;
  checkOut: string | null;
  date: string;
  employee?: { id: string; fullName: string; sectorId: string };
}

export interface AuditLog {
  id: string;
  actorId: string | null;
  action: string;
  resourceType: string;
  resourceId: string | null;
  ipAddress: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
  actor?: { email: string; role: Role } | null;
}

export interface Paginated<T> {
  total: number;
  page: number;
  pageSize: number;
  data: T[];
}
