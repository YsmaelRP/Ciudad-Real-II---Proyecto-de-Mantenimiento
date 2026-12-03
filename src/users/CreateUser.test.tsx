import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import { createUser, type AuthUser } from '../api/auth';
import { ApiError } from '../api/client';
import { CreateUser } from './CreateUser';

vi.mock('../api/auth', () => ({ createUser: vi.fn() }));
const created: AuthUser = { id: '8', name: 'Ana Pérez', email: 'ana@cr2.do', role: 'resident', initials: 'AP' };

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(createUser).mockResolvedValue(created);
});

async function fill(password = 'Prueba123!') {
  const user = userEvent.setup();
  await user.type(screen.getByLabelText('Nombre completo'), 'Ana Pérez');
  await user.type(screen.getByLabelText('Correo electrónico'), 'ANA@CR2.DO');
  await user.type(screen.getByLabelText('Contraseña inicial'), password);
  await user.type(screen.getByLabelText('Confirmar contraseña'), password);
  return user;
}

it.each(['resident', 'maintenance'] as const)('registra una cuenta %s y borra las contraseñas al confirmar', async (role) => {
  vi.mocked(createUser).mockResolvedValue({ ...created, role });
  render(<CreateUser onSessionExpired={() => false}/>);
  expect(screen.getByText('Mínimo 8 caracteres.')).toBeInTheDocument();
  expect(screen.queryByText(/bytes|demostración|registro público/)).not.toBeInTheDocument();
  const user = await fill();
  await user.selectOptions(screen.getByLabelText('Tipo de cuenta'), role);
  await user.click(screen.getByRole('button', { name: 'Crear cuenta' }));
  expect(await screen.findByRole('status')).toHaveTextContent('Usuario registrado correctamente');
  expect(createUser).toHaveBeenCalledWith({ name: 'Ana Pérez', email: 'ana@cr2.do', password: 'Prueba123!', role });
  expect(screen.getByLabelText('Contraseña inicial')).toHaveValue('');
  expect(screen.getByLabelText('Confirmar contraseña')).toHaveValue('');
  expect(screen.queryByText('Prueba123!')).not.toBeInTheDocument();
  expect(screen.queryByText(/sesión de administración permanece abierta/)).not.toBeInTheDocument();
});

it('rechaza datos vacíos, contraseña inválida y confirmación distinta sin llamar a la API', async () => {
  render(<CreateUser onSessionExpired={() => false}/>);
  await userEvent.click(screen.getByRole('button', { name: 'Crear cuenta' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('nombre');
  const user = await fill('corta');
  await user.click(screen.getByRole('button', { name: 'Crear cuenta' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('al menos 8');
  await user.clear(screen.getByLabelText('Contraseña inicial'));
  await user.type(screen.getByLabelText('Contraseña inicial'), 'Prueba123!');
  await user.click(screen.getByRole('button', { name: 'Crear cuenta' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('no coinciden');
  await user.clear(screen.getByLabelText('Contraseña inicial'));
  await user.type(screen.getByLabelText('Contraseña inicial'), 'á'.repeat(37));
  await user.click(screen.getByRole('button', { name: 'Crear cuenta' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('demasiado larga');
  expect(createUser).not.toHaveBeenCalled();
});

it('muestra correo duplicado y permite corregirlo sin anunciar éxito', async () => {
  vi.mocked(createUser).mockRejectedValue(new ApiError(409, 'EMAIL_IN_USE', 'Ya existe una cuenta con ese correo.'));
  render(<CreateUser onSessionExpired={() => false}/>);
  const user = await fill();
  await user.click(screen.getByRole('button', { name: 'Crear cuenta' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Ya existe una cuenta');
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Crear cuenta' })).toBeEnabled();
});

it('bloquea el formulario durante el envío para evitar registros duplicados', async () => {
  let finish!: (user: AuthUser) => void;
  vi.mocked(createUser).mockReturnValue(new Promise(resolve => { finish = resolve; }));
  render(<CreateUser onSessionExpired={() => false}/>);
  const user = await fill();
  await user.click(screen.getByRole('button', { name: 'Crear cuenta' }));
  expect(screen.getByRole('button', { name: 'Creando cuenta…' })).toBeDisabled();
  expect(screen.getByLabelText('Nombre completo')).toBeDisabled();
  await user.click(screen.getByRole('button', { name: 'Creando cuenta…' }));
  expect(createUser).toHaveBeenCalledOnce();
  await act(async () => { finish(created); });
  expect(await screen.findByRole('status')).toHaveTextContent('Usuario registrado correctamente');
});

it('informa al control de sesión cuando la API devuelve 401', async () => {
  const expired = new ApiError(401, 'UNAUTHENTICATED', 'Debes iniciar sesión.');
  vi.mocked(createUser).mockRejectedValue(expired);
  const onExpired = vi.fn(() => true);
  render(<CreateUser onSessionExpired={onExpired}/>);
  const user = await fill();
  await user.click(screen.getByRole('button', { name: 'Crear cuenta' }));
  await waitFor(() => expect(onExpired).toHaveBeenCalledWith(expired));
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
});
