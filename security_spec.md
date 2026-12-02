# Security Specification — CAB Technical Department – Task Control

## 1. Data Invariants
1. **Authenticated Identity Required**: No unauthenticated (`request.auth == null`) request may read or write any document in `/cab_admins` or `/cab_workspaces/cab-technical-task-control`.
2. **Master Gate Isolation**: All operational subcollections (`daily_tasks`, `monthly_tasks`, `noc_events`, `incidents`, `staff_profiles`, `staff_private`, `members`) reside under `/cab_workspaces/{workspaceId}` and require parent workspace existence and active membership verification on document access and mutations.
3. **PII Isolation**: Staff emails, phone extensions, and custom privilege overrides are stored exclusively in `/cab_workspaces/{workspaceId}/staff_private/{staffId}` and are readable only by verified Administrators or the matching `authUid` owner.
4. **Role & Assignee Authority**:
   - Creating/assigning/deleting daily or monthly tasks requires `Admin` or `Supervisor` role (`isWorkspaceSupervisorOrAdmin`).
   - Operators (`Operator`) may only update their own assigned daily/monthly tasks (`existing().assigneeUid == request.auth.uid`) and cannot reassign `assigneeId`/`assigneeUid` or alter tasks in terminal `'Completed'` status unless overridden by an Admin/Supervisor.
   - `Viewer` accounts are strictly read-only across all operational collections.
5. **Immutable Audit & Temporal Integrity**: `id`, `createdByUid`, and `createdAt` are immutable after creation; `createdAt` (on create) and `updatedAt` (on create/update) must strictly equal `request.time`.
6. **Zero Shadow Fields & Bounded Strings/Arrays**: Every document enforces exact `keys().hasAll(...) && keys().hasOnly(...)`, regex-validated IDs (`^[a-zA-Z0-9_-]+$`, `<= 128` chars), strict string length limits, and `memberUids.size() <= 50`.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Unauthenticated Request Rejection**: `request.auth == null` attempting `get` or `create` on `/cab_workspaces/cab-technical-task-control` -> **PERMISSION_DENIED**.
2. **Shadow Field Injection on Daily Task**: `create` on `daily_tasks/dt-999` with valid fields plus `{ "isApprovedOverride": true }` -> **PERMISSION_DENIED**.
3. **ID Poisoning (>128 chars / invalid chars)**: `create` on `daily_tasks/../../evil` or 200-char ID -> **PERMISSION_DENIED**.
4. **PII Blanket Read by Operator**: `get` or unfiltered `list` on `staff_private` by non-admin Operator targeting another engineer's `staffId` -> **PERMISSION_DENIED**.
5. **Unfiltered Query Scraping**: `list` on `daily_tasks` without matching `request.auth.uid in resource.data.memberUids` (for non-bootstrap-admin) -> **PERMISSION_DENIED**.
6. **Self-Assigned Privilege Escalation**: Operator attempting `create` or `update` on `members/{uid}` or `staff_profiles/{staffId}` to change `accessRole` to `'Admin'` -> **PERMISSION_DENIED**.
7. **Non-Assignee Task Mutation**: Operator attempting `update` on `daily_tasks/dt-102` where `existing().assigneeUid != request.auth.uid` -> **PERMISSION_DENIED**.
8. **Task Reassignment by Operator**: Assignee Operator attempting `update` on `daily_tasks/dt-103` modifying `assigneeId` or `title` -> **PERMISSION_DENIED** (`affectedKeys().hasOnly(['status', 'notes', 'updatedAt'])`).
9. **Terminal State Bypass by Operator**: Operator attempting `update` on a task whose `existing().status == 'Completed'` -> **PERMISSION_DENIED**.
10. **Forged Timestamp / CreatedByUid**: `create` with client-forged `createdAt: "2020-01-01T00:00:00Z"` or `createdByUid: "other-uid"` -> **PERMISSION_DENIED**.
11. **Oversized String / Denial-of-Wallet Payload**: `create` or `update` on `incidents` with `rootCause` length `> 500` chars or `memberUids` length `> 50` -> **PERMISSION_DENIED**.
12. **Viewer Write Attempt**: Authenticated `Viewer` attempting `create` or `update` on `noc_events` or `incidents` -> **PERMISSION_DENIED**.
