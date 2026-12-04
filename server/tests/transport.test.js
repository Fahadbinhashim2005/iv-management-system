import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { createTransportRouter } from '../routes/transport.js';
import { createMemoryTransportStore } from '../services/transportStore.js';

function makeUuid(prefix, n) {
  return `${prefix}-${String(n).padStart(12, '0')}`;
}

const ADMIN_ID = makeUuid('aaaaaaaa-aaaa-4aaa-8aaa', 1);
const COORD_ID = makeUuid('dddddddd-dddd-4ddd-8ddd', 1);
const STU_1 = makeUuid('bbbbbbbb-bbbb-4bbb-8bbb', 1);
const STU_2 = makeUuid('bbbbbbbb-bbbb-4bbb-8bbb', 2);
const STU_3 = makeUuid('bbbbbbbb-bbbb-4bbb-8bbb', 3);

function buildProfiles() {
  return [
    { id: ADMIN_ID, full_name: 'Admin User', role: 'admin', approval_status: 'approved', is_active: true },
    { id: COORD_ID, full_name: 'Coord User', role: 'coordinator', roll_no: 'FAC-1', approval_status: 'approved', is_active: true },
    { id: STU_1, full_name: 'Student One', role: 'student', roll_no: 'CS-01', approval_status: 'approved', is_active: true },
    { id: STU_2, full_name: 'Student Two', role: 'student', roll_no: 'CS-02', approval_status: 'approved', is_active: true },
    { id: STU_3, full_name: 'Student Three', role: 'student', roll_no: 'CS-03', approval_status: 'approved', is_active: true },
  ];
}

function createTestApp(store) {
  const app = express();
  app.use(express.json());
  const router = createTransportRouter({
    store,
    requireAuthMiddleware: (req, res, next) => {
      const uid = req.headers['x-test-user-id'];
      const p = store.profiles.get(uid);
      if (!p) return res.status(401).json({ ok: false, error: 'Unauthorized' });
      req.user = p;
      next();
    },
    requireRoleMiddleware: (...roles) => (req, res, next) => {
      if (!roles.includes(req.user?.role)) {
        return res.status(403).json({ ok: false, error: 'Forbidden' });
      }
      next();
    },
  });
  app.use('/api/transport', router);
  return app;
}

async function withServer(app, fn) {
  const server = app.listen(0);
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    return await fn(baseUrl);
  } finally {
    server.close();
  }
}

async function api(baseUrl, path, { method = 'GET', userId = ADMIN_ID, body } = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      'x-test-user-id': userId,
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const json = await res.json();
  return { status: res.status, json };
}

describe('Transport Allocation API', () => {
  let store;
  let app;

  beforeEach(() => {
    store = createMemoryTransportStore(buildProfiles());
    app = createTestApp(store);
  });

  it('rejects non-https tracking link and non-alphanumeric coach labels', async () => {
    await withServer(app, async (base) => {
      const badLink = await api(base, '/api/transport/units', {
        method: 'POST',
        body: {
          mode: 'train',
          name: 'Kerala Express',
          number: '12625',
          trackingUrl: 'http://whereismytrain.in/abc',
        },
      });
      assert.equal(badLink.status, 400);
      assert.match(badLink.json.error, /https:\/\//i);

      const badCoach = await api(base, '/api/transport/units', {
        method: 'POST',
        body: {
          mode: 'train',
          name: 'Kerala Express',
          number: '12625',
          coaches: [{ label: 'B-3', seatCount: 72 }],
        },
      });
      assert.equal(badCoach.status, 400);
      assert.match(badCoach.json.error, /alphanumeric/i);
    });
  });

  it('creates train with https tracking link & alphanumeric coaches, generates berth seats, and prevents double-booking', async () => {
    await withServer(app, async (base) => {
      const created = await api(base, '/api/transport/units', {
        method: 'POST',
        body: {
          mode: 'train',
          name: 'Kerala Express',
          number: '12625',
          departurePoint: 'Kottayam Rly Stn',
          departureTime: '05 Dec, 6:30 PM',
          trackingUrl: 'https://whereismytrain.in/share/12625',
          coaches: [{ label: 'b3', coachClass: '3A', seatCount: 16, useBerths: true }],
        },
      });
      assert.equal(created.status, 201);
      assert.equal(created.json.data.coaches.length, 1);
      assert.equal(created.json.data.coaches[0].label, 'B3');
      assert.equal(created.json.data.tracking_url, 'https://whereismytrain.in/share/12625');

      const unitId = created.json.data.id;
      const grid = await api(base, `/api/transport/units/${unitId}/coaches`);
      assert.equal(grid.status, 200);
      const seats = grid.json.data.coaches[0].seats;
      assert.equal(seats.length, 16);
      assert.equal(seats[0].berth, 'LB');
      assert.equal(seats[6].berth, 'SL');
      assert.equal(seats[7].berth, 'SU');

      // Assign STU_1 to seat #1
      const a1 = await api(base, '/api/transport/assign', {
        method: 'POST',
        body: { userId: STU_1, seatId: seats[0].id },
      });
      assert.equal(a1.status, 200);
      assert.equal(a1.json.data[0].coach_number, 'B3');
      assert.equal(a1.json.data[0].seat_no, '1 (LB)');

      // Double-booking STU_2 onto the same seat #1 must fail with 409
      const dup = await api(base, '/api/transport/assign', {
        method: 'POST',
        body: { userId: STU_2, seatId: seats[0].id },
      });
      assert.equal(dup.status, 409);
      assert.match(dup.json.error, /Seat already taken/i);

      // Reassign STU_1 to seat #2 frees seat #1
      const move = await api(base, '/api/transport/assign', {
        method: 'POST',
        body: { userId: STU_1, seatId: seats[1].id },
      });
      assert.equal(move.status, 200);

      // Now STU_2 can take seat #1
      const a2 = await api(base, '/api/transport/assign', {
        method: 'POST',
        body: { userId: STU_2, seatId: seats[0].id },
      });
      assert.equal(a2.status, 200);
    });
  });

  it('bulk creates coaches, protects allocated seats on resize, and auto-assigns in order', async () => {
    await withServer(app, async (base) => {
      const unitRes = await api(base, '/api/transport/units', {
        method: 'POST',
        body: { mode: 'train', name: 'Rajdhani', number: '12431' },
      });
      const unitId = unitRes.json.data.id;

      // Auto-assign with no coaches must fail clearly
      const noCoach = await api(base, '/api/transport/assign', {
        method: 'POST',
        body: { autoAssign: true, unitId, userIds: [STU_1] },
      });
      assert.equal(noCoach.status, 400);
      assert.match(noCoach.json.error, /Add coaches first/i);

      // Bulk add S1..S2 (2 seats each)
      const bulk = await api(base, `/api/transport/units/${unitId}/coaches`, {
        method: 'POST',
        body: { bulk: { prefix: 's', startIndex: 1, count: 2, seatCount: 2, coachClass: 'SL', useBerths: true } },
      });
      assert.equal(bulk.status, 201);
      assert.deepEqual(
        bulk.json.data.map((c) => c.label),
        ['S1', 'S2']
      );

      // Auto-assign 3 participants across S1 (1,2) and S2 (1)
      const autoRes = await api(base, '/api/transport/assign', {
        method: 'POST',
        body: { autoAssign: true, unitId, userIds: [STU_1, STU_2, STU_3] },
      });
      assert.equal(autoRes.status, 200);
      assert.equal(autoRes.json.data[0].coach_number, 'S1');
      assert.equal(autoRes.json.data[0].seat_no, '1 (LB)');
      assert.equal(autoRes.json.data[2].coach_number, 'S2');
      assert.equal(autoRes.json.data[2].seat_no, '1 (LB)');

      // Reducing S1 seat_count below 2 (which is allocated to STU_2) must be blocked
      const s1Id = bulk.json.data[0].id;
      const shrink = await api(base, `/api/transport/coaches/${s1Id}`, {
        method: 'PATCH',
        body: { seatCount: 1 },
      });
      assert.equal(shrink.status, 400);
    });
  });

  it('scopes student visibility and blocks non-admin writes', async () => {
    await withServer(app, async (base) => {
      const unitRes = await api(base, '/api/transport/units', {
        method: 'POST',
        body: {
          mode: 'train',
          name: 'Rajdhani',
          number: '12431',
          coaches: [{ label: 'A1', seatCount: 4, useBerths: false }],
        },
      });
      const unitId = unitRes.json.data.id;
      const grid = await api(base, `/api/transport/units/${unitId}/coaches`);
      const seat1 = grid.json.data.coaches[0].seats[0].id;
      await api(base, '/api/transport/assign', {
        method: 'POST',
        body: { userId: STU_1, seatId: seat1 },
      });

      // Student 2 cannot see Student 1's assignment in overview or coach seat grid
      const stu2Overview = await api(base, '/api/transport/overview', { userId: STU_2 });
      assert.equal(stu2Overview.status, 200);
      assert.equal(stu2Overview.json.data.participants.length, 0);
      assert.equal(stu2Overview.json.data.myAssignment, null);

      const stu2Grid = await api(base, `/api/transport/units/${unitId}/coaches`, { userId: STU_2 });
      assert.equal(stu2Grid.status, 200);
      assert.equal(stu2Grid.json.data.coaches[0].seats[0].isOccupied, true);
      assert.equal(stu2Grid.json.data.coaches[0].seats[0].occupant, null);

      // Coordinator / Student blocked from admin writes
      const coordWrite = await api(base, '/api/transport/units', {
        method: 'POST',
        userId: COORD_ID,
        body: { mode: 'bus', name: 'Bus 1', number: 'KL-01' },
      });
      assert.equal(coordWrite.status, 403);
    });
  });

  it('creates only explicit booked seats (e.g. 12622 Tamilnadu SF Exp) and auto-assigns from those only', async () => {
    await withServer(app, async (base) => {
      const res = await api(base, '/api/transport/units', {
        method: 'POST',
        body: {
          mode: 'train',
          name: 'TAMILNADU SF EXP',
          number: '12622',
          departurePoint: 'NEW DELHI (NDLS)',
          departureTime: '21:05 11-Dec-2026',
          coaches: [
            { label: 'B2', coachClass: '3A', seatNumbers: '17-22, 25-30', useBerths: true },
            { label: 'B4', coachClass: '3A', seatNumbers: '28-30, 32, 56, 58-62, 64-70, 72', useBerths: true },
            { label: 'B5', coachClass: '3A', seatNumbers: '34-38, 40, 42-46, 48-56, 65-70', useBerths: true },
          ],
        },
      });
      assert.equal(res.status, 201);
      assert.equal(res.json.data.coaches[0].seat_count, 12);
      assert.equal(res.json.data.coaches[1].seat_count, 18);
      assert.equal(res.json.data.coaches[2].seat_count, 26);

      const unitId = res.json.data.id;
      const grid = await api(base, `/api/transport/units/${unitId}/coaches`);
      const b2Seats = grid.json.data.coaches[0].seats.map((s) => s.seat_number);
      assert.deepEqual(b2Seats, [17, 18, 19, 20, 21, 22, 25, 26, 27, 28, 29, 30]);

      const autoRes = await api(base, '/api/transport/assign', {
        method: 'POST',
        body: { autoAssign: true, unitId, userIds: [STU_1, STU_2] },
      });
      assert.equal(autoRes.status, 200);
      assert.equal(autoRes.json.data[0].coach_number, 'B2');
      assert.equal(autoRes.json.data[0].seat_no, '17 (LB)');
      assert.equal(autoRes.json.data[1].coach_number, 'B2');
      assert.equal(autoRes.json.data[1].seat_no, '18 (MB)');

      // Unpublished unit hides allocation from student
      const stuHidden = await api(base, '/api/transport/overview', { userId: STU_1 });
      assert.equal(stuHidden.status, 200);
      assert.equal(stuHidden.json.data.units.length, 0);
      assert.equal(stuHidden.json.data.myAssignment, null);

      // Admin publishes unit -> student sees their allocation
      const pub = await api(base, `/api/transport/units/${unitId}`, {
        method: 'PATCH',
        body: { isPublished: true },
      });
      assert.equal(pub.status, 200);
      assert.equal(pub.json.data.is_published, true);

      const stuVisible = await api(base, '/api/transport/overview', { userId: STU_1 });
      assert.equal(stuVisible.status, 200);
      assert.equal(stuVisible.json.data.units.length, 1);
      assert.equal(stuVisible.json.data.myAssignment.seat_no, '17 (LB)');
    });
  });
});
