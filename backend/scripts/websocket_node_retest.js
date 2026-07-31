/**
 * Node retest: room authorization helpers (mirrors realtime/rooms.ts).
 * Run: node scripts/websocket_node_retest.js
 */
const fs = require("fs");
const path = require("path");

function userRoom(userId) {
  return `user:${userId}`;
}
function sectorRoom(sectorId) {
  return `sector:${sectorId}`;
}
function hrPayrollRoom() {
  return "role:hr_payroll";
}
function isHrOrAdmin(role) {
  return role === "hr_staff" || role === "admin";
}
function authorizedRoomsFor(user) {
  const rooms = [userRoom(user.sub)];
  if (user.sectorId) rooms.push(sectorRoom(user.sectorId));
  if (isHrOrAdmin(user.role)) rooms.push(hrPayrollRoom());
  return rooms;
}
function isRoomAuthorizedFor(user, room) {
  return authorizedRoomsFor(user).includes(room);
}

const employee = { sub: "u1", role: "employee", employeeId: "e1", sectorId: "s-dev" };
const hr = { sub: "u2", role: "hr_staff", employeeId: "e2", sectorId: null };
const designMgr = { sub: "u3", role: "manager", employeeId: "e3", sectorId: "s-design" };

const out = {
  employee_rooms: authorizedRoomsFor(employee),
  hr_rooms: authorizedRoomsFor(hr),
  employee_cannot_join_hr: !isRoomAuthorizedFor(employee, hrPayrollRoom()),
  employee_cannot_join_foreign_user: !isRoomAuthorizedFor(employee, userRoom("u2")),
  design_cannot_join_dev_sector: !isRoomAuthorizedFor(designMgr, sectorRoom("s-dev")),
  hr_can_join_payroll: isRoomAuthorizedFor(hr, hrPayrollRoom()),
  vulnerable_broadcast_would_leak:
    "If payroll:status were emitted to a public room or client-chosen join, any employee could receive it",
};
out.pass =
  out.employee_cannot_join_hr &&
  out.employee_cannot_join_foreign_user &&
  out.design_cannot_join_dev_sector &&
  out.hr_can_join_payroll &&
  out.hr_rooms.includes(hrPayrollRoom()) &&
  !out.employee_rooms.includes(hrPayrollRoom());

fs.writeFileSync(path.join(__dirname, "websocket_node_retest_evidence.json"), JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 2));
console.log(out.pass ? "PASS" : "FAIL");
process.exit(out.pass ? 0 : 1);
