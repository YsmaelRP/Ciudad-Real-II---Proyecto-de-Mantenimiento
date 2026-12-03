import type { SessionUser } from '../auth/types.js';

export type NewUserInput = {
  name: string;
  email: string;
  passwordHash: string;
  role: 'residente' | 'mantenimiento';
};

export interface UserRepository {
  // La restricción UNIQUE resuelve también dos registros simultáneos del mismo correo.
  createUser(input: NewUserInput): Promise<SessionUser | undefined>;
}
