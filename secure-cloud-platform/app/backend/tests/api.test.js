process.env.JWT_SECRET = process.env.JWT_SECRET || 'unit-test-only-jwt-secret';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { createApp } = require('../server');

function createMockPool() {
  const adminHash = bcrypt.hashSync('Admin123!', 4);
  const userHash = bcrypt.hashSync('User123!', 4);

  const users = [
    { id: 1, username: 'admin', password: adminHash, role: 'admin', created_at: '2026-01-01T00:00:00.000Z' },
    { id: 2, username: 'user', password: userHash, role: 'user', created_at: '2026-01-01T00:00:00.000Z' },
  ];

  const assets = [
    {
      id: 1,
      name: 'prod-web-01',
      ip_address: '10.0.1.10',
      os: 'Ubuntu 24.04',
      environment: 'Production',
      status: 'Actif',
      description: 'Serveur web principal',
    },
  ];

  return {
    async query(sql, params = []) {
      const normalized = sql.replace(/\s+/g, ' ').trim();

      if (normalized === 'SELECT 1') {
        return { rows: [{ '?column?': 1 }] };
      }

      if (normalized.startsWith('SELECT id, username, password, role FROM users WHERE username = $1')) {
        const found = users.filter((u) => u.username === params[0]);
        return { rows: found };
      }

      if (normalized.startsWith('SELECT id, username, role, created_at FROM users')) {
        return {
          rows: users.map(({ id, username, role, created_at }) => ({
            id,
            username,
            role,
            created_at,
          })),
        };
      }

      if (normalized.startsWith('SELECT id, name, ip_address, os, environment, status, description')) {
        return { rows: [...assets] };
      }

      if (normalized.startsWith('INSERT INTO assets')) {
        const newAsset = {
          id: assets.length + 1,
          name: params[0],
          ip_address: params[1],
          os: params[2],
          environment: params[3],
          status: params[4],
          description: params[5],
        };
        assets.push(newAsset);
        return { rows: [newAsset] };
      }

      if (normalized.startsWith('DELETE FROM assets WHERE id = $1')) {
        const idx = assets.findIndex((a) => a.id === params[0]);
        if (idx === -1) return { rows: [] };
        const [removed] = assets.splice(idx, 1);
        return { rows: [{ id: removed.id }] };
      }

      throw new Error(`Unhandled mock SQL: ${normalized}`);
    },
  };
}

async function startTestServer() {
  const pool = createMockPool();
  const app = createApp(pool);
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return { server, baseUrl: `http://127.0.0.1:${port}` };
}

test('SCAM Backend API unit tests', async (t) => {
  const { server, baseUrl } = await startTestServer();
  t.after(() => server.close());

  let adminToken = '';
  let userToken = '';

  await t.test('GET /api/health returns UP and CONNECTED', async () => {
    const res = await fetch(`${baseUrl}/api/health`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'UP');
    assert.equal(body.db, 'CONNECTED');
    assert.ok(body.version);
  });

  await t.test('POST /api/auth/login authenticates admin and user with JWT', async () => {
    const badRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: 'wrong' }),
    });
    assert.equal(badRes.status, 401);

    const adminRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: 'Admin123!' }),
    });
    assert.equal(adminRes.status, 200);
    const adminBody = await adminRes.json();
    assert.ok(adminBody.token);
    assert.equal(adminBody.user.role, 'admin');
    adminToken = adminBody.token;

    const decoded = jwt.decode(adminToken);
    assert.equal(decoded.username, 'admin');
    assert.equal(decoded.role, 'admin');
    assert.ok(decoded.exp - decoded.iat === 7200);

    const userRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'user', password: 'User123!' }),
    });
    assert.equal(userRes.status, 200);
    const userBody = await userRes.json();
    userToken = userBody.token;
  });

  await t.test('GET & POST /api/assets require JWT and work for authenticated users', async () => {
    const unauthRes = await fetch(`${baseUrl}/api/assets`);
    assert.equal(unauthRes.status, 401);

    const listRes = await fetch(`${baseUrl}/api/assets`, {
      headers: { Authorization: `Bearer ${userToken}` },
    });
    assert.equal(listRes.status, 200);
    const list = await listRes.json();
    assert.equal(list.length, 1);

    const createRes = await fetch(`${baseUrl}/api/assets`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${userToken}`,
      },
      body: JSON.stringify({
        name: 'staging-db-01',
        ip_address: '10.0.2.20',
        os: 'Debian 12',
        environment: 'Staging',
        status: 'Maintenance',
        description: 'Base de données staging',
      }),
    });
    assert.equal(createRes.status, 201);
    const created = await createRes.json();
    assert.equal(created.name, 'staging-db-01');
  });

  await t.test('DELETE /api/assets/:id and GET /api/users are restricted to admin role', async () => {
    const userUsersRes = await fetch(`${baseUrl}/api/users`, {
      headers: { Authorization: `Bearer ${userToken}` },
    });
    assert.equal(userUsersRes.status, 403);

    const adminUsersRes = await fetch(`${baseUrl}/api/users`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(adminUsersRes.status, 200);
    const usersList = await adminUsersRes.json();
    assert.equal(usersList.length, 2);
    assert.equal(usersList[0].password, undefined);

    const userDelRes = await fetch(`${baseUrl}/api/assets/1`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${userToken}` },
    });
    assert.equal(userDelRes.status, 403);

    const adminDelRes = await fetch(`${baseUrl}/api/assets/1`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(adminDelRes.status, 200);
  });

  await t.test('Security headers, input validation, JWT alg check, and rate limiting', async () => {
    // 1. Security headers
    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(healthRes.headers.get('x-frame-options'), 'DENY');
    assert.equal(healthRes.headers.get('referrer-policy'), 'no-referrer');
    assert.equal(healthRes.headers.get('cache-control'), 'no-store');
    assert.equal(healthRes.headers.get('x-powered-by'), null);

    // 2. Invalid IP address rejected
    const badIpRes = await fetch(`${baseUrl}/api/assets`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        name: 'bad-ip-host',
        ip_address: '999.999.999.999',
        os: 'Ubuntu 24.04',
        environment: 'Lab',
        status: 'Actif',
      }),
    });
    assert.equal(badIpRes.status, 400);

    // 3. Weak password rejected on user creation
    const weakPwdRes = await fetch(`${baseUrl}/api/users`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        username: 'newuser',
        password: '123',
        role: 'user',
      }),
    });
    assert.equal(weakPwdRes.status, 400);

    // 4. Forged alg=none JWT rejected
    const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
    const payload = Buffer.from(JSON.stringify({ id: 1, username: 'admin', role: 'admin' })).toString('base64url');
    const algNoneToken = `${header}.${payload}.`;
    const forgedRes = await fetch(`${baseUrl}/api/assets`, {
      headers: { Authorization: `Bearer ${algNoneToken}` },
    });
    assert.equal(forgedRes.status, 401);

    // 5. Login rate limiter triggers 429 after 10 attempts on a fresh server
    const rateServer = await startTestServer();
    try {
      let lastStatus = 0;
      for (let i = 0; i < 11; i++) {
        const res = await fetch(`${rateServer.baseUrl}/api/auth/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username: 'admin', password: 'wrong' }),
        });
        lastStatus = res.status;
      }
      assert.equal(lastStatus, 429);
    } finally {
      rateServer.server.close();
    }
  });
});

