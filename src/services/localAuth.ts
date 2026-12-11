/**
 * Autenticação local 100% offline (Web Crypto PBKDF2-HMAC-SHA256) persistida no SQLite WASM.
 *
 * Decisões de segurança e conformidade LGPD:
 * - Senhas nunca são armazenadas em texto claro; apenas salt aleatório (16 bytes) e hash
 *   PBKDF2-HMAC-SHA256 (310.000 iterações) com comparação em tempo constante.
 * - Nenhuma credencial trafega pela rede; o desbloqueio da estação ocorre localmente.
 * - O perfil é salvo em `app_settings` (`local_auth_profile`), sendo incluído
 *   automaticamente no backup ZIP criptografado do prontuário.
 */

import { getAppSettings, setAppSetting } from './dbClient';

const AUTH_SETTING_KEY = 'local_auth_profile';
const SESSION_STORAGE_KEY = 'trichoclin_active_session_v1';
const PBKDF2_ITERATIONS = 310_000;

export interface LocalClinicianProfile {
  username: string;
  displayName: string;
  registry: string;
  clinicName: string;
  saltB64: string;
  hashB64: string;
  iterations: number;
  createdAt: string;
}

export interface ActiveSession {
  username: string;
  displayName: string;
  registry: string;
  clinicName: string;
  unlockedAt: string;
}

const encoder = new TextEncoder();

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

async function derivePasswordHash(
  password: string,
  salt: Uint8Array,
  iterations: number
): Promise<Uint8Array> {
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    encoder.encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );

  const saltCopy = new Uint8Array(salt.byteLength);
  saltCopy.set(salt);

  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: saltCopy.buffer,
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );

  return new Uint8Array(bits);
}

export async function getLocalClinicianProfile(): Promise<LocalClinicianProfile | null> {
  const settings = await getAppSettings();
  const raw = settings[AUTH_SETTING_KEY];
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as LocalClinicianProfile;
    if (parsed && parsed.username && parsed.saltB64 && parsed.hashB64) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

export async function registerLocalClinician(params: {
  username: string;
  displayName: string;
  registry: string;
  clinicName: string;
  password: string;
}): Promise<ActiveSession> {
  const username = params.username.trim().toLowerCase();
  const displayName = params.displayName.trim();
  const registry = params.registry.trim() || 'Registro Profissional';
  const clinicName = params.clinicName.trim() || 'Clínica de Tricologia';

  if (!username || username.length < 3) {
    throw new Error('Informe um usuário ou e-mail com pelo menos 3 caracteres.');
  }
  if (!displayName) {
    throw new Error('Informe o nome completo do profissional responsável.');
  }
  if (params.password.length < 6) {
    throw new Error('Defina uma senha com no mínimo 6 caracteres.');
  }

  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await derivePasswordHash(params.password, salt, PBKDF2_ITERATIONS);

  const profile: LocalClinicianProfile = {
    username,
    displayName,
    registry,
    clinicName,
    saltB64: bytesToBase64(salt),
    hashB64: bytesToBase64(hash),
    iterations: PBKDF2_ITERATIONS,
    createdAt: new Date().toISOString(),
  };

  await Promise.all([
    setAppSetting(AUTH_SETTING_KEY, JSON.stringify(profile)),
    setAppSetting('clinic_name', clinicName),
    setAppSetting('prescriber_name', displayName),
    setAppSetting('prescriber_registry', registry),
  ]);

  const session: ActiveSession = {
    username: profile.username,
    displayName: profile.displayName,
    registry: profile.registry,
    clinicName: profile.clinicName,
    unlockedAt: new Date().toISOString(),
  };
  persistSession(session);
  return session;
}

export async function authenticateLocalClinician(
  usernameInput: string,
  password: string
): Promise<ActiveSession> {
  const profile = await getLocalClinicianProfile();
  if (!profile) {
    throw new Error('Nenhum acesso clínico configurado neste dispositivo.');
  }

  const normalizedUser = usernameInput.trim().toLowerCase();
  const salt = base64ToBytes(profile.saltB64);
  const expectedHash = base64ToBytes(profile.hashB64);
  const candidateHash = await derivePasswordHash(password, salt, profile.iterations);

  const userMatches = normalizedUser === profile.username;
  const hashMatches = timingSafeEqual(candidateHash, expectedHash);

  if (!userMatches || !hashMatches) {
    throw new Error('Usuário ou senha inválidos.');
  }

  const session: ActiveSession = {
    username: profile.username,
    displayName: profile.displayName,
    registry: profile.registry,
    clinicName: profile.clinicName,
    unlockedAt: new Date().toISOString(),
  };
  persistSession(session);
  return session;
}

function persistSession(session: ActiveSession): void {
  try {
    sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
  } catch {
    // sessionStorage indisponível — sessão mantida apenas em memória React
  }
}

export function getSavedSession(): ActiveSession | null {
  try {
    const raw = sessionStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as ActiveSession;
  } catch {
    return null;
  }
}

export function clearSavedSession(): void {
  try {
    sessionStorage.removeItem(SESSION_STORAGE_KEY);
  } catch {
    // ignora
  }
}
