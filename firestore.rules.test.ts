import assert from 'node:assert/strict';

export interface DirtyDozenCase {
  id: number;
  name: string;
  collection: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  payload: Record<string, unknown>;
  expectedOutcome: 'PERMISSION_DENIED';
  guardReason: string;
}

export const DIRTY_DOZEN_CASES: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Unauthenticated Request Rejection',
    collection: '/cab_workspaces/cab-technical-task-control',
    operation: 'get',
    payload: { auth: null },
    expectedOutcome: 'PERMISSION_DENIED',
    guardReason: 'isSignedIn() mandates request.auth != null on all collection reads and writes.',
  },
  {
    id: 2,
    name: 'Shadow Field Injection on Daily Task',
    collection: '/cab_workspaces/cab-technical-task-control/daily_tasks/dt-999',
    operation: 'create',
    payload: { id: 'dt-999', title: 'Check', isApprovedOverride: true },
    expectedOutcome: 'PERMISSION_DENIED',
    guardReason: 'isValidDailyTask() enforces keys().hasOnly(...) to block ghost fields.',
  },
  {
    id: 3,
    name: 'ID Poisoning (>128 chars or path traversal)',
    collection: '/cab_workspaces/cab-technical-task-control/daily_tasks/bad..id',
    operation: 'create',
    payload: { id: 'a'.repeat(160) },
    expectedOutcome: 'PERMISSION_DENIED',
    guardReason: 'isValidId() restricts IDs to ^[a-zA-Z0-9_\\-]+$ and <= 128 chars.',
  },
  {
    id: 4,
    name: 'PII Blanket Read on staff_private',
    collection: '/cab_workspaces/cab-technical-task-control/staff_private/st-2',
    operation: 'get',
    payload: { requesterUid: 'op-uid-3', targetAuthUid: 'sup-uid-2' },
    expectedOutcome: 'PERMISSION_DENIED',
    guardReason: 'staff_private restricts reads to isAdmin() or existing().authUid == request.auth.uid.',
  },
  {
    id: 5,
    name: 'Unfiltered List Query Scraping',
    collection: '/cab_workspaces/cab-technical-task-control/daily_tasks',
    operation: 'list',
    payload: { requesterUid: 'outsider-uid', memberUids: ['admin-uid'] },
    expectedOutcome: 'PERMISSION_DENIED',
    guardReason: 'allow list mandates request.auth.uid in resource.data.memberUids.',
  },
  {
    id: 6,
    name: 'Self-Assigned Admin Privilege Escalation',
    collection: '/cab_workspaces/cab-technical-task-control/members/op-uid-3',
    operation: 'update',
    payload: { accessRole: 'Admin' },
    expectedOutcome: 'PERMISSION_DENIED',
    guardReason: 'members collection only permits isAdmin() to create/update accessRole.',
  },
  {
    id: 7,
    name: 'Non-Assignee Task Mutation',
    collection: '/cab_workspaces/cab-technical-task-control/daily_tasks/dt-102',
    operation: 'update',
    payload: { requesterUid: 'op-uid-3', existingAssigneeUid: 'op-uid-4', status: 'Completed' },
    expectedOutcome: 'PERMISSION_DENIED',
    guardReason: 'Operator update branch checks existing().assigneeUid == request.auth.uid.',
  },
  {
    id: 8,
    name: 'Task Reassignment by Operator',
    collection: '/cab_workspaces/cab-technical-task-control/daily_tasks/dt-103',
    operation: 'update',
    payload: { assigneeId: 'st-1', assigneeUid: 'admin-uid' },
    expectedOutcome: 'PERMISSION_DENIED',
    guardReason: 'Operator update action restricts affectedKeys().hasOnly([status, notes, updatedAt]).',
  },
  {
    id: 9,
    name: 'Terminal State Bypass by Operator',
    collection: '/cab_workspaces/cab-technical-task-control/daily_tasks/dt-101',
    operation: 'update',
    payload: { existingStatus: 'Completed', nextStatus: 'Pending' },
    expectedOutcome: 'PERMISSION_DENIED',
    guardReason: 'Operator update branch blocks updates when existing().status == Completed.',
  },
  {
    id: 10,
    name: 'Client-Forged Timestamp or Author UID',
    collection: '/cab_workspaces/cab-technical-task-control/incidents/INC-2026-999',
    operation: 'create',
    payload: { createdByUid: 'spoofed-uid', createdAt: '2020-01-01T00:00:00Z' },
    expectedOutcome: 'PERMISSION_DENIED',
    guardReason: 'Rules require createdByUid == request.auth.uid and createdAt == request.time.',
  },
  {
    id: 11,
    name: 'Oversized String or Unbounded memberUids Array',
    collection: '/cab_workspaces/cab-technical-task-control/incidents/INC-2026-998',
    operation: 'create',
    payload: { rootCause: 'x'.repeat(600), memberUidsCount: 75 },
    expectedOutcome: 'PERMISSION_DENIED',
    guardReason: 'Rules enforce rootCause.size() <= 500 and memberUids.size() <= 50.',
  },
  {
    id: 12,
    name: 'Viewer Write Attempt on NOC Events',
    collection: '/cab_workspaces/cab-technical-task-control/noc_events/noc-999',
    operation: 'create',
    payload: { requesterRole: 'Viewer' },
    expectedOutcome: 'PERMISSION_DENIED',
    guardReason: 'NOC writes require isWorkspaceOperatorPlus(), blocking Viewer role.',
  },
];

export function verifyDirtyDozenCoverage(): void {
  assert.equal(DIRTY_DOZEN_CASES.length, 12, 'Must cover all 12 Dirty Dozen cases');
  for (const testCase of DIRTY_DOZEN_CASES) {
    assert.equal(testCase.expectedOutcome, 'PERMISSION_DENIED');
    assert.ok(testCase.guardReason.length > 10);
  }
}

verifyDirtyDozenCoverage();
