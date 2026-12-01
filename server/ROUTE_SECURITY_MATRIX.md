# IV Connect — API Route Authorization & Ownership Matrix (P0-5)

Every `/api/*` route (except `/`, `/health`, `/api/health`, `/api/auth/sign-in-or-request`, `/api/auth/login`) runs `requireAuth`, which strictly rejects synthetic tokens (`usr_admin_01`), unconfigured `JWT_SECRET` tokens, and expired/forged JWTs with **401**.

| Route | Allowed Roles | Ownership / Scope Check | Missing Auth / Cross-User Result |
|---|---|---|---|
| `GET /api/auth/me` | Any authenticated | Scoped strictly to `req.user.id` | 401 |
| `POST /api/auth/password-changed` | Any authenticated | Updates `must_change_password` only where `id = req.user.id` | 401 |
| `ALL /api/admin/users/*` | `admin` | `requireRole('admin')` on mount | 401 / 403 for student & coordinator |
| `GET /api/admin/system-metrics` | `admin` | `requireRole('admin')` on mount | 401 / 403 |
| `GET /api/coordinator/*` | `coordinator`, `admin` | `requireRole('coordinator', 'admin')` | 401 / 403 for student |
| `GET /api/student/my-status` | `student`, `admin` | Returns only `req.user.id` status | 401 |
| `GET /api/attendance/visits` | `admin` | `requireRole('admin')` | 401 / 403 |
| `POST/PATCH/close/reopen/cancel /api/attendance/sessions*` | `admin` | `requireRole('admin')` | 401 / 403 |
| `GET /api/attendance/sessions/:id/audit` | `admin` | `requireRole('admin')` | 401 / 403 |
| `GET /api/attendance/sessions/:id/{qr,roster,export.csv}` | `coordinator`, `admin` | `assertStaffVisitAccess` (lead/assigned coordinator or admin) | 401 / 403 |
| `POST /api/attendance/sessions/:id/mark`, `DELETE .../records/:studentId` | `coordinator`, `admin` | `assertStaffVisitAccess` | 401 / 403 |
| `GET /api/attendance/student/{active,history}`, `POST /api/attendance/scan` | `student` | Scoped strictly to `req.user.id`; requires approved active profile/enrollment | 401 / 403 |
| `GET /api/announcements` | Any authenticated | Students see global (`visit_id IS NULL`) + enrolled visits only | 401 |
| `POST /api/announcements`, `PATCH /:id/pin`, `DELETE /:id` | `coordinator`, `admin` | `requireRole('coordinator', 'admin')` | 401 / 403 for student |
| `GET /api/stays`, `GET /api/stays/:stayId/{,rooms,me}` | Any approved active user | `/me` returns strictly caller's own room & roommates | 401 / 403 if pending/inactive |
| `GET /api/stays/:stayId/rooms/:roomId/occupants` | Any approved active user | Students verified via `isUserInRoom(caller.id)` | **403** if student not in that room |
| `POST/DELETE /api/stays/:stayId/rooms/:roomId/select`, `POST .../switch` | Any approved active user | Executed strictly for `caller.id` inside atomic Postgres RPCs | 401 / 403 if ineligible |
| `GET /api/stays/:stayId/unallocated` | `coordinator`, `admin` | `requireStaffCaller` (`loadAuthoritativeCaller`) | 403 for student |
| `POST /api/stays`, `PATCH /api/stays/:stayId`, `PUT .../room-types`, `POST .../layout/generate`, `POST/PATCH/DELETE .../rooms*`, `POST /api/admin/rooms/*`, `POST .../reconcile`, `GET .../export.csv`, `GET .../audit` | `admin` | `requireAdminCaller` (`loadAuthoritativeCaller`) | 403 for student & coordinator |
