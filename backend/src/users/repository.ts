import type { Pool } from 'pg';
import type { SessionUser } from '../auth/types.js';
import type { UserRepository } from './types.js';

export function createUserRepository(pool: Pick<Pool, 'query'>): UserRepository {
  return {
    async createUser(input) {
      const result = await pool.query<SessionUser>(
        `INSERT INTO usuarios (nombre, correo, contrasena, rol, activo)
         VALUES ($1, $2, $3, $4, TRUE)
         ON CONFLICT (correo) DO NOTHING
         RETURNING id_usuario AS id, nombre AS name, correo AS email, rol AS role`,
        [input.name, input.email, input.passwordHash, input.role],
      );
      return result.rows[0];
    },
  };
}
