import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { compare } from 'bcryptjs';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { createAuthRepository } from '../src/auth/repository.js';
import { hashToken } from '../src/auth/session.js';
import { createCategoryRepository } from '../src/categories/repository.js';
import { createDatabase } from '../src/database.js';
import { createRequestRepository } from '../src/requests/repository.js';
import { createUserRepository } from '../src/users/repository.js';

const url = process.env.TEST_USERS_DATABASE_URL;
const origin = 'http://localhost:8443';

test('administración crea cuentas reales, conserva sesión y las nuevas cuentas completan una solicitud', { skip: !url }, async () => {
  assert.ok(url);
  const database = createDatabase(url);
  const createdIds: string[] = [];
  const hashes: string[] = [];
  let requestId: string | undefined;
  try {
    const app = createApp({ frontendOrigin: origin, authRepository: createAuthRepository(database.pool),
      categoryRepository: createCategoryRepository(database.pool), requestRepository: createRequestRepository(database.pool),
      userRepository: createUserRepository(database.pool) });
    const admin = request.agent(app);
    const login = async (agent: request.Agent, email: string, password: string) => {
      const response = await agent.post('/api/auth/login').set('Origin', origin).send({ email, password }).expect(200);
      const cookies = response.headers['set-cookie'] as unknown as string[];
      const cookie = cookies.find(c => c.startsWith('cr2_session='));
      assert.ok(cookie);
      hashes.push(hashToken(cookie.split(';')[0].split('=')[1]));
      return response.body.user;
    };
    const originalAdmin = await login(admin, 'admin@cr2.do', 'demo123');
    const suffix = randomUUID();
    const password = 'Prueba-beta-2026!';
    const accounts: Array<{ id: string; email: string }> = [];
    for (const role of ['resident', 'maintenance'] as const) {
      const email = `${role}-${suffix}@cr2.test`;
      const response = await admin.post('/api/users').set('Origin', origin)
        .send({ name: `Prueba ${role}`, email: ` ${email.toUpperCase()} `, password, role, active: false }).expect(201);
      createdIds.push(response.body.user.id);
      accounts.push(response.body.user);
      assert.equal(response.headers['set-cookie'], undefined);
      assert.equal(response.body.user.email, email);
      const stored = await database.pool.query('SELECT contrasena, activo, rol FROM usuarios WHERE id_usuario = $1', [response.body.user.id]);
      assert.equal(stored.rows[0].activo, true);
      assert.equal(stored.rows[0].rol, role === 'resident' ? 'residente' : 'mantenimiento');
      assert.ok(await compare(password, stored.rows[0].contrasena));
      assert.ok(!JSON.stringify(response.body).includes(stored.rows[0].contrasena));
    }
    assert.deepEqual((await admin.get('/api/auth/me').expect(200)).body.user, originalAdmin);
    await admin.post('/api/users').set('Origin', origin).send({ name: 'Duplicada', email: accounts[0].email.toUpperCase(), password, role: 'resident' }).expect(409);
    // La restricción UNIQUE debe decidir el ganador, incluso en peticiones simultáneas.
    const concurrentEmail = `concurrente-${suffix}@cr2.test`;
    const concurrent = await Promise.all([1, 2].map(() => admin.post('/api/users').set('Origin', origin)
      .send({ name: 'Concurrente', email: concurrentEmail, password, role: 'resident' })));
    for (const response of concurrent) if (response.status === 201) createdIds.push(response.body.user.id);
    assert.deepEqual(concurrent.map(r => r.status).sort(), [201, 409]);
    const resident = request.agent(app);
    const technician = request.agent(app);
    await login(resident, accounts[0].email, password);
    await login(technician, accounts[1].email, password);
    await resident.post('/api/users').set('Origin', origin).send({}).expect(403);
    await technician.post('/api/users').set('Origin', origin).send({}).expect(403);
    const techList = await admin.get('/api/technicians').expect(200);
    assert.ok(techList.body.technicians.some((t: { id: string }) => t.id === accounts[1].id));
    const categories = await resident.get('/api/categories').expect(200);
    const created = await resident.post('/api/requests').set('Origin', origin)
      .send({ categoryId: categories.body.categories[0].id, location: 'Torre de prueba', description: 'Solicitud creada por una cuenta registrada desde administración.' }).expect(201);
    requestId = created.body.request.id;
    assert.equal(created.body.request.residentId, accounts[0].id);
    await admin.patch(`/api/requests/${requestId}/assignment`).set('Origin', origin).send({ technicianId: accounts[1].id }).expect(200);
    await technician.patch(`/api/requests/${requestId}/status`).set('Origin', origin).send({ status: 'En proceso' }).expect(200);
    await technician.patch(`/api/requests/${requestId}/status`).set('Origin', origin).send({ status: 'Resuelta', description: 'Trabajo de prueba finalizado correctamente.' }).expect(200);
    const result = await resident.get(`/api/requests/${requestId}`).expect(200);
    assert.equal(result.body.request.status, 'Resuelta');
    assert.equal(result.body.request.history.length, 4);
  } finally {
    try {
      if (requestId) {
        await database.pool.query('DELETE FROM historial_estados WHERE id_solicitud = $1', [requestId]);
        await database.pool.query('DELETE FROM asignaciones WHERE id_solicitud = $1', [requestId]);
        await database.pool.query('DELETE FROM solicitudes WHERE id_solicitud = $1', [requestId]);
      }
      await database.pool.query('DELETE FROM sesiones WHERE token_hash = ANY($1::text[])', [hashes]);
      await database.pool.query('DELETE FROM usuarios WHERE id_usuario = ANY($1::int[])', [createdIds]);
    } finally { await database.close(); }
  }
});
