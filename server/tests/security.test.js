import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createApp, validateServerStartupEnv } from '../server.js';
import { issueServerToken, verifyServerToken } from '../middleware/auth.js';
import { buildQrUrl } from '../services/attendanceTokens.js';

const ORIGINAL_JWT_SECRET = process.env.JWT_SECRET;

async function startTestServer(app) {
  const server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  const { port } = server.address();
  return { server, baseUrl: `http://127.0.0.1:${port}` };
}

describe('P0/P1 Security & Scalability Hardening', () => {
  beforeEach(() => {
    process.env.JWT_SECRET = 'test-only-32-byte-secret-value-000000';
  });

  afterEach(() => {
    if (ORIGINAL_JWT_SECRET === undefined) {
      delete process.env.JWT_SECRET;
    } else {
      process.env.JWT_SECRET = ORIGINAL_JWT_SECRET;
    }
  });

  it('P0-1/P0-2/P0-3: refuses startup when any required secret or DB var is missing', () => {
    const valid = {
      JWT_SECRET: 'random-32-byte-secret-value',
      ADMIN_INITIAL_PASSWORD: 'StrongPassword#2026!',
      SUPABASE_URL: 'https://example.supabase.co',
      SUPABASE_SERVICE_ROLE_KEY: 'sb_secret_example_service_role_key',
    };
    assert.doesNotThrow(() => validateServerStartupEnv(valid));

    for (const key of ['JWT_SECRET', 'ADMIN_INITIAL_PASSWORD', 'SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY']) {
      const broken = { ...valid };
      delete broken[key];
      assert.throws(() => validateServerStartupEnv(broken), new RegExp(key));
    }
  });

  it('P0-3: rejects tokens signed with old hardcoded secret or missing JWT_SECRET', () => {
    const payload = Buffer.from(
      JSON.stringify({
        id: '11111111-1111-4111-8111-111111111111',
        email: 'admin@college.edu',
        role: 'admin',
        exp: Date.now() + 60_000,
      })
    ).toString('base64url');
    const oldSig = crypto
      .createHmac('sha256', 'iv-connect-server-signing-key')
      .update(payload)
      .digest('base64url');
    assert.equal(verifyServerToken(`ivsrv.${payload}.${oldSig}`), null);

    delete process.env.JWT_SECRET;
    assert.throws(() =>
      issueServerToken({ id: '11111111-1111-4111-8111-111111111111', email: 'a@b.c', role: 'admin' })
    );
  });

  it('P0-2: rejects synthetic usr_admin_01 token with 401', async () => {
    const app = createApp({ env: { NODE_ENV: 'production', CORS_ORIGIN: 'https://ivconnect.vercel.app' } });
    const { server, baseUrl } = await startTestServer(app);
    try {
      const res = await fetch(`${baseUrl}/api/admin/system-metrics`, {
        headers: { Authorization: 'Bearer usr_admin_01' },
      });
      assert.equal(res.status, 401);

      const res2 = await fetch(`${baseUrl}/api/auth/me`, {
        headers: { Authorization: 'Bearer token_usr_admin_01' },
      });
      assert.equal(res2.status, 401);
    } finally {
      server.close();
    }
  });

  it('P0-4: blocks arbitrary *.vercel.app origins and allows exact CORS_ORIGIN', async () => {
    const app = createApp({ env: { NODE_ENV: 'production', CORS_ORIGIN: 'https://ivconnect.vercel.app' } });
    const { server, baseUrl } = await startTestServer(app);
    try {
      const evilRes = await fetch(`${baseUrl}/api/health`, {
        headers: { Origin: 'https://random-app.vercel.app' },
      });
      assert.equal(evilRes.status, 403);

      const goodRes = await fetch(`${baseUrl}/api/health`, {
        headers: { Origin: 'https://ivconnect.vercel.app' },
      });
      assert.equal(goodRes.status, 200);
      assert.equal(goodRes.headers.get('access-control-allow-origin'), 'https://ivconnect.vercel.app');
    } finally {
      server.close();
    }
  });

  it('P0-5: enforces route role matrix across student, coordinator, and admin tokens', async () => {
    const app = createApp({ env: { NODE_ENV: 'production', CORS_ORIGIN: 'https://ivconnect.vercel.app' } });
    const { server, baseUrl } = await startTestServer(app);
    try {
      const studentToken = issueServerToken({
        id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
        email: 'student@college.edu',
        role: 'student',
      });
      const coordToken = issueServerToken({
        id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
        email: 'coord@college.edu',
        role: 'coordinator',
      });

      // Student denied admin & coordinator endpoints
      const adminRes = await fetch(`${baseUrl}/api/admin/users`, {
        headers: { Authorization: `Bearer ${studentToken}` },
      });
      assert.equal(adminRes.status, 403);

      const metricsRes = await fetch(`${baseUrl}/api/admin/system-metrics`, {
        headers: { Authorization: `Bearer ${studentToken}` },
      });
      assert.equal(metricsRes.status, 403);

      const coordStudentsRes = await fetch(`${baseUrl}/api/coordinator/students`, {
        headers: { Authorization: `Bearer ${studentToken}` },
      });
      assert.equal(coordStudentsRes.status, 403);

      const studentCoordReqs = await fetch(`${baseUrl}/api/coordinator/requests`, {
        headers: { Authorization: `Bearer ${studentToken}` },
      });
      assert.equal(studentCoordReqs.status, 403);

      const studentCoordApprove = await fetch(
        `${baseUrl}/api/coordinator/requests/11111111-1111-4111-8111-111111111111/approve`,
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${studentToken}` },
        }
      );
      assert.equal(studentCoordApprove.status, 403);

      const broadcastRes = await fetch(`${baseUrl}/api/announcements`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${studentToken}`,
        },
        body: JSON.stringify({ title: 'Test', content: 'Test notice' }),
      });
      assert.equal(broadcastRes.status, 403);

      // Coordinator authorized on scoped student request review routes (reaches DB guard 503 rather than 403)
      const coordToCoordReqs = await fetch(`${baseUrl}/api/coordinator/requests`, {
        headers: { Authorization: `Bearer ${coordToken}` },
      });
      assert.notEqual(coordToCoordReqs.status, 403);
      assert.notEqual(coordToCoordReqs.status, 401);

      // Coordinator still denied admin-only endpoints
      const coordToAdmin = await fetch(`${baseUrl}/api/admin/users`, {
        headers: { Authorization: `Bearer ${coordToken}` },
      });
      assert.equal(coordToAdmin.status, 403);
    } finally {
      server.close();
    }
  });

  it('P1-1: allows 100 distinct student logins from shared NAT IP without 429 while throttling single username', async () => {
    const app = createApp({ env: { NODE_ENV: 'production', CORS_ORIGIN: 'https://ivconnect.vercel.app' } });
    const { server, baseUrl } = await startTestServer(app);
    try {
      const sharedResults = await Promise.all(
        Array.from({ length: 100 }, (_, i) =>
          fetch(`${baseUrl}/api/auth/login`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-Forwarded-For': '203.0.113.10',
            },
            body: JSON.stringify({ username: `student${i}`, password: 'pass' }),
          }).then((r) => r.status)
        )
      );
      assert.equal(
        sharedResults.filter((s) => s === 429).length,
        0,
        '100 distinct students on shared NAT IP must not hit 429'
      );

      let throttled = false;
      for (let i = 0; i < 30; i++) {
        const res = await fetch(`${baseUrl}/api/auth/login`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Forwarded-For': '203.0.113.10',
          },
          body: JSON.stringify({ username: 'bruteforce', password: 'wrong' }),
        });
        if (res.status === 429) {
          throttled = true;
          break;
        }
      }
      assert.equal(throttled, true, 'Repeated attempts against one account should throttle with 429');
    } finally {
      server.close();
    }
  });

  it('P1-5: buildQrUrl defaults to live ivconnect.vercel.app domain', () => {
    const url = buildQrUrl(undefined, 'v1.a.b.1.sig');
    assert.ok(url.startsWith('https://ivconnect.vercel.app/student/attendance/scan?t='));
  });

  it('POST /api/auth/change-password requires auth and validates password fields', async () => {
    const app = createApp({ env: { NODE_ENV: 'production', CORS_ORIGIN: 'https://ivconnect.vercel.app' } });
    const { server, baseUrl } = await startTestServer(app);
    try {
      const unauth = await fetch(`${baseUrl}/api/auth/change-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword: 'old-password', newPassword: 'new-password-123' }),
      });
      assert.equal(unauth.status, 401);

      const studentToken = issueServerToken({
        id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
        email: 'student@college.edu',
        role: 'student',
      });

      const missingCur = await fetch(`${baseUrl}/api/auth/change-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${studentToken}` },
        body: JSON.stringify({ newPassword: 'new-password-123' }),
      });
      assert.equal(missingCur.status, 400);

      const shortNew = await fetch(`${baseUrl}/api/auth/change-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${studentToken}` },
        body: JSON.stringify({ currentPassword: 'old-password', newPassword: 'short' }),
      });
      assert.equal(shortNew.status, 400);

      const samePass = await fetch(`${baseUrl}/api/auth/change-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${studentToken}` },
        body: JSON.stringify({ currentPassword: 'same-password-123', newPassword: 'same-password-123' }),
      });
      assert.equal(samePass.status, 400);

      const unauthHelplines = await fetch(`${baseUrl}/api/helplines`);
      assert.equal(unauthHelplines.status, 401);

      const unauthPushKey = await fetch(`${baseUrl}/api/push/vapid-public-key`);
      assert.equal(unauthPushKey.status, 401);

      const unauthPushSub = await fetch(`${baseUrl}/api/push/subscribe`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ subscription: {} }),
      });
      assert.equal(unauthPushSub.status, 401);

      const authedPushKey = await fetch(`${baseUrl}/api/push/vapid-public-key`, {
        headers: { Authorization: `Bearer ${studentToken}` },
      });
      assert.equal(authedPushKey.status, 200);

      // Transport allocation RBAC & validation
      const unauthTransport = await fetch(`${baseUrl}/api/transport/overview`);
      assert.equal(unauthTransport.status, 401);

      const studentTransportUnit = await fetch(`${baseUrl}/api/transport/units`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${studentToken}` },
        body: JSON.stringify({ mode: 'train', name: 'Rajdhani', number: '12951' }),
      });
      assert.equal(studentTransportUnit.status, 403);

      const coordToken = issueServerToken({
        id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
        email: 'coord@college.edu',
        role: 'coordinator',
      });
      const coordAssign = await fetch(`${baseUrl}/api/transport/assign`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${coordToken}` },
        body: JSON.stringify({
          userId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
          mode: 'bus',
          busName: 'Bus 1',
          busNumber: 'KL-05-AB-1234',
        }),
      });
      assert.equal(coordAssign.status, 403);

      const adminToken = issueServerToken({
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        email: 'admin@college.edu',
        role: 'admin',
      });
      const trainMissingSeat = await fetch(`${baseUrl}/api/transport/assign`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({
          userId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
          mode: 'train',
          trainName: 'Rajdhani Express',
          trainNumber: '12951',
          coachNumber: 'B3',
          seatNo: '',
        }),
      });
      assert.equal(trainMissingSeat.status, 400);
    } finally {
      server.close();
    }
  });
});
