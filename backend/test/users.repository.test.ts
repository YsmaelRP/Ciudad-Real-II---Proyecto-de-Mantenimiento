import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Pool } from 'pg';
import { createUserRepository } from '../src/users/repository.js';

test('registro SQL parametrizado fuerza cuenta activa y no devuelve la contraseña', async () => {
  let sql = '';
  let values: unknown[] = [];
  const row = { id: 8, name: 'Ana', email: 'ana@cr2.do', role: 'residente' };
  const pool = { async query(query: string, params: unknown[]) { sql = query; values = params; return { rows: [row] }; } } as unknown as Pool;
  const result = await createUserRepository(pool).createUser({ name: row.name, email: row.email, role: 'residente', passwordHash: 'hash-bcrypt' });
  assert.deepEqual(result, row);
  assert.deepEqual(values, ['Ana', 'ana@cr2.do', 'hash-bcrypt', 'residente']);
  assert.ok(sql.includes('VALUES ($1, $2, $3, $4, TRUE)'));
  assert.ok(sql.includes('ON CONFLICT (correo) DO NOTHING'));
  assert.ok(!sql.split('RETURNING')[1].includes('contrasena'));
});

test('el conflicto de correo se devuelve sin usuario creado', async () => {
  const pool = { async query() { return { rows: [] }; } } as unknown as Pool;
  assert.equal(await createUserRepository(pool).createUser({ name: 'Ana', email: 'ana@cr2.do', role: 'residente', passwordHash: 'hash' }), undefined);
});
