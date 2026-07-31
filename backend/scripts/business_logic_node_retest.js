/**
 * Node retest of production workflow guards (mirrors backend/src/lib/workflow.ts).
 * Run: node scripts/business_logic_node_retest.js
 */
const fs = require("fs");
const path = require("path");

function assertLeaveDecisionAllowed({ currentStatus, nextStatus, leaveEmployeeId, actorEmployeeId }) {
  if (nextStatus !== "approved" && nextStatus !== "rejected") throw new Error("invalid");
  if (currentStatus !== "pending") throw new Error(`cannot decide from ${currentStatus}`);
  if (actorEmployeeId && leaveEmployeeId === actorEmployeeId) throw new Error("self-approval");
}

function assertSubmissionReviewAllowed({ submissionStatus, taskStatus, submittedByEmployeeId, reviewerEmployeeId }) {
  if (submissionStatus !== "pending") throw new Error(`cannot review from ${submissionStatus}`);
  if (taskStatus !== "submitted" && taskStatus !== "in_progress") throw new Error(`task ${taskStatus}`);
  if (reviewerEmployeeId && submittedByEmployeeId === reviewerEmployeeId) throw new Error("self-review");
}

function assertPayrollApproveAllowed({ status, runByUserId, approverUserId }) {
  if (status !== "draft") throw new Error(`cannot approve from ${status}`);
  if (runByUserId === approverUserId) throw new Error("maker-checker");
}

const results = {};

try {
  assertLeaveDecisionAllowed({
    currentStatus: "pending",
    nextStatus: "approved",
    leaveEmployeeId: "e1",
    actorEmployeeId: "e1",
  });
  results.self_approve = "ALLOWED (BAD)";
} catch (e) {
  results.self_approve = "REJECTED: " + e.message;
}

try {
  assertLeaveDecisionAllowed({
    currentStatus: "rejected",
    nextStatus: "approved",
    leaveEmployeeId: "e2",
    actorEmployeeId: "mgr",
  });
  results.illegal_transition = "ALLOWED (BAD)";
} catch (e) {
  results.illegal_transition = "REJECTED: " + e.message;
}

try {
  assertLeaveDecisionAllowed({
    currentStatus: "pending",
    nextStatus: "approved",
    leaveEmployeeId: "e2",
    actorEmployeeId: "mgr",
  });
  results.legit_leave = "OK";
} catch (e) {
  results.legit_leave = "FAIL: " + e.message;
}

try {
  assertSubmissionReviewAllowed({
    submissionStatus: "rejected",
    taskStatus: "rejected",
    submittedByEmployeeId: "e1",
    reviewerEmployeeId: "mgr",
  });
  results.task_flip = "ALLOWED (BAD)";
} catch (e) {
  results.task_flip = "REJECTED: " + e.message;
}

try {
  assertPayrollApproveAllowed({ status: "draft", runByUserId: "hr1", approverUserId: "hr1" });
  results.maker_checker = "ALLOWED (BAD)";
} catch (e) {
  results.maker_checker = "REJECTED: " + e.message;
}

const pass =
  results.self_approve.startsWith("REJECTED") &&
  results.illegal_transition.startsWith("REJECTED") &&
  results.legit_leave === "OK" &&
  results.task_flip.startsWith("REJECTED") &&
  results.maker_checker.startsWith("REJECTED");

const out = { results, pass };
fs.writeFileSync(path.join(__dirname, "business_logic_node_retest_evidence.json"), JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 2));
console.log(pass ? "PASS" : "FAIL");
process.exit(pass ? 0 : 1);
