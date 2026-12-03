import React, { useCallback, useEffect, useState } from 'react';
import {
  Mail,
  RefreshCw,
  RotateCcw,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Trash2,
  UserCheck,
  UserPlus,
  UserX,
  X
} from 'lucide-react';
import { getAdminAuthHeaders, getAdminToken } from '../lib/adminSession';
import { apiFetch } from '../lib/csrf';
import { auth } from '../lib/firebase';
import {
  FIREBASE_DIRECT_TOKEN_PREFIX,
  addFirebaseDirectUser,
  deleteFirebaseDirectUser,
  isBackendApiMissing,
  listFirebaseDirectUsers,
  resetFirebaseDirectUser2fa,
  updateFirebaseDirectUser
} from '../lib/firebaseAdminAuth';
import { FEATURES } from '../config/features';

async function getOptionalFirebaseAuthHeader(): Promise<Record<string, string>> {
  try {
    const user = auth?.currentUser;
    if (user) {
      const idToken = await user.getIdToken();
      if (idToken) return { 'X-Firebase-Auth': idToken };
    }
  } catch {
    // Non-fatal
  }
  return {};
}

type StaffRole = 'super_admin' | 'operations' | 'accounts' | 'catalog';

interface PrimaryOwnerInfo {
  email: string;
  fullName: string;
  department: string;
  staffRole: StaffRole;
  active: boolean;
  totpEnabled: boolean;
  backupCodesRemaining: number;
  lastLoginAt?: string | null;
}

interface StaffUser {
  id: string;
  email: string;
  employeeId: string;
  fullName: string;
  department: string;
  staffRole: StaffRole;
  allowedTabs: string[];
  active: boolean;
  totpEnabled: boolean;
  backupCodesRemaining: number;
  createdAt: string;
  updatedAt?: string;
  createdBy?: string;
  lastLoginAt?: string;
}

interface TeamUsersPanelProps {
  showToast: (msg: string) => void;
  currentUserId?: string;
}

const PORTAL_TAB_OPTIONS: Array<{ id: string; label: string }> = [
  { id: 'reservations', label: 'Reservations' },
  { id: 'flight_inquiries', label: 'Flight Inquiries' },
  { id: 'packages', label: 'Malaysia Packages' },
  { id: 'attractions', label: 'Attraction Tickets' },
  { id: 'hotels', label: 'Hotel Contracts' },
  { id: 'transport', label: 'Transport Routes' },
  { id: 'allotments', label: 'Allotment Slots' },
  { id: 'reviews', label: 'Customer Reviews' },
  { id: 'help_center', label: 'Help Center & Support' },
  { id: 'site_control', label: 'Site Copy, Languages & Loader' },
  ...(FEATURES.B2B_AGENTS_ENABLED ? [{ id: 'agents', label: 'B2B Agents' }] : []),
  { id: 'currency_fx', label: 'Currency & FX Buffer' },
  { id: 'accounts_invoices', label: 'Accounts & Invoices' },
  { id: 'supplier_api', label: 'Supplier API Hub' },
  { id: 'globaltix_sync_status', label: 'GlobalTix Sync Status' },
  { id: 'emails', label: 'Emails & Layouts' },
  { id: 'settings', label: 'Logo & Homepage CMS' }
];

const ROLE_PRESETS: Record<
  StaffRole,
  { label: string; description: string; tabs: string[] }
> = {
  operations: {
    label: 'Operations & Reservations',
    description: FEATURES.B2B_AGENTS_ENABLED
      ? 'Manage bookings, flight inquiries, allotments, support tickets, B2B agents, and GlobalTix fulfillment.'
      : 'Manage bookings, flight inquiries, allotments, support tickets, and GlobalTix ticket fulfillment.',
    tabs: [
      'reservations',
      'flight_inquiries',
      'allotments',
      'help_center',
      'reviews',
      'supplier_api',
      'globaltix_sync_status',
      ...(FEATURES.B2B_AGENTS_ENABLED ? ['agents'] : [])
    ]
  },
  accounts: {
    label: 'Accounts & Finance',
    description: FEATURES.B2B_AGENTS_ENABLED
      ? 'Manage invoices, payment settlements, FX buffer, and B2B agent billing.'
      : 'Manage customer invoices, payment settlements, and FX buffer settings.',
    tabs: [
      'accounts_invoices',
      'reservations',
      'currency_fx',
      ...(FEATURES.B2B_AGENTS_ENABLED ? ['agents'] : [])
    ]
  },
  catalog: {
    label: 'Catalog & Content',
    description: 'Manage packages, tickets, hotels, transport, homepage media, and email templates.',
    tabs: ['packages', 'attractions', 'hotels', 'transport', 'allotments', 'settings', 'emails']
  },
  super_admin: {
    label: 'Super Admin',
    description: 'Full access across all operations, pricing, settings, and Account Management.',
    tabs: [...PORTAL_TAB_OPTIONS.map((t) => t.id), 'team_access']
  }
};

export default function TeamUsersPanel({ showToast, currentUserId }: TeamUsersPanelProps) {
  const [primaryOwner, setPrimaryOwner] = useState<PrimaryOwnerInfo | null>(null);
  const [users, setUsers] = useState<StaffUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Add Authorized Google User form state
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [department, setDepartment] = useState('Operations');
  const [staffRole, setStaffRole] = useState<StaffRole>('operations');
  const [allowedTabs, setAllowedTabs] = useState<string[]>(ROLE_PRESETS.operations.tabs);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  // Edit Access modal state
  const [editingUser, setEditingUser] = useState<StaffUser | null>(null);
  const [editFullName, setEditFullName] = useState('');
  const [editDepartment, setEditDepartment] = useState('');
  const [editRole, setEditRole] = useState<StaffRole>('operations');
  const [editTabs, setEditTabs] = useState<string[]>([]);
  const [savingEdit, setSavingEdit] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  // Delete / Reset 2FA confirmation state
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busyUserId, setBusyUserId] = useState<string | null>(null);

  const isDirectSession = () => (getAdminToken() || '').startsWith(FIREBASE_DIRECT_TOKEN_PREFIX);

  const fetchUsers = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      if (isDirectSession()) {
        const direct = await listFirebaseDirectUsers();
        setPrimaryOwner(direct.primaryOwner);
        setUsers(direct.users);
        return;
      }
      const fbHeaders = await getOptionalFirebaseAuthHeader();
      const res = await apiFetch('/api/admin/users', {
        cache: 'no-store',
        headers: getAdminAuthHeaders(fbHeaders)
      });
      if (isBackendApiMissing(res)) {
        const direct = await listFirebaseDirectUsers();
        setPrimaryOwner(direct.primaryOwner);
        setUsers(direct.users);
        return;
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        setLoadError(data?.error || 'Unable to load authorized accounts directory.');
        return;
      }
      setPrimaryOwner(data.primaryOwner || null);
      setUsers(Array.isArray(data.users) ? data.users : []);
    } catch {
      try {
        const direct = await listFirebaseDirectUsers();
        setPrimaryOwner(direct.primaryOwner);
        setUsers(direct.users);
      } catch {
        setLoadError('Unable to load authorized accounts directory.');
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchUsers();
  }, [fetchUsers]);

  const handleRolePresetChange = (nextRole: StaffRole) => {
    setStaffRole(nextRole);
    setAllowedTabs([...ROLE_PRESETS[nextRole].tabs]);
  };

  const toggleCreateTab = (tabId: string) => {
    if (staffRole === 'super_admin') return;
    setAllowedTabs((prev) =>
      prev.includes(tabId)
        ? prev.length > 1
          ? prev.filter((t) => t !== tabId)
          : prev
        : [...prev, tabId]
    );
  };

  const handleAddUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateError(null);
    const cleanEmail = email.trim().toLowerCase();
    if (!fullName.trim() || fullName.trim().length < 2) {
      setCreateError('Enter the user full name.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setCreateError('Enter a valid Google / Gmail email address.');
      return;
    }

    setCreating(true);
    try {
      const runDirectAdd = async () => {
        const created = await addFirebaseDirectUser({
          fullName: fullName.trim(),
          email: cleanEmail,
          department: department.trim() || 'Operations',
          staffRole,
          allowedTabs
        });
        setUsers((prev) => [...prev.filter((u) => u.email !== created.email), created]);
        setFullName('');
        setEmail('');
        setStaffRole('operations');
        setAllowedTabs([...ROLE_PRESETS.operations.tabs]);
        showToast(
          `${cleanEmail} added. They can now sign in with Google at /admin and set up mandatory 2-Step Verification.`
        );
      };

      if (isDirectSession()) {
        await runDirectAdd();
        return;
      }

      const fbHeaders = await getOptionalFirebaseAuthHeader();
      const res = await apiFetch('/api/admin/users', {
        method: 'POST',
        headers: getAdminAuthHeaders({ 'Content-Type': 'application/json', ...fbHeaders }),
        body: JSON.stringify({
          fullName: fullName.trim(),
          email: cleanEmail,
          department: department.trim() || 'Operations',
          staffRole,
          allowedTabs
        })
      });
      if (isBackendApiMissing(res)) {
        await runDirectAdd();
        return;
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        setCreateError(data?.error || 'Could not authorize Google account.');
        return;
      }
      setUsers((prev) => [...prev, data.user]);
      setFullName('');
      setEmail('');
      setStaffRole('operations');
      setAllowedTabs([...ROLE_PRESETS.operations.tabs]);
      showToast(
        `${cleanEmail} added. They can now sign in with Google at /admin and set up mandatory 2-Step Verification.`
      );
    } catch (err: any) {
      setCreateError(err?.message || 'Could not authorize user account.');
    } finally {
      setCreating(false);
    }
  };

  const handleToggleActive = async (user: StaffUser) => {
    setBusyUserId(user.id);
    try {
      const runDirectToggle = async () => {
        const updated = await updateFirebaseDirectUser(user, { active: !user.active });
        setUsers((prev) => prev.map((u) => (u.id === user.id ? updated : u)));
        showToast(
          updated.active
            ? `${updated.fullName} (${updated.email}) reactivated.`
            : `${updated.fullName} suspended — Admin Portal access revoked.`
        );
      };

      if (isDirectSession()) {
        await runDirectToggle();
        return;
      }

      const fbHeaders = await getOptionalFirebaseAuthHeader();
      const res = await apiFetch(`/api/admin/users/${encodeURIComponent(user.id)}`, {
        method: 'PATCH',
        headers: getAdminAuthHeaders({ 'Content-Type': 'application/json', ...fbHeaders }),
        body: JSON.stringify({ active: !user.active })
      });
      if (isBackendApiMissing(res)) {
        await runDirectToggle();
        return;
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        showToast(data?.error || 'Could not update user status.');
        return;
      }
      setUsers((prev) => prev.map((u) => (u.id === user.id ? data.user : u)));
      showToast(
        data.user.active
          ? `${data.user.fullName} (${data.user.email}) reactivated.`
          : `${data.user.fullName} suspended — active sessions revoked immediately.`
      );
    } finally {
      setBusyUserId(null);
    }
  };

  const handleResetUser2fa = async (user: StaffUser) => {
    setBusyUserId(user.id);
    try {
      const runDirectReset = async () => {
        const updated = await resetFirebaseDirectUser2fa(user);
        setUsers((prev) => prev.map((u) => (u.id === user.id ? updated : u)));
        showToast(
          `2-Step Verification reset for ${user.email}. They will scan a fresh QR code on their next Google Sign-In.`
        );
      };

      if (isDirectSession()) {
        await runDirectReset();
        return;
      }

      const fbHeaders = await getOptionalFirebaseAuthHeader();
      const res = await apiFetch(`/api/admin/users/${encodeURIComponent(user.id)}/reset-2fa`, {
        method: 'POST',
        headers: getAdminAuthHeaders({ 'Content-Type': 'application/json', ...fbHeaders })
      });
      if (isBackendApiMissing(res)) {
        await runDirectReset();
        return;
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        showToast(data?.error || 'Could not reset 2-Step Verification.');
        return;
      }
      setUsers((prev) => prev.map((u) => (u.id === user.id ? data.user : u)));
      showToast(
        `2-Step Verification reset for ${user.email}. They will scan a fresh QR code on their next Google Sign-In.`
      );
    } finally {
      setBusyUserId(null);
    }
  };

  const openEditModal = (user: StaffUser) => {
    setEditingUser(user);
    setEditFullName(user.fullName);
    setEditDepartment(user.department);
    setEditRole(user.staffRole);
    setEditTabs(user.allowedTabs);
    setEditError(null);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    setEditError(null);
    setSavingEdit(true);
    try {
      const runDirectEdit = async () => {
        const updated = await updateFirebaseDirectUser(editingUser, {
          fullName: editFullName.trim(),
          department: editDepartment.trim() || 'Operations',
          staffRole: editRole,
          allowedTabs: editTabs
        });
        setUsers((prev) => prev.map((u) => (u.id === editingUser.id ? updated : u)));
        setEditingUser(null);
        showToast(`Updated role & permissions for ${updated.fullName}.`);
      };

      if (isDirectSession()) {
        await runDirectEdit();
        return;
      }

      const fbHeaders = await getOptionalFirebaseAuthHeader();
      const res = await apiFetch(`/api/admin/users/${encodeURIComponent(editingUser.id)}`, {
        method: 'PATCH',
        headers: getAdminAuthHeaders({ 'Content-Type': 'application/json', ...fbHeaders }),
        body: JSON.stringify({
          fullName: editFullName.trim(),
          department: editDepartment.trim() || 'Operations',
          staffRole: editRole,
          allowedTabs: editTabs
        })
      });
      if (isBackendApiMissing(res)) {
        await runDirectEdit();
        return;
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        setEditError(data?.error || 'Could not update user permissions.');
        return;
      }
      setUsers((prev) => prev.map((u) => (u.id === editingUser.id ? data.user : u)));
      setEditingUser(null);
      showToast(`Updated role & permissions for ${data.user.fullName}.`);
    } catch (err: any) {
      setEditError(err?.message || 'Error updating user.');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDeleteUser = async (userId: string) => {
    setBusyUserId(userId);
    try {
      const targetUser = users.find((u) => u.id === userId);
      const runDirectDelete = async () => {
        if (targetUser) {
          await deleteFirebaseDirectUser(targetUser);
        }
        setUsers((prev) => prev.filter((u) => u.id !== userId));
        setConfirmDeleteId(null);
        showToast('User removed and Admin Portal access revoked.');
      };

      if (isDirectSession()) {
        await runDirectDelete();
        return;
      }

      const fbHeaders = await getOptionalFirebaseAuthHeader();
      const res = await apiFetch(`/api/admin/users/${encodeURIComponent(userId)}`, {
        method: 'DELETE',
        headers: getAdminAuthHeaders(fbHeaders)
      });
      if (isBackendApiMissing(res)) {
        await runDirectDelete();
        return;
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        showToast(data?.error || 'Could not remove user.');
        return;
      }
      setUsers((prev) => prev.filter((u) => u.id !== userId));
      setConfirmDeleteId(null);
      showToast('User removed and Admin Portal access revoked.');
    } finally {
      setBusyUserId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="bg-white border border-zinc-200 rounded-2xl p-6 shadow-sm flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-2xl bg-zinc-950 text-white flex items-center justify-center shrink-0">
            <Shield className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-xl font-black text-zinc-950 tracking-tight">
              Account Management — Authorized Portal Users
            </h2>
            <p className="text-xs font-medium text-zinc-500 mt-0.5">
              Control which Google / Gmail accounts can sign in to the Admin Portal. Every authorized user must complete mandatory 2-Step Verification.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={fetchUsers}
          className="px-3.5 py-2 rounded-xl border border-zinc-200 bg-zinc-50 hover:bg-zinc-100 text-xs font-bold text-zinc-800 inline-flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh Accounts</span>
        </button>
      </div>

      {/* Primary Owner Card */}
      {primaryOwner && (
        <div className="bg-emerald-50/70 border border-emerald-200 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="w-10 h-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-black text-zinc-950">{primaryOwner.fullName}</span>
                <span className="text-xs font-mono font-bold text-emerald-900 bg-white border border-emerald-200 px-2.5 py-0.5 rounded-lg inline-flex items-center gap-1">
                  <Mail className="w-3 h-3 text-emerald-700" />
                  {primaryOwner.email}
                </span>
                <span className="text-[11px] font-extrabold text-emerald-800 bg-emerald-100 px-2 py-0.5 rounded-md">
                  Primary Owner · Protected
                </span>
              </div>
              <div className="text-xs text-emerald-900/80 font-medium mt-1">
                Super Admin (Full Portal Access) ·{' '}
                {primaryOwner.totpEnabled
                  ? `2-Step Verification Active (${primaryOwner.backupCodesRemaining} backup codes left)`
                  : '2-Step Verification required on first sign-in'}
                {primaryOwner.lastLoginAt
                  ? ` · Last sign-in ${new Date(primaryOwner.lastLoginAt).toLocaleString()}`
                  : ''}
              </div>
            </div>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Add Authorized Google/Gmail User Form */}
        <form
          onSubmit={handleAddUser}
          className="lg:col-span-5 bg-white border border-zinc-200 rounded-2xl p-6 shadow-sm space-y-4"
        >
          <div className="flex items-center gap-2.5 pb-3 border-b border-zinc-100">
            <UserPlus className="w-4 h-4 text-emerald-700" />
            <h3 className="text-sm font-black text-zinc-950 tracking-tight">
              Add Authorized User (Google / Gmail)
            </h3>
          </div>

          <div>
            <label className="block text-xs font-bold text-zinc-700 mb-1">Full Name *</label>
            <input
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="e.g. Aisha Rahman"
              className="w-full px-3.5 py-2.5 bg-zinc-50 border border-zinc-200 focus:border-zinc-900 rounded-xl text-sm font-semibold text-zinc-900 outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-zinc-700 mb-1">
              Google / Gmail Email Address *
            </label>
            <div className="relative">
              <Mail className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="e.g. ops@gfkholdings.com or staff@gmail.com"
                className="w-full pl-9 pr-3.5 py-2.5 bg-zinc-50 border border-zinc-200 focus:border-zinc-900 rounded-xl text-sm font-mono font-semibold text-zinc-900 outline-none"
              />
            </div>
            <p className="text-[11px] text-zinc-500 mt-1">
              No password needed — they will sign in with this Google account and enroll their Authenticator App on first login.
            </p>
          </div>

          <div>
            <label className="block text-xs font-bold text-zinc-700 mb-1">Department</label>
            <input
              type="text"
              value={department}
              onChange={(e) => setDepartment(e.target.value)}
              placeholder="Operations / Sales / Accounts"
              className="w-full px-3.5 py-2.5 bg-zinc-50 border border-zinc-200 focus:border-zinc-900 rounded-xl text-sm font-semibold text-zinc-900 outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-zinc-700 mb-1">Role &amp; Access Level</label>
            <select
              value={staffRole}
              onChange={(e) => handleRolePresetChange(e.target.value as StaffRole)}
              className="w-full px-3.5 py-2.5 bg-zinc-50 border border-zinc-200 focus:border-zinc-900 rounded-xl text-sm font-semibold text-zinc-900 outline-none"
            >
              {(Object.keys(ROLE_PRESETS) as StaffRole[]).map((key) => (
                <option key={key} value={key}>
                  {ROLE_PRESETS[key].label}
                </option>
              ))}
            </select>
            <p className="text-[11px] text-zinc-500 mt-1">{ROLE_PRESETS[staffRole].description}</p>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-bold text-zinc-700">Allowed Portal Sections</label>
              {staffRole === 'super_admin' && (
                <span className="text-[11px] font-bold text-emerald-700">All Sections Enabled</span>
              )}
            </div>
            <div className="grid grid-cols-2 gap-1.5 max-h-44 overflow-y-auto p-2.5 bg-zinc-50 border border-zinc-200 rounded-xl">
              {PORTAL_TAB_OPTIONS.map((tab) => {
                const checked = staffRole === 'super_admin' || allowedTabs.includes(tab.id);
                return (
                  <label
                    key={tab.id}
                    className={`flex items-center gap-2 text-xs font-semibold px-2 py-1.5 rounded-lg cursor-pointer ${
                      checked ? 'text-zinc-950 bg-white border border-zinc-200' : 'text-zinc-500'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={staffRole === 'super_admin'}
                      onChange={() => toggleCreateTab(tab.id)}
                      className="rounded accent-zinc-950"
                    />
                    <span className="truncate">{tab.label}</span>
                  </label>
                );
              })}
            </div>
          </div>

          {createError && (
            <div className="text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3.5 py-2.5">
              {createError}
            </div>
          )}

          <button
            type="submit"
            disabled={creating}
            className="w-full py-3 rounded-xl bg-zinc-950 hover:bg-zinc-800 disabled:opacity-60 text-white text-xs font-bold transition-colors cursor-pointer"
          >
            {creating ? 'Authorizing Google Account...' : 'Add Authorized User'}
          </button>
        </form>

        {/* Right: Authorized Users Directory */}
        <div className="lg:col-span-7 bg-white border border-zinc-200 rounded-2xl p-6 shadow-sm">
          <div className="flex items-center justify-between pb-3 mb-4 border-b border-zinc-100">
            <h3 className="text-sm font-black text-zinc-950 tracking-tight">
              Additional Authorized Users ({users.length})
            </h3>
            <span className="text-[11px] font-semibold text-zinc-500">
              Instant suspension &amp; 2FA reset
            </span>
          </div>

          {loadError ? (
            <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-700 flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 shrink-0" />
              <span>{loadError}</span>
            </div>
          ) : loading ? (
            <div className="py-12 text-center text-xs font-semibold text-zinc-500">
              Loading authorized accounts...
            </div>
          ) : users.length === 0 ? (
            <div className="py-12 px-4 text-center border border-dashed border-zinc-200 rounded-2xl">
              <p className="text-sm font-bold text-zinc-800">
                Only {primaryOwner?.email || 'isveenkaur07@gmail.com'} has access right now
              </p>
              <p className="text-xs text-zinc-500 mt-1 max-w-sm mx-auto">
                Add team members on the left using their Google / Gmail address. They will sign in with Google at{' '}
                <span className="font-mono">/admin</span> and complete 2-Step Verification.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {users.map((u) => {
                const isSelf = currentUserId === u.id;
                const isBusy = busyUserId === u.id;
                return (
                  <div
                    key={u.id}
                    className={`border rounded-2xl p-4 transition-colors ${
                      u.active ? 'border-zinc-200 bg-white' : 'border-rose-200 bg-rose-50/40'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-black text-zinc-950">{u.fullName}</span>
                          <span className="text-[11px] font-mono font-bold text-zinc-700 bg-zinc-100 px-2 py-0.5 rounded-md">
                            {u.email}
                          </span>
                          <span
                            className={`text-[11px] font-bold px-2 py-0.5 rounded-md ${
                              u.active
                                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                : 'bg-rose-100 text-rose-700 border border-rose-200'
                            }`}
                          >
                            {u.active ? 'Active' : 'Suspended'}
                          </span>
                          <span
                            className={`text-[11px] font-bold px-2 py-0.5 rounded-md inline-flex items-center gap-1 ${
                              u.totpEnabled
                                ? 'bg-indigo-50 text-indigo-700 border border-indigo-200'
                                : 'bg-amber-50 text-amber-800 border border-amber-200'
                            }`}
                          >
                            <Smartphone className="w-3 h-3" />
                            <span>{u.totpEnabled ? '2FA Active' : '2FA Pending 1st Login'}</span>
                          </span>
                        </div>
                        <div className="text-xs text-zinc-500 font-medium mt-1">
                          {ROLE_PRESETS[u.staffRole]?.label || u.staffRole} · {u.department}
                          {u.lastLoginAt
                            ? ` · Last sign-in ${new Date(u.lastLoginAt).toLocaleString()}`
                            : ' · Never signed in yet'}
                        </div>
                        <div className="text-[11px] text-zinc-400 mt-1">
                          Sections: {u.staffRole === 'super_admin' ? 'Full Access' : u.allowedTabs.join(', ')}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEditModal(u)}
                          className="px-3 py-1.5 rounded-lg border border-zinc-200 bg-zinc-50 hover:bg-zinc-100 text-xs font-bold text-zinc-800 cursor-pointer"
                        >
                          Edit Access
                        </button>
                        {u.totpEnabled && !isSelf && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleResetUser2fa(u)}
                            className="px-3 py-1.5 rounded-lg border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <RotateCcw className="w-3 h-3" />
                            <span>Reset 2FA</span>
                          </button>
                        )}
                        {!isSelf && (
                          <>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleToggleActive(u)}
                              className={`px-3 py-1.5 rounded-lg border text-xs font-bold inline-flex items-center gap-1 cursor-pointer ${
                                u.active
                                  ? 'border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-800'
                                  : 'border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800'
                              }`}
                            >
                              {u.active ? (
                                <>
                                  <UserX className="w-3.5 h-3.5" />
                                  <span>Suspend</span>
                                </>
                              ) : (
                                <>
                                  <UserCheck className="w-3.5 h-3.5" />
                                  <span>Activate</span>
                                </>
                              )}
                            </button>
                            {confirmDeleteId === u.id ? (
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => handleDeleteUser(u.id)}
                                  className="px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer"
                                >
                                  Confirm
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="px-2.5 py-1.5 rounded-lg border border-zinc-200 text-zinc-600 text-xs font-bold cursor-pointer"
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(u.id)}
                                aria-label={`Remove ${u.fullName}`}
                                className="p-1.5 rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Edit Role & Sections Modal */}
      {editingUser && (
        <div className="fixed inset-0 bg-zinc-950/60 backdrop-blur-sm z-[120] flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-2xl border border-zinc-200">
            <div className="flex items-center justify-between pb-3 mb-4 border-b border-zinc-100">
              <div>
                <h3 className="text-base font-black text-zinc-950">
                  Edit User Access: {editingUser.fullName}
                </h3>
                <p className="text-xs font-mono text-zinc-500">{editingUser.email}</p>
              </div>
              <button
                type="button"
                onClick={() => setEditingUser(null)}
                className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-900 hover:bg-zinc-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEdit} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-zinc-700 mb-1">Full Name</label>
                  <input
                    type="text"
                    required
                    value={editFullName}
                    onChange={(e) => setEditFullName(e.target.value)}
                    className="w-full px-3 py-2 bg-zinc-50 border border-zinc-200 rounded-xl text-sm font-semibold text-zinc-900 outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-zinc-700 mb-1">Department</label>
                  <input
                    type="text"
                    value={editDepartment}
                    onChange={(e) => setEditDepartment(e.target.value)}
                    className="w-full px-3 py-2 bg-zinc-50 border border-zinc-200 rounded-xl text-sm font-semibold text-zinc-900 outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-zinc-700 mb-1">Role</label>
                <select
                  value={editRole}
                  onChange={(e) => {
                    const next = e.target.value as StaffRole;
                    setEditRole(next);
                    setEditTabs([...ROLE_PRESETS[next].tabs]);
                  }}
                  className="w-full px-3 py-2 bg-zinc-50 border border-zinc-200 rounded-xl text-sm font-semibold text-zinc-900 outline-none"
                >
                  {(Object.keys(ROLE_PRESETS) as StaffRole[]).map((key) => (
                    <option key={key} value={key}>
                      {ROLE_PRESETS[key].label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-zinc-700 mb-1.5">
                  Allowed Portal Sections
                </label>
                <div className="grid grid-cols-2 gap-1.5 max-h-40 overflow-y-auto p-2.5 bg-zinc-50 border border-zinc-200 rounded-xl">
                  {PORTAL_TAB_OPTIONS.map((tab) => {
                    const checked = editRole === 'super_admin' || editTabs.includes(tab.id);
                    return (
                      <label
                        key={tab.id}
                        className="flex items-center gap-2 text-xs font-semibold px-2 py-1 text-zinc-800 cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={editRole === 'super_admin'}
                          onChange={() =>
                            setEditTabs((prev) =>
                              prev.includes(tab.id)
                                ? prev.length > 1
                                  ? prev.filter((t) => t !== tab.id)
                                  : prev
                                : [...prev, tab.id]
                            )
                          }
                          className="rounded accent-zinc-950"
                        />
                        <span className="truncate">{tab.label}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              {editError && (
                <div className="text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3.5 py-2.5">
                  {editError}
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingUser(null)}
                  className="px-4 py-2 rounded-xl border border-zinc-200 text-xs font-bold text-zinc-700 hover:bg-zinc-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="px-5 py-2 rounded-xl bg-zinc-950 hover:bg-zinc-800 disabled:opacity-60 text-white text-xs font-bold cursor-pointer"
                >
                  {savingEdit ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
