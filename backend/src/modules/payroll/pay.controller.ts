import { Request, Response } from "../../types/http";
import * as payService from "./pay.service";

export async function preview(req: Request, res: Response) {
  const { employeeId, period } = req.query as unknown as { employeeId: string; period: string };
  const result = await payService.previewPay(employeeId, period);
  return res.json(result);
}

export async function pay(req: Request, res: Response) {
  const { employeeId, period } = req.body as { employeeId: string; period: string };
  const result = await payService.payEmployeeForPeriod(employeeId, period, req.user!.id, req.user!.employeeId, req.ip ?? null);
  return res.json(result);
}

export async function payAll(req: Request, res: Response) {
  const { period } = req.body as { period: string };
  const result = await payService.payAllPendingForPeriod(period, req.user!.id, req.user!.employeeId, req.ip ?? null);
  return res.json(result);
}
