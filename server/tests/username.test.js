import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../server.js';
import {
  validateUsername,
  normalizeUsername,
  deriveUsernameFromEmail,
  toInternalAuthEmail,
  formatDisplayNameFromUsername,
  getProfileUsername,
  INTERNAL_AUTH_EMAIL_DOMAIN,
} from '../../shared/username.js';

async function startTestServer(app) {
  const server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  const { port } = server.address();
  return { server, baseUrl: `http://127.0.0.1:${port}` };
}

describe('Username validation & auth endpoints', () => {
  it('accepts valid usernames and normalizes uppercase to lowercase', () => {
    for (const sample of ['admin', 'a-man-govind', 'MGP23CS023', 'fahad.hashim', 'prof_anitha', 'a1b', 'student-2026_1']) {
      const res = validateUsername(sample);
      assert.equal(res.valid, true, `Expected "${sample}" to be valid, got: ${res.error}`);
      assert.equal(res.normalized, normalizeUsername(sample));
      assert.equal(res.error, null);
    }
  });

  it('rejects invalid usernames according to strict rules', () => {
    const invalidCases = [
      '',
      '  ',
      'ab',
      'a'.repeat(31),
      'user@college.edu',
      'user name',
      '.leadingdot',
      'trailingdot.',
      '-leadinghyphen',
      'trailinghyphen-',
      '_leadingunderscore',
      'trailingunderscore_',
      'double--hyphen',
      'double..dot',
      'double__under',
      'dot._under',
      'under_.dot',
      'user$symbol',
    ];

    for (const sample of invalidCases) {
      const res = validateUsername(sample);
      assert.equal(res.valid, false, `Expected "${sample}" to be rejected`);
      assert.ok(res.error, `Expected error message for "${sample}"`);
    }
  });

  it('maps usernames cleanly to internal auth emails and display names', () => {
    assert.equal(toInternalAuthEmail('a-man-govind'), `a-man-govind@${INTERNAL_AUTH_EMAIL_DOMAIN}`);
    assert.equal(deriveUsernameFromEmail('admin@college.edu'), 'admin');
    assert.equal(deriveUsernameFromEmail('Fahad.Bin@saintgits.org'), 'fahad.bin');
    assert.equal(formatDisplayNameFromUsername('a-man-govind'), 'A Man Govind');
    assert.equal(formatDisplayNameFromUsername('prof.anitha_menon'), 'Prof Anitha Menon');
    assert.equal(getProfileUsername({ username: 'fahad23', email: 'other@x.com' }), 'fahad23');
    assert.equal(getProfileUsername({ email: 'admin@college.edu' }), 'admin');
  });

  it('rejects email inputs and invalid usernames on /api/auth/login and /api/auth/sign-in-or-request', async () => {
    const app = createApp({ env: { NODE_ENV: 'production', CORS_ORIGIN: 'https://ivconnect.vercel.app' } });
    const { server, baseUrl } = await startTestServer(app);
    try {
      const badLogin = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'student@college.edu', password: 'secretpassword' }),
      });
      assert.equal(badLogin.status, 400);
      const badLoginJson = await badLogin.json();
      assert.match(badLoginJson.error, /cannot contain spaces or @/i);

      const badRequest = await fetch(`${baseUrl}/api/auth/sign-in-or-request`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'ab', password: 'secretpassword', role: 'student' }),
      });
      assert.equal(badRequest.status, 400);
      const badReqJson = await badRequest.json();
      assert.match(badReqJson.error, /3 and 30/i);
    } finally {
      server.close();
    }
  });
});
