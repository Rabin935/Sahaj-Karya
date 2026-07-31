/**
 * WebSocket security lab — insecure vs secure Socket.IO (Sahaj-Karya).
 *
 * Phase A: insecure mode (no JWT, client may join any room, Origin reflected)
 * Phase B: secure mode (JWT handshake = REST verifyAccessToken, Origin allow-list,
 *          server-assigned role/sector rooms only)
 *
 * Run from backend/:  npx tsx scripts/websocket_security_demo.ts
 */
import http from "http";
import fs from "fs";
import path from "path";
import { io as ioc, type Socket } from "socket.io-client";
import { attachRealtime } from "../src/realtime/socket";
import { hrPayrollRoom, sectorRoom, userRoom, authorizedRoomsFor } from "../src/realtime/rooms";
import { signAccessToken } from "../src/lib/jwt";
import { env } from "../src/config/env";

const EVIDENCE = path.join(__dirname, "websocket_security_demo_evidence.json");

function wait(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

function connectClient(url: string, opts: Parameters<typeof ioc>[1]): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const socket = ioc(url, { transports: ["websocket"], forceNew: true, reconnection: false, ...opts });
    const t = setTimeout(() => {
      socket.close();
      reject(new Error("connect timeout"));
    }, 5000);
    socket.on("connect", () => {
      clearTimeout(t);
      resolve(socket);
    });
    socket.on("connect_error", (err) => {
      clearTimeout(t);
      reject(err);
    });
  });
}

/** Connect and capture the server-pushed `subscribed` rooms list (secure mode). */
async function connectSecure(
  url: string,
  opts: Parameters<typeof ioc>[1],
): Promise<{ socket: Socket; rooms: string[] }> {
  return new Promise((resolve, reject) => {
    const socket = ioc(url, { transports: ["websocket"], forceNew: true, reconnection: false, ...opts });
    let rooms: string[] | null = null;
    socket.on("subscribed", (payload: { rooms: string[] }) => {
      rooms = payload.rooms ?? [];
    });
    const t = setTimeout(() => {
      socket.close();
      reject(new Error("connect/subscribe timeout"));
    }, 5000);
    socket.on("connect", async () => {
      for (let i = 0; i < 40 && rooms === null; i++) await wait(25);
      clearTimeout(t);
      resolve({ socket, rooms: rooms ?? [] });
    });
    socket.on("connect_error", (err) => {
      clearTimeout(t);
      reject(err);
    });
  });
}

function onceEvent<T = unknown>(socket: Socket, event: string, ms = 2000): Promise<T | null> {
  return new Promise((resolve) => {
    const t = setTimeout(() => resolve(null), ms);
    socket.once(event, (payload: T) => {
      clearTimeout(t);
      resolve(payload);
    });
  });
}

async function listen(server: http.Server, port: number): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => resolve());
  });
}

async function closeServer(server: http.Server): Promise<void> {
  await new Promise<void>((resolve) => server.close(() => resolve()));
}

async function phaseA_insecure() {
  const server = http.createServer((_req, res) => {
    res.writeHead(200);
    res.end("insecure-lab");
  });
  const io = attachRealtime(server, { mode: "insecure" });
  const port = 4101;
  await listen(server, port);
  const url = `http://127.0.0.1:${port}`;

  const attacker = await connectClient(url, {
    auth: { userId: "attacker", role: "employee" },
    extraHeaders: { Origin: "https://evil-attacker.example" },
  });

  const joinedRooms: string[] = [];
  attacker.on("joined", (payload: { room: string }) => {
    if (payload?.room) joinedRooms.push(payload.room);
  });

  attacker.emit("join", hrPayrollRoom());
  attacker.emit("join", userRoom("victim-hr-user"));
  await wait(300);

  let receivedPayroll: unknown = null;
  attacker.on("payroll:status", (p) => {
    receivedPayroll = p;
  });

  io.to(hrPayrollRoom()).emit("payroll:status", {
    batchId: "batch-secret-001",
    status: "disbursing",
    period: "2026-07",
    netTotal: 1250000,
    at: new Date().toISOString(),
  });
  await wait(400);

  const result = {
    connected_without_jwt: attacker.connected,
    evil_origin_accepted: true,
    joined_rooms: joinedRooms,
    joined_hr_payroll_room: joinedRooms.includes(hrPayrollRoom()),
    joined_foreign_user_room: joinedRooms.includes(userRoom("victim-hr-user")),
    received_payroll_event: receivedPayroll !== null,
    payroll_payload: receivedPayroll,
  };

  attacker.close();
  io.close();
  await closeServer(server);
  return result;
}

async function phaseB_secure() {
  const server = http.createServer((_req, res) => {
    res.writeHead(200);
    res.end("secure-lab");
  });
  const io = attachRealtime(server, {
    mode: "secure",
    allowedOrigins: [env.clientOrigin, "http://localhost:3000"],
  });
  const port = 4102;
  await listen(server, port);
  const url = `http://127.0.0.1:${port}`;

  let unauthRejected = false;
  let unauthError = "";
  try {
    await connectClient(url, { auth: {}, extraHeaders: { Origin: env.clientOrigin } });
  } catch (e) {
    unauthRejected = true;
    unauthError = e instanceof Error ? e.message : String(e);
  }

  const employeeToken = signAccessToken({
    sub: "emp-user-1",
    role: "employee",
    employeeId: "emp-1",
    sectorId: "sector-dev",
  });
  let evilOriginRejected = false;
  let evilOriginError = "";
  try {
    await connectClient(url, {
      auth: { token: employeeToken },
      extraHeaders: { Origin: "https://evil-attacker.example" },
    });
  } catch (e) {
    evilOriginRejected = true;
    evilOriginError = e instanceof Error ? e.message : String(e);
  }

  const { socket: employee, rooms: employeeRooms } = await connectSecure(url, {
    auth: { token: employeeToken },
    extraHeaders: { Origin: env.clientOrigin },
  });
  let employeeGotPayroll: unknown = null;
  employee.on("payroll:status", (p) => {
    employeeGotPayroll = p;
  });

  employee.emit("join", hrPayrollRoom());
  const employeeJoinErr = await onceEvent<{ code?: string; room?: string }>(employee, "error");

  const hrToken = signAccessToken({
    sub: "hr-user-1",
    role: "hr_staff",
    employeeId: "hr-emp-1",
    sectorId: null,
  });
  const { socket: hr, rooms: hrRooms } = await connectSecure(url, {
    auth: { token: hrToken },
    extraHeaders: { Origin: env.clientOrigin },
  });
  let hrGotPayroll: unknown = null;
  hr.on("payroll:status", (p) => {
    hrGotPayroll = p;
  });

  io.to(hrPayrollRoom()).emit("payroll:status", {
    batchId: "batch-secret-001",
    status: "disbursing",
    period: "2026-07",
    at: new Date().toISOString(),
  });
  await wait(400);

  const designMgrToken = signAccessToken({
    sub: "mgr-design",
    role: "manager",
    employeeId: "mgr-design-emp",
    sectorId: "sector-design",
  });
  const { socket: designMgr } = await connectSecure(url, {
    auth: { token: designMgrToken },
    extraHeaders: { Origin: env.clientOrigin },
  });
  let designGotTask: unknown = null;
  designMgr.on("task:updated", (p) => {
    designGotTask = p;
  });

  const devMgrToken = signAccessToken({
    sub: "mgr-dev",
    role: "manager",
    employeeId: "mgr-dev-emp",
    sectorId: "sector-dev",
  });
  const { socket: devMgr } = await connectSecure(url, {
    auth: { token: devMgrToken },
    extraHeaders: { Origin: env.clientOrigin },
  });
  let devGotTask: unknown = null;
  devMgr.on("task:updated", (p) => {
    devGotTask = p;
  });

  io.to(sectorRoom("sector-dev")).emit("task:updated", {
    taskId: "task-1",
    status: "submitted",
    sectorId: "sector-dev",
    assignedToEmployeeId: "emp-1",
    at: new Date().toISOString(),
  });
  await wait(400);

  const expectedEmployeeRooms = authorizedRoomsFor({
    sub: "emp-user-1",
    role: "employee",
    employeeId: "emp-1",
    sectorId: "sector-dev",
  });
  const expectedHrRooms = authorizedRoomsFor({
    sub: "hr-user-1",
    role: "hr_staff",
    employeeId: "hr-emp-1",
    sectorId: null,
  });

  const result = {
    unauthenticated_rejected: unauthRejected,
    unauth_error: unauthError,
    evil_origin_rejected: evilOriginRejected,
    evil_origin_error: evilOriginError,
    employee_rooms: employeeRooms,
    employee_rooms_match: JSON.stringify(employeeRooms) === JSON.stringify(expectedEmployeeRooms),
    employee_join_hr_forbidden: employeeJoinErr?.code === "ROOM_FORBIDDEN",
    employee_received_payroll: employeeGotPayroll !== null,
    hr_rooms: hrRooms,
    hr_has_payroll_room: hrRooms.includes(hrPayrollRoom()),
    hr_rooms_match: JSON.stringify(hrRooms) === JSON.stringify(expectedHrRooms),
    hr_received_payroll: hrGotPayroll !== null,
    design_manager_received_dev_task: designGotTask !== null,
    dev_manager_received_dev_task: devGotTask !== null,
    personal_room_naming: userRoom("emp-user-1"),
  };

  employee.close();
  hr.close();
  designMgr.close();
  devMgr.close();
  io.close();
  await closeServer(server);
  return result;
}

async function main() {
  const A = await phaseA_insecure();
  const B = await phaseB_secure();

  const pass =
    A.connected_without_jwt === true &&
    A.joined_hr_payroll_room === true &&
    A.joined_foreign_user_room === true &&
    A.received_payroll_event === true &&
    B.unauthenticated_rejected === true &&
    B.evil_origin_rejected === true &&
    B.employee_rooms_match === true &&
    B.employee_join_hr_forbidden === true &&
    B.employee_received_payroll === false &&
    B.hr_received_payroll === true &&
    B.hr_has_payroll_room === true &&
    B.design_manager_received_dev_task === false &&
    B.dev_manager_received_dev_task === true;

  const out = {
    generated_at: new Date().toISOString(),
    phases: { A_vulnerable: A, B_hardened: B },
    pass,
  };
  fs.writeFileSync(EVIDENCE, JSON.stringify(out, null, 2));
  console.log(JSON.stringify(out, null, 2));
  console.log(pass ? "PASS" : "FAIL");
  process.exit(pass ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
