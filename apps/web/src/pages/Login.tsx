import { useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { api } from '../api/client';
import { useAuth } from '../auth';
import { ErrorBox } from '../components/ui';

export function LoginPage({ mode }: { mode: 'login' | 'register' }) {
  const { user, refresh } = useAuth();
  const nav = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  if (user) return <Navigate to={user.role === 'PATIENT' ? '/slots' : '/appointments'} replace />;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api(mode === 'login' ? '/auth/login' : '/auth/register', {
        method: 'POST',
        body: JSON.stringify(mode === 'login' ? { email, password } : { email, password, fullName }),
      });
      await refresh();
      nav('/');
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card narrow">
      <h1>{mode === 'login' ? 'Вход' : 'Регистрация пациента'}</h1>
      <form onSubmit={submit} noValidate={false}>
        {mode === 'register' && (
          <label>
            ФИО
            <input
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              required
              minLength={2}
              maxLength={120}
              autoComplete="name"
            />
          </label>
        )}
        <label>
          Email
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" />
        </label>
        <label>
          Пароль
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            minLength={8}
            autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
          />
        </label>
        <ErrorBox error={error} />
        <button type="submit" disabled={busy}>
          {busy ? 'Подождите…' : mode === 'login' ? 'Войти' : 'Зарегистрироваться'}
        </button>
      </form>
      {mode === 'login' ? (
        <>
          <p>
            Нет аккаунта? <Link to="/register">Регистрация</Link>
          </p>
          <details className="muted">
            <summary>Демо-учётные записи</summary>
            <ul>
              <li>patient@clinic.local / Patient123!</li>
              <li>doctor@clinic.local / Doctor123!</li>
              <li>admin@clinic.local / Admin123!</li>
            </ul>
          </details>
        </>
      ) : (
        <p>
          Уже зарегистрированы? <Link to="/login">Войти</Link>
        </p>
      )}
    </section>
  );
}
