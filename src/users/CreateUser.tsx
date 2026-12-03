import { useState, type FormEvent } from 'react';
import { createUser, type AuthUser, type NewUserInput } from '../api/auth';
import { ApiError } from '../api/client';

export function CreateUser({ onSessionExpired }: { onSessionExpired: (failure: unknown) => boolean }) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [role, setRole] = useState<NewUserInput['role']>('resident');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [created, setCreated] = useState<AuthUser | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (submitting) return;
    setError('');
    setCreated(null);
    if (name.trim().length < 2 || name.trim().length > 100) { setError('Indica un nombre de entre 2 y 100 caracteres.'); return; }
    if (email.trim().length > 150 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) { setError('Indica un correo electrónico válido.'); return; }
    if (password.trim().length < 8 || new TextEncoder().encode(password).length > 72) { setError('La contraseña debe tener al menos 8 caracteres y no superar 72 bytes.'); return; }
    if (password !== confirmation) { setError('Las contraseñas no coinciden.'); return; }
    setSubmitting(true);
    try {
      const user = await createUser({ name: name.trim(), email: email.trim().toLowerCase(), password, role });
      setCreated(user);
      setName('');
      setEmail('');
      setPassword('');
      setConfirmation('');
      setRole('resident');
    } catch (failure) {
      if (!onSessionExpired(failure)) setError(failure instanceof ApiError ? failure.message : 'No se pudo registrar la cuenta. Inténtalo de nuevo.');
    } finally {
      setSubmitting(false);
    }
  };

  return <>
    <section className="page-heading"><div><p className="eyebrow">Administración</p><h1>Registrar usuario</h1><p>Crea cuentas de residentes y del personal de mantenimiento.</p></div></section>
    <div className="form-layout">
      <form className="card request-form" onSubmit={(event) => { void submit(event); }} noValidate>
        <div className="section-heading"><div><h2>Datos de la cuenta</h2><p>Todos los campos son obligatorios.</p></div></div>
        <div className="field-grid">
          <label className="field">Nombre completo<input value={name} onChange={e => setName(e.target.value)} maxLength={100} autoComplete="off" disabled={submitting}/></label>
          <label className="field">Correo electrónico<input type="email" value={email} onChange={e => setEmail(e.target.value)} maxLength={150} autoComplete="off" disabled={submitting}/></label>
          <label className="field">Tipo de cuenta<select value={role} onChange={e => setRole(e.target.value as NewUserInput['role'])} disabled={submitting}><option value="resident">Residente</option><option value="maintenance">Mantenimiento</option></select></label>
          <label className="field">Contraseña inicial<input type="password" aria-label="Contraseña inicial" aria-describedby="new-user-password-help" value={password} onChange={e => setPassword(e.target.value)} autoComplete="new-password" disabled={submitting}/><small id="new-user-password-help">Mínimo 8 caracteres; máximo 72 bytes. No uses contraseñas reales en la demostración.</small></label>
          <label className="field">Confirmar contraseña<input type="password" value={confirmation} onChange={e => setConfirmation(e.target.value)} autoComplete="new-password" disabled={submitting}/></label>
        </div>
        {error && <div className="form-error" role="alert">{error}</div>}
        {created && <div className="integration-notice" role="status"><strong>Cuenta creada correctamente.</strong><p>{created.name} · {created.email} · {created.role === 'resident' ? 'Residente' : 'Mantenimiento'}</p><p>La persona ya puede iniciar sesión. Tu sesión de administración permanece abierta.</p></div>}
        <div className="form-actions"><button className="btn primary" type="submit" disabled={submitting}>{submitting ? 'Creando cuenta…' : 'Crear cuenta'}</button></div>
      </form>
      <aside className="form-aside"><div className="info-card"><h3>Registro controlado</h3><p>Verifica que la persona pertenezca al residencial o al equipo de mantenimiento antes de crear su cuenta.</p><p>Las cuentas se crean activas. Entrega las credenciales directamente a su titular; la contraseña no se mostrará al guardar.</p><p>No hay registro público ni creación de administradores desde este formulario.</p></div></aside>
    </div>
  </>;
}
