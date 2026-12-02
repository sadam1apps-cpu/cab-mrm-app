import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import dotenv from 'dotenv';
import express, { type NextFunction, type Request, type Response } from 'express';
import { createServer as createViteServer } from 'vite';
import type {
  AccessPrivilegeRole,
  AuthenticatedUser,
  CompanyProfile,
  CustomBasicPrivileges,
  DailyTask,
  IncidentRecord,
  MonthlyTask,
  NocEvent,
  StaffAvailability,
  StaffMember,
  StaffShift,
} from './src/types/operations.ts';
import {
  getRolePermissions,
  resolveUserPermissions,
  sanitizeCustomPrivileges,
  type RolePermissions,
} from './src/utils/permissions.ts';

dotenv.config();

const PORT = Number(process.env.PORT) || 3000;
const SESSION_SECRET =
  (process.env.SESSION_SECRET || '').trim() || crypto.randomBytes(32).toString('hex');

const STORE_DIR = path.resolve(process.cwd(), '.cab-store');
const STORE_FILE = path.resolve(STORE_DIR, 'workspace.json');

const SESSION_TTL_MS = 8 * 60 * 60 * 1000; // 8-hour shift session
const RESET_TOKEN_TTL_MS = 10 * 60 * 1000; // 10-minute verified reset window
const DUMMY_SALT = '00112233445566778899aabbccddeeff';
const DUMMY_HASH = crypto.scryptSync('constant-time-dummy-password', DUMMY_SALT, 64).toString('hex');

const VALID_ACCESS_ROLES: AccessPrivilegeRole[] = ['Admin', 'Supervisor', 'Operator', 'Viewer'];

interface CredentialRecord {
  passwordHash: string;
  updatedAt: string;
  resetPending?: boolean;
  resetNonce?: string;
}

interface ServerStore {
  adminStaffId: string | null;
  adminPasswordHash: string | null;
  staffCredentials: Record<string, CredentialRecord>;
  companyProfile: CompanyProfile;
  dailyTasks: DailyTask[];
  monthlyTasks: MonthlyTask[];
  nocEvents: NocEvent[];
  incidents: IncidentRecord[];
  staff: StaffMember[];
}

interface TokenClaims {
  jti: string;
  staffId: string;
  name: string;
  role: string;
  shift: StaffMember['shift'];
  radioId: string;
  email?: string;
  accessRole: AccessPrivilegeRole;
  isAdmin: boolean;
  exp: number;
}

interface ResetTokenClaims {
  purpose: 'pwd-reset';
  staffId: string;
  email: string;
  nonce: string;
  exp: number;
}

interface AuthedRequest extends Request {
  user?: AuthenticatedUser;
  tokenJti?: string;
}

const revokedTokens = new Map<string, number>();
const loginAttempts = new Map<string, { count: number; resetAt: number }>();

function getEnvAdminPasscode(): string {
  return (process.env.CAB_ADMIN_PASSCODE || '').trim();
}

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPasswordHash(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(expectedHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

function verifyConstantString(input: string, secret: string): boolean {
  const a = crypto.createHash('sha256').update(input).digest();
  const b = crypto.createHash('sha256').update(secret).digest();
  return crypto.timingSafeEqual(a, b);
}

const DEFAULT_COMPANY_PROFILE: CompanyProfile = {
  companyName: 'CAB Operations',
  departmentName: 'Technical Department',
  contactInfo: 'Network Operations & Field Engineering',
  logoDataUrl: null,
};

function sanitizeCompanyProfile(raw: unknown): CompanyProfile {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_COMPANY_PROFILE };
  const obj = raw as Record<string, unknown>;
  const companyName =
    typeof obj.companyName === 'string' && obj.companyName.trim()
      ? obj.companyName.trim().slice(0, 120)
      : DEFAULT_COMPANY_PROFILE.companyName;
  const departmentName =
    typeof obj.departmentName === 'string' && obj.departmentName.trim()
      ? obj.departmentName.trim().slice(0, 120)
      : DEFAULT_COMPANY_PROFILE.departmentName;
  const contactInfo =
    typeof obj.contactInfo === 'string'
      ? obj.contactInfo.trim().slice(0, 200)
      : DEFAULT_COMPANY_PROFILE.contactInfo;
  const logoDataUrl =
    typeof obj.logoDataUrl === 'string' &&
    obj.logoDataUrl.startsWith('data:image/png;base64,') &&
    obj.logoDataUrl.length <= 250_000
      ? obj.logoDataUrl
      : null;
  return { companyName, departmentName, contactInfo, logoDataUrl };
}

function sanitizeAccessRole(raw: unknown, fallback: AccessPrivilegeRole = 'Operator'): AccessPrivilegeRole {
  return typeof raw === 'string' && VALID_ACCESS_ROLES.includes(raw as AccessPrivilegeRole)
    ? (raw as AccessPrivilegeRole)
    : fallback;
}

function resolveAccessRole(member: StaffMember, currentStore: ServerStore): AccessPrivilegeRole {
  if (currentStore.adminStaffId === member.id) return 'Admin';
  return sanitizeAccessRole(member.accessRole, 'Operator');
}

function resolveMemberCustomPrivileges(
  member: StaffMember,
  accessRole: AccessPrivilegeRole,
  adminStaffId: string | null
): CustomBasicPrivileges | undefined {
  if (adminStaffId === member.id) return undefined;
  return sanitizeCustomPrivileges(member.customPrivileges, accessRole, true);
}

function getLiveAuthenticatedUser(baseUser: AuthenticatedUser, currentStore: ServerStore): AuthenticatedUser {
  const liveMember = currentStore.staff.find((s) => s.id === baseUser.staffId);
  if (!liveMember) return baseUser;
  const isLeadAdmin = currentStore.adminStaffId === liveMember.id;
  const accessRole = isLeadAdmin ? 'Admin' : resolveAccessRole(liveMember, currentStore);
  const customPrivileges = resolveMemberCustomPrivileges(
    liveMember,
    accessRole,
    currentStore.adminStaffId
  );
  return {
    staffId: liveMember.id,
    name: liveMember.name,
    role: liveMember.role,
    shift: liveMember.shift,
    radioId: liveMember.radioId,
    email: liveMember.email,
    accessRole,
    isAdmin: isLeadAdmin || accessRole === 'Admin',
    ...(customPrivileges ? { customPrivileges } : {}),
  };
}

function getEffectiveUserPermissions(user: AuthenticatedUser, currentStore: ServerStore): RolePermissions {
  const live = getLiveAuthenticatedUser(user, currentStore);
  const isProtectedLeadAdmin = currentStore.adminStaffId === live.staffId && live.isAdmin;
  return resolveUserPermissions(live.accessRole, live.customPrivileges, isProtectedLeadAdmin);
}

function getPendingResetIds(currentStore: ServerStore): string[] {
  return Object.entries(currentStore.staffCredentials)
    .filter(([, rec]) => Boolean(rec?.resetPending))
    .map(([id]) => id);
}

function normalizeStaffList(rawStaff: StaffMember[], adminStaffId: string | null): StaffMember[] {
  return rawStaff.map((member) => {
    const cleanEmail =
      typeof member.email === 'string' && member.email.trim()
        ? member.email.trim().toLowerCase()
        : undefined;
    const accessRole =
      adminStaffId === member.id
        ? 'Admin'
        : sanitizeAccessRole(member.accessRole, 'Operator');
    const customPrivileges = resolveMemberCustomPrivileges(member, accessRole, adminStaffId);
    const { customPrivileges: _ignoredCustom, ...rest } = member;
    return {
      ...rest,
      ...(cleanEmail ? { email: cleanEmail } : {}),
      accessRole,
      ...(customPrivileges ? { customPrivileges } : {}),
    };
  });
}

function createInitialStore(): ServerStore {
  return {
    adminStaffId: null,
    adminPasswordHash: null,
    staffCredentials: {},
    companyProfile: { ...DEFAULT_COMPANY_PROFILE },
    dailyTasks: [],
    monthlyTasks: [],
    nocEvents: [],
    incidents: [],
    staff: [],
  };
}

function loadStore(): ServerStore {
  try {
    if (!STORE_FILE.startsWith(STORE_DIR + path.sep)) {
      return createInitialStore();
    }
    if (fs.existsSync(STORE_FILE)) {
      const raw = fs.readFileSync(STORE_FILE, 'utf8');
      const parsed = JSON.parse(raw) as Partial<ServerStore>;
      if (
        Array.isArray(parsed.dailyTasks) &&
        Array.isArray(parsed.monthlyTasks) &&
        Array.isArray(parsed.nocEvents) &&
        Array.isArray(parsed.incidents) &&
        Array.isArray(parsed.staff)
      ) {
        const adminStaffId = typeof parsed.adminStaffId === 'string' ? parsed.adminStaffId : null;
        return {
          adminStaffId,
          adminPasswordHash:
            typeof parsed.adminPasswordHash === 'string' ? parsed.adminPasswordHash : null,
          staffCredentials:
            parsed.staffCredentials && typeof parsed.staffCredentials === 'object'
              ? parsed.staffCredentials
              : {},
          companyProfile: sanitizeCompanyProfile(parsed.companyProfile),
          dailyTasks: parsed.dailyTasks,
          monthlyTasks: parsed.monthlyTasks,
          nocEvents: parsed.nocEvents,
          incidents: parsed.incidents,
          staff: normalizeStaffList(parsed.staff, adminStaffId),
        };
      }
    }
  } catch {
    // Fall back to defaults
  }
  return createInitialStore();
}

function persistStore(store: ServerStore): void {
  if (!STORE_FILE.startsWith(STORE_DIR + path.sep)) {
    throw new Error('Invalid store path');
  }
  if (!fs.existsSync(STORE_DIR)) {
    fs.mkdirSync(STORE_DIR, { recursive: true, mode: 0o700 });
  }
  fs.writeFileSync(STORE_FILE, JSON.stringify(store, null, 2), { mode: 0o600 });
}

let store: ServerStore = loadStore();

function pruneExpiredTokensAndLimits(): void {
  const now = Date.now();
  for (const [jti, exp] of revokedTokens.entries()) {
    if (exp < now) revokedTokens.delete(jti);
  }
  for (const [key, entry] of loginAttempts.entries()) {
    if (entry.resetAt < now) loginAttempts.delete(key);
  }
}

setInterval(pruneExpiredTokensAndLimits, 15 * 60 * 1000).unref();

function signToken(user: AuthenticatedUser): string {
  const claims: TokenClaims = {
    jti: crypto.randomUUID(),
    staffId: user.staffId,
    name: user.name,
    role: user.role,
    shift: user.shift,
    radioId: user.radioId,
    email: user.email,
    accessRole: user.accessRole,
    isAdmin: user.isAdmin,
    exp: Date.now() + SESSION_TTL_MS,
  };
  const encoded = Buffer.from(JSON.stringify(claims), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

function verifyToken(token: string): TokenClaims | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(encoded)
    .digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const claims = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as TokenClaims;
    if (!claims.jti || !claims.staffId || claims.exp < Date.now()) {
      return null;
    }
    if (revokedTokens.has(claims.jti)) {
      return null;
    }
    return claims;
  } catch {
    return null;
  }
}

function signResetToken(staffId: string, email: string, nonce: string): string {
  const claims: ResetTokenClaims = {
    purpose: 'pwd-reset',
    staffId,
    email,
    nonce,
    exp: Date.now() + RESET_TOKEN_TTL_MS,
  };
  const encoded = Buffer.from(JSON.stringify(claims), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

function verifyResetToken(token: string): ResetTokenClaims | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(encoded)
    .digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const claims = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as ResetTokenClaims;
    if (
      claims.purpose !== 'pwd-reset' ||
      !claims.staffId ||
      !claims.email ||
      !claims.nonce ||
      claims.exp < Date.now()
    ) {
      return null;
    }
    return claims;
  } catch {
    return null;
  }
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const token = authHeader.slice(7).trim();
  const claims = verifyToken(token);
  if (!claims) {
    res.status(401).json({ error: 'Session expired. Please sign in again.' });
    return;
  }
  const accessRole = sanitizeAccessRole(claims.accessRole, claims.isAdmin ? 'Admin' : 'Operator');
  req.user = {
    staffId: claims.staffId,
    name: claims.name,
    role: claims.role,
    shift: claims.shift,
    radioId: claims.radioId,
    email: claims.email,
    accessRole,
    isAdmin: Boolean(claims.isAdmin) || accessRole === 'Admin',
  };
  req.tokenJti = claims.jti;
  next();
}

function requireStaffManager(req: AuthedRequest, res: Response, next: NextFunction): void {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const perms = getEffectiveUserPermissions(req.user, store);
  if (!perms.canManageStaffProfiles) {
    res.status(403).json({ error: 'Staff management privileges required.' });
    return;
  }
  next();
}

function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction): void {
  if (!req.user?.isAdmin) {
    res.status(403).json({ error: 'Department administrator privileges required.' });
    return;
  }
  next();
}

function checkRateLimit(key: string): boolean {
  const now = Date.now();
  const current = loginAttempts.get(key);
  if (!current || current.resetAt < now) {
    loginAttempts.set(key, { count: 1, resetAt: now + 5 * 60 * 1000 });
    return true;
  }
  if (current.count >= 10) {
    return false;
  }
  current.count += 1;
  return true;
}

function isObjectArray(val: unknown): val is Record<string, unknown>[] {
  return (
    Array.isArray(val) &&
    val.every((item) => item !== null && typeof item === 'object' && typeof (item as { id?: unknown }).id === 'string')
  );
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));

  app.use('/api', (_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  // Unauthenticated status check — never enumerates staff roster once workspace is claimed
  app.get('/api/auth/status', (_req: Request, res: Response) => {
    const envPasscodeActive = getEnvAdminPasscode().length > 0;
    const needsInitialSetup = !envPasscodeActive && !store.adminPasswordHash;
    res.json({
      needsInitialSetup,
      envPasscodeActive,
      companyLogoDataUrl: store.companyProfile.logoDataUrl,
      companyName: store.companyProfile.companyName,
      ...(needsInitialSetup
        ? {
            setupStaffOptions: store.staff.map((m) => ({
              id: m.id,
              name: m.name,
              radioId: m.radioId,
            })),
          }
        : {}),
    });
  });

  // One-time bootstrap route to claim or create the initial Lead Administrator credentials
  app.post('/api/auth/setup', (req: Request, res: Response) => {
    if (getEnvAdminPasscode().length > 0 || store.adminPasswordHash) {
      res.status(409).json({ error: 'Department access is already configured.' });
      return;
    }

    const { staffId, name, email, role, radioId, password } = req.body ?? {};
    if (typeof password !== 'string' || password.length < 8 || password.length > 128) {
      res.status(400).json({ error: 'Password must be between 8 and 128 characters.' });
      return;
    }

    let member: StaffMember | undefined;
    if (store.staff.length > 0 && typeof staffId === 'string' && staffId.trim()) {
      member = store.staff.find((s) => s.id === staffId);
      if (!member) {
        res.status(404).json({ error: 'Selected staff member was not found.' });
        return;
      }
    } else {
      const cleanName = typeof name === 'string' ? name.trim().slice(0, 120) : '';
      const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase().slice(0, 120) : '';
      const cleanRole =
        typeof role === 'string' && role.trim()
          ? role.trim().slice(0, 120)
          : 'Lead Administrator';
      const cleanRadio =
        typeof radioId === 'string' && radioId.trim()
          ? radioId.trim().toUpperCase().slice(0, 40)
          : 'CAB-ADM-01';

      if (!cleanName) {
        res.status(400).json({ error: 'Administrator full name is required.' });
        return;
      }
      if (!cleanEmail || !cleanEmail.includes('@')) {
        res.status(400).json({ error: 'A valid work email address is required.' });
        return;
      }

      member = {
        id: 'st-1',
        name: cleanName,
        role: cleanRole,
        specialty: 'Department Administration',
        shift: 'Day',
        phoneExt: '—',
        radioId: cleanRadio,
        availability: 'On Shift',
        email: cleanEmail,
        accessRole: 'Admin',
      };
      store.staff = [member];
    }

    const hashed = hashPassword(password);
    store.adminStaffId = member.id;
    member.accessRole = 'Admin';
    store.adminPasswordHash = hashed;
    store.staffCredentials[member.id] = {
      passwordHash: hashed,
      updatedAt: new Date().toISOString(),
      resetPending: false,
    };
    persistStore(store);

    const user: AuthenticatedUser = {
      staffId: member.id,
      name: member.name,
      role: member.role,
      shift: member.shift,
      radioId: member.radioId,
      email: member.email,
      accessRole: 'Admin',
      isAdmin: true,
    };
    const token = signToken(user);
    res.status(201).json({ token, user });
  });

  // Constant-time Staff login endpoint with per-IP & per-identifier rate limiting
  app.post('/api/auth/login', (req: Request, res: Response) => {
    const clientIp = req.ip || 'unknown';
    const { identifier, password } = req.body ?? {};
    if (typeof identifier !== 'string' || typeof password !== 'string') {
      res.status(400).json({ error: 'Staff identifier and password are required.' });
      return;
    }

    const cleanId = identifier.trim();
    if (!cleanId || !password || cleanId.length > 100 || password.length > 128) {
      res.status(400).json({ error: 'Please enter valid credentials.' });
      return;
    }

    if (!checkRateLimit(`ip:${clientIp}`) || !checkRateLimit(`id:${cleanId.toLowerCase()}`)) {
      res.status(429).json({ error: 'Too many sign-in attempts. Please wait 5 minutes.' });
      return;
    }

    const adminLoginId = (process.env.CAB_ADMIN_LOGIN_ID || 'admin').trim().toLowerCase();
    const isAdminAlias = cleanId.toLowerCase() === adminLoginId;

    const matchedMember = store.staff.find(
      (s) =>
        s.id === cleanId ||
        s.radioId.toLowerCase() === cleanId.toLowerCase() ||
        s.name.toLowerCase() === cleanId.toLowerCase() ||
        (s.email && s.email.toLowerCase() === cleanId.toLowerCase())
    );
    const adminProfile =
      (store.adminStaffId
        ? store.staff.find((s) => s.id === store.adminStaffId)
        : undefined) ?? store.staff[0];

    const envPasscode = getEnvAdminPasscode();

    if (
      envPasscode.length > 0 &&
      (isAdminAlias || Boolean(matchedMember)) &&
      verifyConstantString(password, envPasscode)
    ) {
      const target = isAdminAlias ? adminProfile : matchedMember;
      if (!target) {
        res.status(404).json({ error: 'No staff profile available.' });
        return;
      }
      loginAttempts.delete(`ip:${clientIp}`);
      loginAttempts.delete(`id:${cleanId.toLowerCase()}`);

      const accessRole: AccessPrivilegeRole = isAdminAlias
        ? 'Admin'
        : resolveAccessRole(target, store);
      const customPrivileges = resolveMemberCustomPrivileges(
        target,
        accessRole,
        store.adminStaffId
      );
      const user: AuthenticatedUser = {
        staffId: target.id,
        name: target.name,
        role: target.role,
        shift: target.shift,
        radioId: target.radioId,
        email: target.email,
        accessRole,
        isAdmin: isAdminAlias || accessRole === 'Admin',
        ...(customPrivileges ? { customPrivileges } : {}),
      };
      const token = signToken(user);
      res.json({ token, user });
      return;
    }

    const member = isAdminAlias ? adminProfile : matchedMember;
    const accessRole: AccessPrivilegeRole = member
      ? isAdminAlias
        ? 'Admin'
        : resolveAccessRole(member, store)
      : 'Operator';
    const isClaimedAdmin = isAdminAlias || accessRole === 'Admin';
    const credential = member ? store.staffCredentials[member.id] : undefined;
    const hashToVerify = isAdminAlias
      ? store.adminPasswordHash
      : (credential?.passwordHash ?? (isClaimedAdmin ? store.adminPasswordHash : null));

    // Run scrypt verification against dummy hash when user is missing to prevent timing enumeration
    const verified = hashToVerify
      ? verifyPasswordHash(password, hashToVerify)
      : (verifyPasswordHash(password, `${DUMMY_SALT}:${DUMMY_HASH}`), false);

    if (!member || !verified) {
      res.status(401).json({ error: 'Invalid staff credentials.' });
      return;
    }

    loginAttempts.delete(`ip:${clientIp}`);
    loginAttempts.delete(`id:${cleanId.toLowerCase()}`);

    const customPrivileges = resolveMemberCustomPrivileges(
      member,
      accessRole,
      store.adminStaffId
    );
    const user: AuthenticatedUser = {
      staffId: member.id,
      name: member.name,
      role: member.role,
      shift: member.shift,
      radioId: member.radioId,
      email: member.email,
      accessRole,
      isAdmin: isClaimedAdmin,
      ...(customPrivileges ? { customPrivileges } : {}),
    };
    const token = signToken(user);
    res.json({ token, user });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res: Response) => {
    res.json({ user: getLiveAuthenticatedUser(req.user!, store) });
  });

  app.post('/api/auth/logout', requireAuth, (req: AuthedRequest, res: Response) => {
    if (req.tokenJti) {
      revokedTokens.set(req.tokenJti, Date.now() + SESSION_TTL_MS);
    }
    res.json({ ok: true });
  });

  // Forgot password Step 1: verify registered email AND that admin initiated reset
  app.post('/api/auth/forgot-password/check', (req: Request, res: Response) => {
    const clientIp = req.ip || 'unknown';
    const { email } = req.body ?? {};
    if (typeof email !== 'string') {
      res.status(400).json({ error: 'Work email is required.' });
      return;
    }
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || cleanEmail.length > 120 || !cleanEmail.includes('@')) {
      res.status(400).json({ error: 'Please enter a valid work email address.' });
      return;
    }

    if (!checkRateLimit(`fp-ip:${clientIp}`) || !checkRateLimit(`fp-em:${cleanEmail}`)) {
      res.status(429).json({ error: 'Too many verification attempts. Please wait 5 minutes.' });
      return;
    }

    const member = store.staff.find((s) => s.email?.trim().toLowerCase() === cleanEmail);
    const cred = member ? store.staffCredentials[member.id] : undefined;

    if (!member) {
      res.status(404).json({ error: 'No staff account found for that email address.' });
      return;
    }

    if (!cred?.resetPending || !cred.resetNonce) {
      res.status(403).json({
        error: 'Password reset has not been enabled by an administrator yet.',
      });
      return;
    }

    const resetToken = signResetToken(member.id, cleanEmail, cred.resetNonce);
    res.json({
      ok: true,
      resetToken,
      staffName: member.name,
      email: cleanEmail,
    });
  });

  // Forgot password Step 2: complete password creation using verified resetToken
  app.post('/api/auth/forgot-password/complete', (req: Request, res: Response) => {
    const clientIp = req.ip || 'unknown';
    if (!checkRateLimit(`fp-comp:${clientIp}`)) {
      res.status(429).json({ error: 'Too many attempts. Please wait 5 minutes.' });
      return;
    }

    const { resetToken, newPassword } = req.body ?? {};
    if (typeof resetToken !== 'string' || typeof newPassword !== 'string') {
      res.status(400).json({ error: 'Reset token and new password are required.' });
      return;
    }
    if (newPassword.length < 8 || newPassword.length > 128) {
      res.status(400).json({ error: 'New password must be between 8 and 128 characters.' });
      return;
    }

    const claims = verifyResetToken(resetToken);
    if (!claims) {
      res.status(401).json({ error: 'Reset session expired. Please verify your email again.' });
      return;
    }

    const member = store.staff.find((s) => s.id === claims.staffId);
    const cred = member ? store.staffCredentials[member.id] : undefined;
    if (
      !member ||
      member.email?.trim().toLowerCase() !== claims.email ||
      !cred?.resetPending ||
      cred.resetNonce !== claims.nonce
    ) {
      res.status(403).json({ error: 'Password reset authorization is no longer valid.' });
      return;
    }

    const newHash = hashPassword(newPassword);
    store.staffCredentials[member.id] = {
      passwordHash: newHash,
      updatedAt: new Date().toISOString(),
      resetPending: false,
    };
    if (store.adminStaffId === member.id) {
      store.adminPasswordHash = newHash;
    }
    persistStore(store);

    res.json({ ok: true, email: claims.email });
  });

  // Allow signed-in staff to update their own password
  app.post('/api/auth/change-password', requireAuth, (req: AuthedRequest, res: Response) => {
    const { currentPassword, newPassword } = req.body ?? {};
    if (typeof currentPassword !== 'string' || typeof newPassword !== 'string') {
      res.status(400).json({ error: 'Current and new passwords are required.' });
      return;
    }
    if (newPassword.length < 8 || newPassword.length > 128) {
      res.status(400).json({ error: 'New password must be between 8 and 128 characters.' });
      return;
    }

    const staffId = req.user!.staffId;
    const envPasscode = getEnvAdminPasscode();
    const existingHash =
      store.staffCredentials[staffId]?.passwordHash ??
      (store.adminStaffId === staffId ? store.adminPasswordHash : null);

    const verifiedExisting = existingHash
      ? verifyPasswordHash(currentPassword, existingHash)
      : false;
    const verifiedEnv =
      envPasscode.length > 0 && req.user!.isAdmin
        ? verifyConstantString(currentPassword, envPasscode)
        : false;

    if (!verifiedExisting && !verifiedEnv) {
      res.status(401).json({ error: 'Current password is incorrect.' });
      return;
    }

    const newHash = hashPassword(newPassword);
    store.staffCredentials[staffId] = {
      passwordHash: newHash,
      updatedAt: new Date().toISOString(),
      resetPending: false,
    };
    if (store.adminStaffId === staffId) {
      store.adminPasswordHash = newHash;
    }
    persistStore(store);
    res.json({ ok: true });
  });

  // Route to create a new staff member (putting login-enabled users into Reset Ready state)
  app.post(
    '/api/staff',
    requireAuth,
    requireStaffManager,
    (req: AuthedRequest, res: Response) => {
      const callerLive = getLiveAuthenticatedUser(req.user!, store);
      const callerIsAdmin = callerLive.isAdmin || callerLive.accessRole === 'Admin';
      const body = req.body ?? {};
      const name = typeof body.name === 'string' ? body.name.trim() : '';
      const role = typeof body.role === 'string' ? body.role.trim() : '';
      const specialty =
        typeof body.specialty === 'string' && body.specialty.trim()
          ? body.specialty.trim()
          : 'Technical Operations';
      const shift = (['Morning', 'Afternoon', 'Night', 'Day'].includes(body.shift)
        ? body.shift
        : 'Morning') as StaffMember['shift'];
      const availability = ([
        'On Shift',
        'Field Dispatched',
        'Off Duty',
        'On Leave',
      ].includes(body.availability)
        ? body.availability
        : 'On Shift') as StaffMember['availability'];
      const phoneExt =
        typeof body.phoneExt === 'string' && body.phoneExt.trim()
          ? body.phoneExt.trim()
          : '—';
      const radioId =
        typeof body.radioId === 'string' && body.radioId.trim()
          ? body.radioId.trim().toUpperCase()
          : '—';
      const cleanEmail =
        typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
      const enableLogin = Boolean(body.enableLogin);
      let accessRole = sanitizeAccessRole(body.accessRole, 'Operator');
      if (!callerIsAdmin && accessRole === 'Admin') {
        accessRole = 'Operator';
      }
      const customPrivileges = sanitizeCustomPrivileges(
        body.customPrivileges,
        accessRole,
        callerIsAdmin
      );

      if (!name || !role) {
        res.status(400).json({ error: 'Full name and job role are required.' });
        return;
      }

      if (cleanEmail && (!cleanEmail.includes('@') || cleanEmail.length > 120)) {
        res.status(400).json({ error: 'Please enter a valid work email address.' });
        return;
      }

      if (
        cleanEmail &&
        store.staff.some((s) => s.email?.trim().toLowerCase() === cleanEmail)
      ) {
        res.status(409).json({ error: 'A staff member with this email already exists.' });
        return;
      }

      if (enableLogin && !cleanEmail) {
        res.status(400).json({ error: 'Work email is required when login is enabled.' });
        return;
      }

      const newMember: StaffMember = {
        id: `st-${Date.now()}`,
        name,
        role,
        specialty,
        shift,
        phoneExt,
        radioId,
        availability,
        ...(cleanEmail ? { email: cleanEmail } : {}),
        accessRole,
        ...(customPrivileges ? { customPrivileges } : {}),
      };

      store.staff = [...store.staff, newMember];
      if (enableLogin) {
        store.staffCredentials[newMember.id] = {
          passwordHash: '',
          updatedAt: new Date().toISOString(),
          resetPending: true,
          resetNonce: crypto.randomBytes(16).toString('hex'),
        };
      }
      persistStore(store);

      res.status(201).json({
        member: newMember,
        staff: store.staff,
        staffCredentialIds: Object.keys(store.staffCredentials),
        staffPendingResetIds: getPendingResetIds(store),
      });
    }
  );

  // Route to enable login (puts user in Reset Ready state) or update email/access privilege
  app.post(
    '/api/staff/credentials',
    requireAuth,
    requireStaffManager,
    (req: AuthedRequest, res: Response) => {
      const callerLive = getLiveAuthenticatedUser(req.user!, store);
      const callerIsAdmin = callerLive.isAdmin || callerLive.accessRole === 'Admin';
      const { staffId, email, accessRole } = req.body ?? {};
      if (typeof staffId !== 'string') {
        res.status(400).json({ error: 'Staff ID is required.' });
        return;
      }
      const member = store.staff.find((s) => s.id === staffId);
      if (!member) {
        res.status(404).json({ error: 'Staff member not found.' });
        return;
      }
      if (!callerIsAdmin && resolveAccessRole(member, store) === 'Admin') {
        res.status(403).json({ error: 'Only an Administrator can modify an Admin account.' });
        return;
      }

      if (typeof email === 'string' && email.trim()) {
        const cleanEmail = email.trim().toLowerCase();
        if (!cleanEmail.includes('@') || cleanEmail.length > 120) {
          res.status(400).json({ error: 'Please enter a valid work email address.' });
          return;
        }
        if (
          store.staff.some(
            (s) => s.id !== staffId && s.email?.trim().toLowerCase() === cleanEmail
          )
        ) {
          res.status(409).json({ error: 'Another staff member already uses this email.' });
          return;
        }
        member.email = cleanEmail;
      }

      if (!member.email || !member.email.includes('@')) {
        res.status(400).json({ error: 'A valid work email is required to enable login.' });
        return;
      }

      if (accessRole !== undefined) {
        const nextRole =
          store.adminStaffId === staffId
            ? 'Admin'
            : sanitizeAccessRole(accessRole, member.accessRole ?? 'Operator');
        if (!callerIsAdmin && nextRole === 'Admin') {
          res.status(403).json({ error: 'Only an Administrator can assign Admin privilege.' });
          return;
        }
        member.accessRole = nextRole;
        const cleanedCustom = resolveMemberCustomPrivileges(
          member,
          nextRole,
          store.adminStaffId
        );
        if (cleanedCustom) member.customPrivileges = cleanedCustom;
        else delete member.customPrivileges;
      }

      const existing = store.staffCredentials[staffId];
      store.staffCredentials[staffId] = {
        passwordHash: existing?.passwordHash ?? '',
        updatedAt: new Date().toISOString(),
        resetPending: true,
        resetNonce: crypto.randomBytes(16).toString('hex'),
      };

      persistStore(store);
      res.json({
        ok: true,
        staff: store.staff,
        staffCredentialIds: Object.keys(store.staffCredentials),
        staffPendingResetIds: getPendingResetIds(store),
      });
    }
  );

  // One-click route to mark a user ready for self-service password reset
  app.post(
    '/api/staff/reset-password',
    requireAuth,
    requireStaffManager,
    (req: AuthedRequest, res: Response) => {
      const callerLive = getLiveAuthenticatedUser(req.user!, store);
      const callerIsAdmin = callerLive.isAdmin || callerLive.accessRole === 'Admin';
      const { staffId } = req.body ?? {};
      if (typeof staffId !== 'string') {
        res.status(400).json({ error: 'Staff ID is required.' });
        return;
      }
      const member = store.staff.find((s) => s.id === staffId);
      if (!member) {
        res.status(404).json({ error: 'Staff member not found.' });
        return;
      }
      if (!callerIsAdmin && resolveAccessRole(member, store) === 'Admin') {
        res.status(403).json({ error: 'Only an Administrator can reset an Admin account.' });
        return;
      }
      if (!member.email || !member.email.includes('@')) {
        res.status(400).json({
          error: 'Add a work email to this staff profile before triggering a password reset.',
        });
        return;
      }

      const existing = store.staffCredentials[staffId];
      store.staffCredentials[staffId] = {
        passwordHash: existing?.passwordHash ?? '',
        updatedAt: new Date().toISOString(),
        resetPending: true,
        resetNonce: crypto.randomBytes(16).toString('hex'),
      };
      persistStore(store);

      res.json({
        ok: true,
        staffCredentialIds: Object.keys(store.staffCredentials),
        staffPendingResetIds: getPendingResetIds(store),
      });
    }
  );

  // Admin & Supervisor route to customize basic access privileges for staff members
  app.post('/api/staff/privileges', requireAuth, (req: AuthedRequest, res: Response) => {
    const callerLive = getLiveAuthenticatedUser(req.user!, store);
    const callerPerms = getEffectiveUserPermissions(callerLive, store);
    if (!callerPerms.canCustomizeBasicPrivileges) {
      res.status(403).json({ error: 'Admin or Supervisor privileges required to customize access.' });
      return;
    }

    const { staffId, accessRole, customPrivileges } = req.body ?? {};
    if (typeof staffId !== 'string') {
      res.status(400).json({ error: 'Staff ID is required.' });
      return;
    }

    const member = store.staff.find((s) => s.id === staffId);
    if (!member) {
      res.status(404).json({ error: 'Staff member not found.' });
      return;
    }

    if (store.adminStaffId === staffId) {
      res.status(403).json({ error: 'Primary Lead Administrator privileges cannot be modified.' });
      return;
    }

    const callerIsAdmin = callerLive.isAdmin || callerLive.accessRole === 'Admin';
    const currentMemberRole = resolveAccessRole(member, store);

    if (!callerIsAdmin && (currentMemberRole === 'Admin' || currentMemberRole === 'Supervisor')) {
      res.status(403).json({
        error: 'Supervisors can customize basic privileges for Operator and Viewer accounts only.',
      });
      return;
    }

    let nextRole = currentMemberRole;
    if (accessRole !== undefined) {
      nextRole = sanitizeAccessRole(accessRole, currentMemberRole);
      if (!callerIsAdmin && (nextRole === 'Admin' || nextRole === 'Supervisor')) {
        res.status(403).json({
          error: 'Only an Administrator can assign Admin or Supervisor roles.',
        });
        return;
      }
    }

    const sanitizedCustom = sanitizeCustomPrivileges(customPrivileges, nextRole, callerIsAdmin);
    member.accessRole = nextRole;
    if (sanitizedCustom) {
      member.customPrivileges = sanitizedCustom;
    } else {
      delete member.customPrivileges;
    }

    persistStore(store);

    const sanitizedStaff = callerPerms.canManageStaffProfiles
      ? store.staff
      : store.staff.map(({ email: _email, ...rest }) => rest);

    res.json({
      ok: true,
      staff: sanitizedStaff,
      currentUser: getLiveAuthenticatedUser(req.user!, store),
    });
  });

  // Protected workspace state API (sanitized by authenticated user privilege role + custom privileges)
  app.get('/api/workspace', requireAuth, (req: AuthedRequest, res: Response) => {
    const liveUser = getLiveAuthenticatedUser(req.user!, store);
    const perms = getEffectiveUserPermissions(liveUser, store);
    const sanitizedStaff = perms.canManageStaffProfiles
      ? store.staff
      : perms.canManageStaffShifts || perms.canCustomizeBasicPrivileges
        ? store.staff.map(({ email: _email, ...member }) => member)
        : store.staff.map(
            ({
              email: _email,
              accessRole: _accessRole,
              customPrivileges: _customPrivileges,
              ...publicMember
            }) => publicMember
          );

    res.json({
      dailyTasks: store.dailyTasks,
      monthlyTasks: store.monthlyTasks,
      nocEvents: store.nocEvents,
      incidents: store.incidents,
      staff: sanitizedStaff,
      companyProfile: store.companyProfile,
      staffCredentialIds: perms.canManageStaffProfiles ? Object.keys(store.staffCredentials) : [],
      staffPendingResetIds: perms.canManageStaffProfiles ? getPendingResetIds(store) : [],
      adminStaffId: perms.canManageStaffProfiles ? store.adminStaffId : null,
      currentUser: liveUser,
    });
  });

  app.put('/api/workspace', requireAuth, (req: AuthedRequest, res: Response) => {
    const liveUser = getLiveAuthenticatedUser(req.user!, store);
    const perms = getEffectiveUserPermissions(liveUser, store);
    if (!perms.canEditOperations) {
      res.status(403).json({ error: 'Viewer access is read-only.' });
      return;
    }
    const body = req.body ?? {};
    if (
      !isObjectArray(body.dailyTasks) ||
      !isObjectArray(body.monthlyTasks) ||
      !isObjectArray(body.nocEvents) ||
      !isObjectArray(body.incidents) ||
      !isObjectArray(body.staff)
    ) {
      res.status(400).json({ error: 'Invalid workspace payload.' });
      return;
    }

    if (perms.canCreateAndAssignTasks) {
      store.dailyTasks = body.dailyTasks as unknown as DailyTask[];
      store.monthlyTasks = body.monthlyTasks as unknown as MonthlyTask[];
    } else {
      const userId = liveUser.staffId;
      const incomingDailyMap = new Map<string, DailyTask>(
        (body.dailyTasks as unknown as DailyTask[]).map((t) => [t.id, t])
      );
      store.dailyTasks = store.dailyTasks.map((existing) => {
        if (!userId || existing.assigneeId !== userId) {
          return existing;
        }
        const patch = incomingDailyMap.get(existing.id);
        if (!patch) return existing;
        return {
          ...existing,
          title: typeof patch.title === 'string' && patch.title.trim() ? patch.title.trim() : existing.title,
          type: patch.type ?? existing.type,
          priority: patch.priority ?? existing.priority,
          scheduledTime:
            typeof patch.scheduledTime === 'string' && patch.scheduledTime.trim()
              ? patch.scheduledTime.trim()
              : existing.scheduledTime,
          status: patch.status ?? existing.status,
          notes: typeof patch.notes === 'string' ? patch.notes : existing.notes,
          assigneeId: existing.assigneeId,
        };
      });

      const incomingMonthlyMap = new Map<string, MonthlyTask>(
        (body.monthlyTasks as unknown as MonthlyTask[]).map((t) => [t.id, t])
      );
      store.monthlyTasks = store.monthlyTasks.map((existing) => {
        if (!userId || existing.assigneeId !== userId) {
          return existing;
        }
        const patch = incomingMonthlyMap.get(existing.id);
        if (!patch) return existing;
        return {
          ...existing,
          status: patch.status ?? existing.status,
          evidenceTitle:
            typeof patch.evidenceTitle === 'string' ? patch.evidenceTitle : existing.evidenceTitle,
          evidenceReference:
            typeof patch.evidenceReference === 'string'
              ? patch.evidenceReference
              : existing.evidenceReference,
          evidenceSummary:
            typeof patch.evidenceSummary === 'string'
              ? patch.evidenceSummary
              : existing.evidenceSummary,
          assigneeId: existing.assigneeId,
        };
      });
    }

    store.nocEvents = body.nocEvents as unknown as NocEvent[];
    store.incidents = body.incidents as unknown as IncidentRecord[];

    if (perms.canManageCompanyInfo && body.companyProfile && typeof body.companyProfile === 'object') {
      store.companyProfile = sanitizeCompanyProfile(body.companyProfile);
    }

    if (perms.canManageStaffProfiles) {
      const callerIsAdmin = liveUser.isAdmin || liveUser.accessRole === 'Admin';
      const existingMap = new Map(store.staff.map((m) => [m.id, m]));
      const incomingNormalized = normalizeStaffList(
        body.staff as unknown as StaffMember[],
        store.adminStaffId
      );
      store.staff = incomingNormalized.map((incoming) => {
        const prev = existingMap.get(incoming.id);
        if (!callerIsAdmin && prev && resolveAccessRole(prev, store) === 'Admin') {
          return prev;
        }
        if (!callerIsAdmin) {
          const safeRole =
            incoming.accessRole === 'Admin'
              ? prev?.accessRole ?? 'Operator'
              : incoming.accessRole ?? 'Operator';
          const safeCustom = sanitizeCustomPrivileges(
            incoming.customPrivileges,
            safeRole,
            false
          );
          const { customPrivileges: _drop, ...rest } = incoming;
          return {
            ...rest,
            accessRole: safeRole,
            ...(safeCustom ? { customPrivileges: safeCustom } : {}),
          };
        }
        return incoming;
      });
    } else if (perms.canManageStaffShifts) {
      const incomingMap = new Map<string, Partial<StaffMember>>(
        (body.staff as unknown as StaffMember[]).map((m) => [m.id, m])
      );
      const validShifts: StaffShift[] = ['Morning', 'Afternoon', 'Night', 'Day'];
      const validAvail: StaffAvailability[] = [
        'On Shift',
        'Field Dispatched',
        'Off Duty',
        'On Leave',
      ];
      store.staff = store.staff.map((existing) => {
        const patch = incomingMap.get(existing.id);
        if (!patch) return existing;
        const shift = validShifts.includes(patch.shift as StaffShift)
          ? (patch.shift as StaffShift)
          : existing.shift;
        const availability = validAvail.includes(patch.availability as StaffAvailability)
          ? (patch.availability as StaffAvailability)
          : existing.availability;
        return { ...existing, shift, availability };
      });
    }
    persistStore(store);

    res.json({ ok: true });
  });

  app.post(
    '/api/workspace/reset',
    requireAuth,
    requireAdmin,
    (_req: AuthedRequest, res: Response) => {
      store.dailyTasks = [];
      store.monthlyTasks = [];
      store.nocEvents = [];
      store.incidents = [];
      store.staff = store.adminStaffId
        ? store.staff.filter((s) => s.id === store.adminStaffId)
        : [];
      persistStore(store);

      res.json({
        dailyTasks: store.dailyTasks,
        monthlyTasks: store.monthlyTasks,
        nocEvents: store.nocEvents,
        incidents: store.incidents,
        staff: store.staff,
        companyProfile: store.companyProfile,
        staffCredentialIds: Object.keys(store.staffCredentials),
        staffPendingResetIds: getPendingResetIds(store),
        adminStaffId: store.adminStaffId,
      });
    }
  );

  const httpServer = http.createServer(app);

  if (process.env.NODE_ENV !== 'production') {
    const hmrDisabled = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        port: PORT,
        allowedHosts: true,
        hmr: hmrDisabled ? false : { server: httpServer },
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req: Request, res: Response) => {
      if (req.path.startsWith('/api/')) {
        res.status(404).json({ error: 'API endpoint not found.' });
        return;
      }
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`CAB Task Control listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
