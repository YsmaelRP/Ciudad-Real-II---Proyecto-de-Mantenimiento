import { hash } from 'bcryptjs';
import { Router, type RequestHandler } from 'express';
import { requireRoles, requireTrustedJson } from '../auth/middleware.js';
import { publicUser } from '../auth/types.js';
import type { UserRepository } from './types.js';

export function createUsersRouter(options: {
  frontendOrigin: string;
  authenticate: RequestHandler;
  repository?: UserRepository;
}) {
  const router = Router();
  router.use('/users', (_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  router.post('/users', options.authenticate, requireRoles('administrador'), requireTrustedJson(options.frontendOrigin), async (req, res) => {
    if (!options.repository) {
      res.status(503).json({ error: { code: 'USERS_UNAVAILABLE', message: 'El registro de usuarios no está configurado.' } });
      return;
    }
    const body: unknown = req.body;
    const data = body && typeof body === 'object' && !Array.isArray(body) ? body as Record<string, unknown> : {};
    const name = typeof data.name === 'string' ? data.name.trim() : '';
    const email = typeof data.email === 'string' ? data.email.trim().toLowerCase() : '';
    const password = typeof data.password === 'string' ? data.password : '';
    // El contrato externo usa los mismos roles que React, nunca permite crear administradores.
    const role = data.role === 'resident' ? 'residente' : data.role === 'maintenance' ? 'mantenimiento' : undefined;
    if (name.length < 2 || name.length > 100 || /[\u0000-\u001f\u007f]/.test(name)) {
      res.status(400).json({ error: { code: 'INVALID_INPUT', message: 'Indica un nombre de entre 2 y 100 caracteres.' } });
      return;
    }
    if (email.length > 150 || !/^[^\s@\u0000-\u001f\u007f]+@[^\s@\u0000-\u001f\u007f]+\.[^\s@\u0000-\u001f\u007f]+$/.test(email)) {
      res.status(400).json({ error: { code: 'INVALID_INPUT', message: 'Indica un correo válido de hasta 150 caracteres.' } });
      return;
    }
    if (password.trim().length < 8 || Buffer.byteLength(password, 'utf8') > 72 || password.includes('\0')) {
      res.status(400).json({ error: { code: 'INVALID_INPUT', message: 'La contraseña debe tener al menos 8 caracteres y no superar 72 bytes.' } });
      return;
    }
    if (!role) {
      res.status(400).json({ error: { code: 'INVALID_INPUT', message: 'Solo puedes registrar residentes o personal de mantenimiento.' } });
      return;
    }
    const user = await options.repository.createUser({ name, email, role, passwordHash: await hash(password, 10) });
    if (!user) {
      res.status(409).json({ error: { code: 'EMAIL_IN_USE', message: 'Ya existe una cuenta con ese correo.' } });
      return;
    }
    // No iniciar sesión como la cuenta creada ni modificar la sesión administrativa.
    res.status(201).json({ user: publicUser(user) });
  });
  return router;
}
