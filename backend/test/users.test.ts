import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compare } from 'bcryptjs';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { hashToken } from '../src/auth/session.js';
import type { AuthRepository, SessionUser } from '../src/auth/types.js';
import type { NewUserInput, UserRepository } from '../src/users/types.js';

const origin = 'http://localhost:8443';
const cookie = `cr2_session=${'a'.repeat(64)}`;
const valid = { name: '  Ana Pérez  ', email: '  ANA@CR2.DO  ', password: 'Prueba123!', role: 'resident' };

function setup(role: SessionUser['role'] = 'administrador', custom?: UserRepository) {
  const saved: NewUserInput[] = [];
  const admin: SessionUser = { id: 3, name: 'Admin', email: 'admin@cr2.do', role };
  const authRepository: AuthRepository = {
    async findUserByEmail() { return undefined; },
    async findSession(tokenHash) { return tokenHash === hashToken('a'.repeat(64)) ? admin : undefined; },
    async createSession() { return false; },
    async deleteSession() {},
    async listTechnicians() { return []; },
  };
  const userRepository: UserRepository = custom ?? {
    async createUser(input) {
      if (saved.some(u => u.email === input.email)) return undefined;
      saved.push(input);
      return { id: 9, name: input.name, email: input.email, role: input.role };
    },
  };
  return { app: createApp({ frontendOrigin: origin, authRepository, userRepository }), saved };
}

test('registro exige sesión y administración antes de procesar datos', async () => {
  const { app, saved } = setup();
  await request(app).post('/api/users').set('Origin', origin).send(valid).expect(401);
  assert.equal(saved.length, 0);
  for (const role of ['residente', 'mantenimiento'] as const) {
    const other = setup(role);
    const response = await request(other.app).post('/api/users').set('Cookie', cookie).set('Origin', origin).send(valid).expect(403);
    assert.equal(response.body.error.code, 'FORBIDDEN');
    assert.equal(other.saved.length, 0);
  }
});

test('administración registra residentes y técnicos, normaliza datos y guarda solo bcrypt', async () => {
  for (const role of ['resident', 'maintenance'] as const) {
    const { app, saved } = setup();
    const response = await request(app).post('/api/users').set('Cookie', cookie).set('Origin', origin)
      .send({ ...valid, role, id: 3, active: false, passwordHash: 'no-confiar' }).expect(201);
    assert.equal(saved[0].name, 'Ana Pérez');
    assert.equal(saved[0].email, 'ana@cr2.do');
    assert.equal(saved[0].role, role === 'resident' ? 'residente' : 'mantenimiento');
    assert.notEqual(saved[0].passwordHash, valid.password);
    assert.ok(await compare(valid.password, saved[0].passwordHash));
    assert.deepEqual(response.body.user, { id: '9', name: 'Ana Pérez', email: 'ana@cr2.do', role, initials: 'AP' });
    assert.equal(response.headers['set-cookie'], undefined);
    assert.equal(response.headers['cache-control'], 'no-store');
    assert.ok(!JSON.stringify(response.body).includes(valid.password));
    assert.ok(!JSON.stringify(response.body).includes(saved[0].passwordHash));
  }
});

test('rechaza administradores, roles inventados y cuerpos o campos inválidos', async () => {
  const { app, saved } = setup();
  const invalid = [
    null, [], {}, { ...valid, role: 'admin' }, { ...valid, role: 'administrador' },
    { ...valid, role: 'residente' }, { ...valid, role: null },
    { ...valid, name: ' ' }, { ...valid, name: 'a'.repeat(101) }, { ...valid, name: 'Ana\0' },
    { ...valid, email: 'sin-correo' }, { ...valid, email: 'a'.repeat(145) + '@cr2.do' },
    { ...valid, password: 'demo123' }, { ...valid, password: ' '.repeat(8) },
    { ...valid, password: 'a'.repeat(73) }, { ...valid, password: 'á'.repeat(37) },
    { ...valid, password: 'clave\0valida' },
  ];
  for (const body of invalid) {
    const response = await request(app).post('/api/users').set('Cookie', cookie).set('Origin', origin).set('Content-Type', 'application/json').send(JSON.stringify(body)).expect(400);
    assert.equal(response.body.error.code, body === null ? 'INVALID_JSON' : 'INVALID_INPUT');
  }
  assert.equal(saved.length, 0);
});

test('acepta una contraseña de exactamente 72 bytes sin recortarla', async () => {
  const { app, saved } = setup();
  const password = 'á'.repeat(36);
  await request(app).post('/api/users').set('Cookie', cookie).set('Origin', origin).send({ ...valid, password }).expect(201);
  assert.ok(await compare(password, saved[0].passwordHash));
});

test('el correo repetido devuelve 409 sin crear otra cuenta', async () => {
  const { app, saved } = setup();
  const send = () => request(app).post('/api/users').set('Cookie', cookie).set('Origin', origin).send(valid);
  await send().expect(201);
  const response = await send().expect(409);
  assert.equal(response.body.error.code, 'EMAIL_IN_USE');
  assert.equal(saved.length, 1);
});

test('registro rechaza origen ajeno y cuerpo no JSON', async () => {
  const { app, saved } = setup();
  await request(app).post('/api/users').set('Cookie', cookie).set('Origin', 'https://ajeno.example').send(valid).expect(403);
  await request(app).post('/api/users').set('Cookie', cookie).set('Origin', origin).type('text/plain').send(JSON.stringify(valid)).expect(415);
  assert.equal(saved.length, 0);
});

test('fallos del repositorio no exponen datos internos ni contraseñas', async () => {
  const { app } = setup('administrador', { async createUser() { throw new Error('postgresql://privado:secreto@servidor/base'); } });
  const response = await request(app).post('/api/users').set('Cookie', cookie).set('Origin', origin).send(valid).expect(500);
  assert.deepEqual(response.body, { error: { code: 'INTERNAL_ERROR', message: 'Error interno del servidor.' } });
});

test('registro sin configuración responde 503 sin ofrecer acceso público', async () => {
  const app = createApp({ frontendOrigin: origin });
  const response = await request(app).post('/api/users').set('Origin', origin).send(valid).expect(503);
  assert.equal(response.body.error.code, 'AUTH_UNAVAILABLE');
});
