import React, { useState } from 'react';
import {
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  updateProfile,
} from 'firebase/auth';
import { ArrowLeft, Eye, EyeOff, Lock, Mail, User } from 'lucide-react';
import { auth } from '../firebase';
import type { BootstrapAdminProfileInput } from '../services/cabFirestoreService';
import { LanguageToggle, useLanguage } from '../i18n/LanguageContext';
import { mapFirebaseAuthError } from '../i18n/translations';

interface LoginViewProps {
  onBootstrapAdminProfile?: (profile: BootstrapAdminProfileInput) => void;
  externalError?: string | null;
  onClearExternalError?: () => void;
}

type AuthScreenMode = 'signin' | 'setup' | 'forgot-email';

export const LoginView: React.FC<LoginViewProps> = ({
  onBootstrapAdminProfile,
  externalError,
  onClearExternalError,
}) => {
  const { lang, tr } = useLanguage();
  const [mode, setMode] = useState<AuthScreenMode>('signin');

  const [setupName, setSetupName] = useState('');
  const [setupEmail, setSetupEmail] = useState('');
  const [setupRole, setSetupRole] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [forgotEmail, setForgotEmail] = useState('');

  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const activeError = errorMessage || externalError || null;

  const handleSetupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);
    onClearExternalError?.();

    const cleanName = setupName.trim();
    const cleanEmail = setupEmail.trim().toLowerCase();
    const cleanRole =
      setupRole.trim() || (lang === 'pt' ? 'Engenheiro NOC Líder' : 'Lead NOC Engineer');

    if (!cleanName) {
      setErrorMessage(
        tr('Enter the administrator full name.', 'Introduza o nome completo do administrador.')
      );
      return;
    }
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setErrorMessage(
        tr('Enter a valid work email address.', 'Introduza um endereço de email profissional válido.')
      );
      return;
    }
    if (password.length < 8) {
      setErrorMessage(
        tr('Password must be at least 8 characters.', 'A palavra-passe deve ter pelo menos 8 caracteres.')
      );
      return;
    }
    if (password !== confirmPassword) {
      setErrorMessage(tr('Passwords do not match.', 'As palavras-passe não coincidem.'));
      return;
    }

    setSubmitting(true);
    try {
      onBootstrapAdminProfile?.({ name: cleanName, role: cleanRole });
      const cred = await createUserWithEmailAndPassword(auth, cleanEmail, password);
      await updateProfile(cred.user, { displayName: cleanName });
      setPassword('');
      setConfirmPassword('');
    } catch (err) {
      setErrorMessage(
        mapFirebaseAuthError(
          err,
          tr('Unable to create administrator account.', 'Não foi possível criar a conta de administrador.'),
          lang
        )
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);
    onClearExternalError?.();

    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@') || !password) {
      setErrorMessage(
        tr('Enter your work email and password.', 'Introduza o seu email profissional e palavra-passe.')
      );
      return;
    }

    setSubmitting(true);
    try {
      await signInWithEmailAndPassword(auth, cleanEmail, password);
      setPassword('');
    } catch (err) {
      setErrorMessage(
        mapFirebaseAuthError(
          err,
          tr('Unable to sign in. Please try again.', 'Não foi possível iniciar sessão. Tente novamente.'),
          lang
        )
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleForgotSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);
    onClearExternalError?.();

    const cleanEmail = forgotEmail.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setErrorMessage(
        tr(
          'Enter your registered work email address.',
          'Introduza o seu endereço de email profissional registado.'
        )
      );
      return;
    }

    setSubmitting(true);
    try {
      await sendPasswordResetEmail(auth, cleanEmail);
      setEmail(cleanEmail);
      setPassword('');
      setMode('signin');
      setSuccessMessage(
        tr(
          'Password reset link sent. Check your inbox to set a new password, then sign in.',
          'Ligação de redefinição enviada. Verifique a sua caixa de entrada para definir uma nova palavra-passe e inicie sessão.'
        )
      );
    } catch (err) {
      setErrorMessage(
        mapFirebaseAuthError(
          err,
          tr('Unable to send password reset email.', 'Não foi possível enviar o email de redefinição.'),
          lang
        )
      );
    } finally {
      setSubmitting(false);
    }
  };

  const switchMode = (nextMode: AuthScreenMode) => {
    setErrorMessage(null);
    setSuccessMessage(null);
    onClearExternalError?.();
    setShowPassword(false);
    if (nextMode === 'forgot-email') {
      setForgotEmail(email.includes('@') ? email.trim() : '');
    }
    setMode(nextMode);
  };

  return (
    <div className="min-h-screen w-full bg-slate-50 flex items-center justify-center px-4 py-6">
      <div className="w-full max-w-sm bg-white border border-slate-200 rounded-lg p-6 sm:p-7 shadow-xs space-y-5">
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-3.5">
          <div>
            <div className="text-xl font-bold tracking-tight text-slate-900">CAB</div>
            <div className="text-xs text-slate-500 mt-0.5">
              {tr('Technical Department – Task Control', 'Departamento Técnico – Controlo de Tarefas')}
            </div>
          </div>
          <LanguageToggle />
        </div>

        {mode === 'setup' ? (
          <form onSubmit={handleSetupSubmit} className="space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <h1 className="text-base font-semibold text-slate-900">
                {tr('Lead Admin Setup', 'Configuração do Administrador Principal')}
              </h1>
              <button
                type="button"
                onClick={() => switchMode('signin')}
                className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900 shrink-0"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>{tr('Sign In', 'Entrar')}</span>
              </button>
            </div>

            <p className="text-xs text-slate-600 leading-relaxed">
              {tr(
                'Initializes a new workspace with full Admin privileges (first-time setup only). Add additional Admins later under Staff.',
                'Inicializa uma nova área de trabalho com privilégios totais de Administrador (apenas na primeira configuração). Adicione outros administradores depois em Equipa.'
              )}
            </p>

            <div>
              <label
                htmlFor="setup-name"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                {tr('Full Name', 'Nome Completo')}
              </label>
              <div className="relative">
                <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="setup-name"
                  type="text"
                  required
                  autoComplete="name"
                  value={setupName}
                  onChange={(e) => setSetupName(e.target.value)}
                  placeholder={tr('Administrator full name', 'Nome completo do administrador')}
                  className="w-full min-h-[40px] pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-blue-700"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="setup-email"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                {tr('Work Email', 'Email Profissional')}
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="setup-email"
                  type="email"
                  required
                  autoComplete="email"
                  value={setupEmail}
                  onChange={(e) => setSetupEmail(e.target.value)}
                  placeholder={tr('name@company.com', 'nome@empresa.com')}
                  className="w-full min-h-[40px] pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-blue-700"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="setup-role"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                {tr('Job Title', 'Cargo / Função')}
              </label>
              <input
                id="setup-role"
                type="text"
                value={setupRole}
                onChange={(e) => setSetupRole(e.target.value)}
                placeholder={tr('Lead NOC Engineer', 'Engenheiro NOC Líder')}
                className="w-full min-h-[40px] px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-blue-700"
              />
            </div>

            <div>
              <label
                htmlFor="setup-password"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                {tr('Password (min. 8 characters)', 'Palavra-passe (mín. 8 caracteres)')}
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="setup-password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full min-h-[40px] pl-9 pr-10 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-blue-700"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={
                    showPassword
                      ? tr('Hide password', 'Ocultar palavra-passe')
                      : tr('Show password', 'Mostrar palavra-passe')
                  }
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-slate-700"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div>
              <label
                htmlFor="setup-confirm"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                {tr('Confirm Password', 'Confirmar Palavra-passe')}
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="setup-confirm"
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="w-full min-h-[40px] pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-blue-700"
                />
              </div>
            </div>

            {activeError && (
              <div
                role="alert"
                className="px-3 py-2 text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-md"
              >
                {activeError}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full min-h-[40px] px-4 py-2 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded-md transition-colors"
            >
              {submitting
                ? tr('Creating Account...', 'A criar conta...')
                : tr('Create Admin Account', 'Criar Conta de Administrador')}
            </button>
          </form>
        ) : mode === 'forgot-email' ? (
          <form onSubmit={handleForgotSubmit} className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h1 className="text-base font-semibold text-slate-900">
                {tr('Reset Password', 'Redefinir Palavra-passe')}
              </h1>
              <button
                type="button"
                onClick={() => switchMode('signin')}
                className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900 shrink-0"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>{tr('Sign In', 'Entrar')}</span>
              </button>
            </div>

            <p className="text-xs text-slate-600 leading-relaxed">
              {tr(
                'Enter your registered work email to receive a secure password setup or reset link.',
                'Introduza o seu email profissional registado para receber uma ligação segura de definição ou redefinição da palavra-passe.'
              )}
            </p>

            <div>
              <label
                htmlFor="forgot-email"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                {tr('Registered Work Email', 'Email Profissional Registado')}
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="forgot-email"
                  type="email"
                  required
                  autoComplete="email"
                  value={forgotEmail}
                  onChange={(e) => setForgotEmail(e.target.value)}
                  placeholder={tr('name@company.com', 'nome@empresa.com')}
                  className="w-full min-h-[40px] pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-blue-700"
                />
              </div>
            </div>

            {activeError && (
              <div
                role="alert"
                className="px-3 py-2 text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-md"
              >
                {activeError}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full min-h-[40px] px-4 py-2 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded-md transition-colors"
            >
              {submitting
                ? tr('Sending Link...', 'A enviar ligação...')
                : tr('Send Reset Link', 'Enviar Ligação de Redefinição')}
            </button>
          </form>
        ) : (
          <form onSubmit={handleLoginSubmit} className="space-y-4">
            <h1 className="text-base font-semibold text-slate-900">
              {tr('Staff Sign-In', 'Acesso da Equipa')}
            </h1>

            <div>
              <label
                htmlFor="login-email"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                {tr('Work Email', 'Email Profissional')}
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="login-email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={tr('name@company.com', 'nome@empresa.com')}
                  className="w-full min-h-[40px] pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-blue-700"
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label
                  htmlFor="login-password"
                  className="block text-xs font-medium text-slate-700"
                >
                  {tr('Password', 'Palavra-passe')}
                </label>
                <button
                  type="button"
                  onClick={() => switchMode('forgot-email')}
                  className="text-xs font-medium text-blue-700 hover:text-blue-900"
                >
                  {tr('Forgot password?', 'Esqueceu-se da palavra-passe?')}
                </button>
              </div>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full min-h-[40px] pl-9 pr-10 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-blue-700"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={
                    showPassword
                      ? tr('Hide password', 'Ocultar palavra-passe')
                      : tr('Show password', 'Mostrar palavra-passe')
                  }
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-slate-700"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {successMessage && (
              <div
                role="status"
                className="px-3 py-2 text-xs font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-md"
              >
                {successMessage}
              </div>
            )}

            {activeError && (
              <div
                role="alert"
                className="px-3 py-2 text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-md"
              >
                {activeError}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full min-h-[40px] px-4 py-2 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded-md transition-colors"
            >
              {submitting ? tr('Signing In...', 'A entrar...') : tr('Sign In', 'Entrar')}
            </button>

            <div className="pt-2 border-t border-slate-100 text-center">
              <button
                type="button"
                onClick={() => switchMode('setup')}
                className="text-xs font-medium text-slate-600 hover:text-blue-700 transition-colors"
              >
                {tr(
                  'First-time setup? Initialize Lead Admin',
                  'Primeira configuração? Inicializar Administrador Principal'
                )}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
