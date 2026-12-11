import React, { useState } from 'react';
import { Eye, EyeOff, Lock, ShieldCheck, Stethoscope } from 'lucide-react';
import {
  authenticateLocalClinician,
  registerLocalClinician,
  type ActiveSession,
  type LocalClinicianProfile,
} from '../services/localAuth';
import type { StorageDiagnostics } from '../types/clinical';
import { OfflineBanner, PWAInstallButton } from './PWAControls';

interface ClinicalPhotoSlide {
  id: string;
  src: string;
  title: string;
  subtitle: string;
  alt: string;
}

const CLINICAL_PHOTOS: ClinicalPhotoSlide[] = [
  {
    id: 'consultation',
    src: '/src/assets/images/trichology_clinic_hero_1797028901638.jpg',
    title: 'Videodermatoscopia e Avaliação Clínica',
    subtitle: 'Documentação tricoscópica estruturada por região anatômica e linha do tempo evolutiva.',
    alt: 'Especialista em tricologia clínica realizando exame de videodermatoscopia no couro cabeludo',
  },
  {
    id: 'macro',
    src: '/src/assets/images/trichoscopy_macro_follicles_1797028902140.jpg',
    title: 'Análise Folicular de Alta Fidelidade',
    subtitle: 'Imagens diagnósticas gravadas diretamente no OPFS com integridade verificada por SHA-256.',
    alt: 'Fotografia tricoscópica macro em 50x destacando unidades foliculares e hastes capilares saudáveis',
  },
  {
    id: 'therapy',
    src: '/src/assets/images/trichology_led_therapy_1797028902824.jpg',
    title: 'Protocolos e Terapias Combinadas',
    subtitle: 'Gestão de fotobiomodulação, sessões em consultório, prescrições em PDF e retornos.',
    alt: 'Sala clínica de tricologia equipada com fotobiomodulação LED e frascos terapêuticos',
  },
];

interface LoginViewProps {
  existingProfile: LocalClinicianProfile | null;
  diagnostics: StorageDiagnostics | null;
  onAuthenticated: (session: ActiveSession) => void;
}

export const LoginView: React.FC<LoginViewProps> = ({
  existingProfile,
  diagnostics,
  onAuthenticated,
}) => {
  const [selectedSlideIdx, setSelectedSlideIdx] = useState(0);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});

  // Se já existe conta local no SQLite, exige login; caso contrário, configura o primeiro acesso
  const mode: 'login' | 'setup' = existingProfile ? 'login' : 'setup';

  // Campos de login / cadastro inicial
  const [username, setUsername] = useState(existingProfile?.username || '');
  const [password, setPassword] = useState('');
  const [passwordConfirm, setPasswordConfirm] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [registry, setRegistry] = useState('');
  const [clinicName, setClinicName] = useState('Clínica de Tricologia');
  const [showPassword, setShowPassword] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const activeSlide = CLINICAL_PHOTOS[selectedSlideIdx] || CLINICAL_PHOTOS[0];

  const handleImageError = (id: string) => {
    setFailedImages((prev) => ({ ...prev, [id]: true }));
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const session = await authenticateLocalClinician(username, password);
      onAuthenticated(session);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível validar suas credenciais.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSetupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (password !== passwordConfirm) {
      setError('A confirmação de senha não confere.');
      return;
    }
    setSubmitting(true);
    try {
      const session = await registerLocalClinician({
        username,
        displayName,
        registry,
        clinicName,
        password,
      });
      onAuthenticated(session);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível configurar o acesso local.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      <OfflineBanner />

      <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 items-stretch">
        {/* Coluna Esquerda: Galeria Editorial de Tricologia Clínica */}
        <section
          aria-label="Galeria clínica de tricologia"
          className="lg:col-span-7 bg-slate-950 text-white flex flex-col justify-between p-6 sm:p-8 lg:p-10 gap-6"
        >
          {/* Cabeçalho discreto da galeria */}
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-2.5">
              <img src="/icon.svg" alt="" className="h-8 w-8 rounded-lg shrink-0" />
              <span className="font-display text-lg font-semibold tracking-tight text-white whitespace-nowrap">
                TrichoClin
              </span>
            </div>
            <p className="text-xs text-slate-300 tracking-wide">
              Prontuário de Tricologia Clínica · Offline-First
            </p>
          </div>

          {/* Foto Principal de Destaque com Scrim de Contraste */}
          <div className="relative flex-1 min-h-[300px] sm:min-h-[380px] lg:min-h-[440px] overflow-hidden rounded-xl border border-white/10 bg-slate-900">
            {failedImages[activeSlide.id] ? (
              <div className="flex h-full w-full flex-col items-center justify-center bg-gradient-to-br from-teal-950 via-slate-900 to-slate-950 p-8 text-center">
                <Stethoscope className="h-10 w-10 text-teal-400 mb-3" />
                <p className="text-base font-medium text-white">{activeSlide.title}</p>
              </div>
            ) : (
              <img
                key={activeSlide.id}
                src={activeSlide.src}
                alt={activeSlide.alt}
                referrerPolicy="no-referrer"
                onError={() => handleImageError(activeSlide.id)}
                className="h-full w-full object-cover transition-opacity duration-300"
              />
            )}

            <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/35 to-transparent" />

            <div className="absolute inset-x-0 bottom-0 p-6 sm:p-8">
              <p className="text-xs font-medium text-teal-300 tracking-wide">
                0{selectedSlideIdx + 1}. Tricologia Clínica
              </p>
              <h1 className="mt-1.5 text-2xl sm:text-3xl font-semibold tracking-tight text-white max-w-xl">
                {activeSlide.title}
              </h1>
              <p className="mt-2 text-sm text-slate-200 max-w-xl leading-relaxed">
                {activeSlide.subtitle}
              </p>
            </div>
          </div>

          {/* Miniaturas das 3 fotografias de tricologia clínica */}
          <div className="grid grid-cols-3 gap-3 sm:gap-4">
            {CLINICAL_PHOTOS.map((photo, idx) => {
              const isSelected = idx === selectedSlideIdx;
              return (
                <button
                  key={photo.id}
                  type="button"
                  onClick={() => setSelectedSlideIdx(idx)}
                  className={`group relative overflow-hidden rounded-lg border text-left transition-all cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-400 ${
                    isSelected
                      ? 'border-teal-400 ring-1 ring-teal-400/60'
                      : 'border-white/15 opacity-75 hover:opacity-100 hover:border-white/35'
                  }`}
                >
                  <div className="aspect-[4/3] w-full bg-slate-900 overflow-hidden">
                    {failedImages[photo.id] ? (
                      <div className="flex h-full w-full items-center justify-center bg-slate-800 text-xs text-slate-400">
                        {photo.title}
                      </div>
                    ) : (
                      <img
                        src={photo.src}
                        alt={photo.alt}
                        referrerPolicy="no-referrer"
                        onError={() => handleImageError(photo.id)}
                        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                      />
                    )}
                  </div>
                  <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-950/90 via-slate-950/50 to-transparent px-2.5 py-2">
                    <p className="truncate text-[11px] font-medium text-white">
                      {photo.title}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Coluna Direita: Painel de Autenticação Local */}
        <section className="lg:col-span-5 bg-white flex flex-col justify-between p-6 sm:p-10 lg:p-12 border-t lg:border-t-0 lg:border-l border-slate-200">
          {/* Topo do painel de acesso */}
          <div className="flex items-center justify-between gap-4">
            <span className="text-xs text-slate-500">
              {diagnostics?.persistent
                ? 'Cofre local OPFS pronto'
                : 'Sessão local em memória'}
            </span>
            <PWAInstallButton />
          </div>

          {/* Formulário central */}
          <div className="mx-auto w-full max-w-sm py-8 space-y-6">
            <div>
              <h2 className="text-2xl font-semibold tracking-tight text-slate-900">
                {mode === 'login' ? 'Acesso do Profissional' : 'Configurar Acesso Clínico'}
              </h2>
              <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">
                {mode === 'login'
                  ? `Entre com suas credenciais locais para desbloquear os prontuários de ${existingProfile?.clinicName || 'sua clínica'}.`
                  : 'Crie o acesso local do responsável técnico. As credenciais são protegidas por PBKDF2-SHA256 e nunca saem deste dispositivo.'}
              </p>
            </div>

            {error && (
              <div
                role="alert"
                className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-900"
              >
                {error}
              </div>
            )}

            {mode === 'login' ? (
              <form onSubmit={handleLoginSubmit} className="space-y-4">
                <div>
                  <label
                    htmlFor="login-username"
                    className="block text-xs font-medium text-slate-700 mb-1"
                  >
                    Usuário ou e-mail profissional
                  </label>
                  <input
                    id="login-username"
                    type="text"
                    required
                    autoComplete="username"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="dra.helena@clinica.com.br"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-teal-800 focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="login-password"
                    className="block text-xs font-medium text-slate-700 mb-1"
                  >
                    Senha
                  </label>
                  <div className="relative">
                    <input
                      id="login-password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Digite sua senha"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 pr-10 text-sm text-slate-900 focus:border-teal-800 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-teal-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-50 transition-colors cursor-pointer"
                >
                  <Lock className="h-4 w-4" />
                  {submitting ? 'Verificando credenciais…' : 'Entrar no prontuário'}
                </button>
              </form>
            ) : (
              <form onSubmit={handleSetupSubmit} className="space-y-3.5">
                <div>
                  <label
                    htmlFor="setup-display-name"
                    className="block text-xs font-medium text-slate-700 mb-1"
                  >
                    Nome do profissional *
                  </label>
                  <input
                    id="setup-display-name"
                    type="text"
                    required
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Ex.: Dra. Helena Nogueira"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-teal-800 focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="setup-registry"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Registro (CRM / CRBM / CRF)
                    </label>
                    <input
                      id="setup-registry"
                      type="text"
                      value={registry}
                      onChange={(e) => setRegistry(e.target.value)}
                      placeholder="CRM-SP 142890"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-800 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="setup-clinic"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Nome da clínica
                    </label>
                    <input
                      id="setup-clinic"
                      type="text"
                      value={clinicName}
                      onChange={(e) => setClinicName(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-800 focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="setup-username"
                    className="block text-xs font-medium text-slate-700 mb-1"
                  >
                    Usuário ou e-mail de acesso *
                  </label>
                  <input
                    id="setup-username"
                    type="text"
                    required
                    autoComplete="username"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="dra.helena@clinica.com.br"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-teal-800 focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="setup-password"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Senha (mín. 6 caracteres) *
                    </label>
                    <input
                      id="setup-password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      autoComplete="new-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-800 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="setup-password-confirm"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Confirmar senha *
                    </label>
                    <input
                      id="setup-password-confirm"
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      autoComplete="new-password"
                      value={passwordConfirm}
                      onChange={(e) => setPasswordConfirm(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-800 focus:outline-none"
                    />
                  </div>
                </div>

                <label className="inline-flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showPassword}
                    onChange={(e) => setShowPassword(e.target.checked)}
                    className="h-3.5 w-3.5 accent-teal-900"
                  />
                  Mostrar senha
                </label>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-teal-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-50 transition-colors cursor-pointer"
                >
                  <ShieldCheck className="h-4 w-4" />
                  {submitting ? 'Salvando no SQLite local…' : 'Criar acesso e entrar'}
                </button>
              </form>
            )}
          </div>

          {/* Rodapé discreto de conformidade LGPD */}
          <div className="border-t border-slate-100 pt-4 text-xs text-slate-500 flex items-center justify-between gap-3">
            <span>Armazenamento 100% local (SQLite WASM + OPFS)</span>
            <span className="shrink-0">LGPD</span>
          </div>
        </section>
      </div>
    </div>
  );
};
