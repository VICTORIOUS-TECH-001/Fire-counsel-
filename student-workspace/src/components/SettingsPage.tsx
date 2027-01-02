import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  Feather,
  GraduationCap,
  Image as ImageIcon,
  Landmark,
  LockKeyhole,
  MapPin,
  Pencil,
  Phone,
  Save,
  ShieldCheck,
  User,
  X,
} from 'lucide-react';
import {
  ACADEMIC_LEVEL_OPTIONS,
  describeSaveError,
  loadInstitutionDirectory,
  loadProfileGeo,
  updateStudentProfile,
  type InstitutionDirectoryEntry,
  type ProfileGeoState,
  type StudentProfilePatch,
} from '../lib/api.ts';
import { changeWorkspacePassword, linkWorkspacePassword, workspaceHasPasswordProvider } from '../lib/passwordChange.ts';
import { requestEmailChange, syncAccountDetails } from '../lib/accountEmail.ts';
import { checkPhotoFile, saveProfilePhoto } from '../lib/profilePhoto.ts';
import defaultAvatar from '../assets/images/avatar_student_hillary.jpg';
import type { UserProfile } from '../shared/types.ts';

interface SettingsPageProps {
  user: UserProfile;
  onUserUpdated: (user: UserProfile) => void;
  onSignOut: () => void;
}

const ACADEMIC_LEVELS = [...ACADEMIC_LEVEL_OPTIONS];

const inputClass =
  'w-full rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#0B0C10] pl-10 pr-3.5 py-2.5 text-sm text-neutral-900 dark:text-white placeholder:text-neutral-500 focus:outline-none focus:border-[#FF8C1A]';
const plainInputClass =
  'w-full rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#0B0C10] px-3.5 py-2.5 text-sm text-neutral-900 dark:text-white placeholder:text-neutral-500 focus:outline-none focus:border-[#FF8C1A]';
const labelClass = 'block text-xs font-semibold text-neutral-700 dark:text-neutral-300 mb-1.5';
const fieldIconClass = 'w-4 h-4 text-neutral-400 dark:text-neutral-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none';

/** The orange scales-of-justice ornament behind the page heading. */
function JusticeSigil(): React.ReactElement {
  return (
    <svg viewBox="0 0 200 150" aria-hidden className="w-full h-full" fill="none">
      <g stroke="#FF8C1A" strokeWidth="3" strokeLinecap="round" opacity="0.55">
        <path d="M100 14v112" />
        <path d="M56 30h88" />
        <path d="M100 14l-14 8 14 8 14-8-14-8z" fill="#FF8C1A" stroke="none" opacity="0.8" />
        <path d="M56 30L34 74M56 30l22 44" />
        <path d="M144 30l-22 44M144 30l22 44" />
        <path d="M22 84c0 12 5 22 12 22s12-10 12-22" />
        <path d="M132 84c0 12 5 22 12 22s12-10 12-22" />
        <path d="M76 126h48" />
        <path d="M88 126c0 8 5 14 12 14s12-6 12-14" />
      </g>
    </svg>
  );
}

function ChangePasswordDialog({ onClose }: { onClose: () => void }) {
  const [addMode] = useState(() => !workspaceHasPasswordProvider());
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (newPassword.length < 8) {
      setError('The new password must be at least 8 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('The new password and its confirmation do not match.');
      return;
    }
    setBusy(true);
    try {
      if (addMode) await linkWorkspacePassword(newPassword);
      else await changeWorkspacePassword(currentPassword, newPassword);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not change your password.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Change your password"
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-sm rounded-2xl border border-[#FF8C1A]/40 bg-white dark:bg-[#14151A] p-6 space-y-4 shadow-2xl"
      >
        <div className="flex items-center justify-between gap-3">
          <h3 className="font-display text-lg font-semibold text-neutral-900 dark:text-white">{addMode ? 'Add a Password' : 'Change Password'}</h3>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-neutral-500 hover:text-neutral-900 dark:hover:text-white"
            aria-label="Close password dialog"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        {addMode && (
          <p className="text-xs text-neutral-500 dark:text-neutral-400">
            Your account signs in with Google. Add a FIRE COUNSEL password so you can also sign in with your email and password on any device — and reset it by email if you lose it. Google sign-in will keep working.
          </p>
        )}
        {!addMode && (
          <input
            type="password"
            required
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            placeholder="Current password"
            autoComplete="current-password"
            className={plainInputClass}
          />
        )}
        <input
          type="password"
          required
          value={newPassword}
          onChange={(e) => setNewPassword(e.target.value)}
          placeholder="New password (at least 8 characters)"
          autoComplete="new-password"
          className={plainInputClass}
        />
        <input
          type="password"
          required
          value={confirmPassword}
          onChange={(e) => setConfirmPassword(e.target.value)}
          placeholder="Confirm new password"
          autoComplete="new-password"
          className={plainInputClass}
        />
        {error && (
          <p className="text-xs text-red-500 font-medium flex items-start gap-1.5">
            <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            {error}
          </p>
        )}
        <button
          type="submit"
          disabled={busy}
          className="w-full rounded-xl bg-[#FF8C1A] px-4 py-2.5 text-sm font-bold text-[#171721] disabled:opacity-60"
        >
          {busy ? 'Saving...' : addMode ? 'Add Password' : 'Save New Password'}
        </button>
      </form>
    </div>
  );
}

function ChangeEmailDialog({ currentEmail, onClose, onSynced }: {
  currentEmail: string;
  onClose: () => void;
  onSynced: (user: UserProfile) => void;
}) {
  const [newEmail, setNewEmail] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await requestEmailChange(newEmail, currentPassword);
      setSentTo(newEmail.trim().toLowerCase());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not request an email change.');
    } finally {
      setBusy(false);
    }
  }

  async function handleSync() {
    setError(null);
    setBusy(true);
    try {
      onSynced(await syncAccountDetails());
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not refresh your account details.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Change your account email"
    >
      <div className="w-full max-w-sm rounded-2xl border border-[#FF8C1A]/40 bg-white dark:bg-[#14151A] p-6 space-y-4 shadow-2xl">
        <div className="flex items-center justify-between gap-3">
          <h3 className="font-display text-lg font-semibold text-neutral-900 dark:text-white">Change Account Email</h3>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-neutral-500 hover:text-neutral-900 dark:hover:text-white"
            aria-label="Close email dialog"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <p className="text-xs text-neutral-500 dark:text-neutral-400">
          Current email: <span className="font-semibold">{currentEmail}</span>. We will confirm the new address before changing it.
        </p>
        {sentTo ? (
          <>
            <p className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
              Verification email sent to {sentTo}. Open the link in that email, then sync your account here.
            </p>
            <button
              type="button"
              onClick={handleSync}
              disabled={busy}
              className="w-full rounded-xl bg-[#FF8C1A] px-4 py-2.5 text-sm font-bold text-[#171721] disabled:opacity-60"
            >
              {busy ? 'Syncing...' : 'I verified, sync my account'}
            </button>
          </>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <input
              type="email"
              required
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              placeholder="New email address"
              autoComplete="email"
              className={plainInputClass}
            />
            <input
              type="password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              placeholder="Current password (password accounts only)"
              autoComplete="current-password"
              className={plainInputClass}
            />
            {error && (
              <p className="text-xs text-red-500 font-medium flex items-start gap-1.5">
                <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                {error}
              </p>
            )}
            <button
              type="submit"
              disabled={busy}
              className="w-full rounded-xl bg-[#FF8C1A] px-4 py-2.5 text-sm font-bold text-[#171721] disabled:opacity-60"
            >
              {busy ? 'Confirming...' : 'Send verification email'}
            </button>
          </form>
        )}
        {sentTo && error && <p className="text-xs text-red-500 font-medium">{error}</p>}
      </div>
    </div>
  );
}

export const SettingsPage: React.FC<SettingsPageProps> = ({ user, onUserUpdated }) => {

  const [fullName, setFullName] = useState(user.fullName);
  const [academicLevel, setAcademicLevel] = useState(user.academicLevel);
  const [institutionChoice, setInstitutionChoice] = useState(user.institution ? '__current__' : '');
  const [institutionOther, setInstitutionOther] = useState('');
  const [institutions, setInstitutions] = useState<InstitutionDirectoryEntry[]>([]);
  const [phone, setPhone] = useState(user.phone || '');
  const [stateOfOrigin, setStateOfOrigin] = useState(user.stateOfOrigin || '');
  const [localGovernment, setLocalGovernment] = useState(user.localGovernmentArea || '');
  const [faculty, setFaculty] = useState(user.faculty || user.department || '');
  const [geoStates, setGeoStates] = useState<ProfileGeoState[]>([]);

  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [savedError, setSavedError] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoMsg, setPhotoMsg] = useState<string | null>(null);
  const [pwOpen, setPwOpen] = useState(false);
  const [emailOpen, setEmailOpen] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setFullName(user.fullName);
    setAcademicLevel(user.academicLevel);
    setInstitutionChoice(user.institution ? '__current__' : '');
    setInstitutionOther('');
    setPhone(user.phone || '');
    setFaculty(user.faculty || user.department || '');
    setStateOfOrigin(user.stateOfOrigin || '');
    setLocalGovernment(user.localGovernmentArea || '');
  }, [user.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    loadInstitutionDirectory('')
      .then((rows) => setInstitutions(rows))
      .catch(() => setInstitutions([]));
    loadProfileGeo()
      .then((geo) => setGeoStates(geo.states || []))
      .catch(() => setGeoStates([]));
  }, []);

  const institutionOptions = useMemo(() => {
    const options: Array<{ value: string; label: string }> = [];
    if (user.institution) options.push({ value: '__current__', label: user.institution });
    for (const inst of institutions) {
      if (inst.name === user.institution) continue;
      options.push({ value: inst.id, label: inst.name });
    }
    options.push({ value: '__other__', label: 'Other / not listed' });
    return options;
  }, [institutions, user.institution]);

  const currentInstitutionId = institutions.find((inst) => inst.name === user.institution)?.id || '';
  const selectedGeoState = geoStates.find((entry) => entry.state === stateOfOrigin);
  const lgaOptions = useMemo(() => {
    if (!stateOfOrigin) return [] as string[];
    const base = selectedGeoState ? selectedGeoState.lgas : [];
    if (localGovernment && !base.includes(localGovernment)) return [localGovernment, ...base];
    return base;
  }, [selectedGeoState, stateOfOrigin, localGovernment]);

  async function handlePhotoChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const problem = checkPhotoFile(file);
    if (problem) {
      setPhotoMsg(problem);
      return;
    }
    setPhotoBusy(true);
    setPhotoMsg(null);
    try {
      const updated = await saveProfilePhoto(file);
      onUserUpdated(updated);
      setPhotoMsg('Profile photo updated.');
    } catch (err) {
      setPhotoMsg(describeSaveError(err, 'Could not upload your photo.'));
    } finally {
      setPhotoBusy(false);
    }
  }

  async function handleSyncAccount() {
    setSyncing(true);
    setSavedMsg(null);
    setSavedError(false);
    try {
      const updated = await syncAccountDetails();
      onUserUpdated(updated);
      setSavedMsg('Account details synced with Google.');
    } catch (err) {
      setSavedError(true);
      setSavedMsg(describeSaveError(err, 'Could not refresh your account details.'));
    } finally {
      setSyncing(false);
    }
  }

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setSavedMsg(null);
    setSavedError(false);
    try {
      // One request saves the whole card: the name, the level, the institution,
      // the state + LGA, the phone and the faculty. Registration fields are
      // written by the server's own validated registration code.
      const patch: StudentProfilePatch = {
        fullName: fullName.trim(),
        academicLevel: academicLevel || undefined,
        phone: phone.trim() || null,
        faculty: faculty.trim(),
      };
      if (stateOfOrigin && localGovernment
        && (stateOfOrigin !== user.stateOfOrigin || localGovernment !== user.localGovernmentArea)) {
        patch.stateOfOrigin = stateOfOrigin;
        patch.localGovernmentArea = localGovernment;
      }
      if (institutionChoice === '__other__') {
        const request = institutionOther.trim();
        if (request.length >= 4 && request !== user.institution) patch.institutionRequest = request;
      } else if (institutionChoice && institutionChoice !== '__current__' && institutionChoice !== currentInstitutionId) {
        patch.institutionId = institutionChoice;
      }

      const updated = await updateStudentProfile(patch);
      onUserUpdated(updated);
      // The form shows what was actually stored, not what was typed.
      setFullName(updated.fullName);
      setAcademicLevel(updated.academicLevel);
      setInstitutionChoice(updated.institution ? '__current__' : '');
      setInstitutionOther('');
      setPhone(updated.phone || '');
      setFaculty(updated.faculty || '');
      setStateOfOrigin(updated.stateOfOrigin || '');
      setLocalGovernment(updated.localGovernmentArea || '');
      setSavedMsg('Profile saved.');
    } catch (err) {
      setSavedError(true);
      setSavedMsg(describeSaveError(err, 'Unable to save profile.'));
    } finally {
      setSaving(false);
    }
  }

  function handleCancel() {
    setFullName(user.fullName);
    setAcademicLevel(user.academicLevel);
    setInstitutionChoice(user.institution ? '__current__' : '');
    setInstitutionOther('');
    setPhone(user.phone || '');
    setStateOfOrigin(user.stateOfOrigin || '');
    setLocalGovernment(user.localGovernmentArea || '');
    setFaculty(user.faculty || user.department || '');
    setSavedMsg(null);
    setPhotoMsg(null);
  }

  const avatarSrc = user.avatarUrl || defaultAvatar;

  return (
    <div className="space-y-6 w-full max-w-5xl mx-auto">
      {/* Page heading with the Fire Counsel justice ornament */}
      <div className="relative overflow-hidden rounded-b-3xl">
        <div className="absolute -top-10 -right-6 w-[380px] h-[300px] pointer-events-none opacity-90">
          <div className="absolute inset-0 rounded-full border-t-[3px] border-[#FF8C1A]/70 blur-[1px] [transform:rotate(-14deg)]" />
          <div className="absolute inset-4 rounded-full border-t-2 border-[#FF8C1A]/30" />
          <div className="absolute right-2 top-16 w-44 h-32">
            <JusticeSigil />
          </div>
        </div>
        <div className="relative">
          <div className="flex items-stretch gap-3">
            <span className="w-1.5 rounded-full bg-[#FF8C1A] shrink-0" aria-hidden />
            <h1 className="font-display text-3xl sm:text-4xl font-semibold text-neutral-900 dark:text-white">
              Student Profile
            </h1>
          </div>
          <p className="text-sm text-neutral-500 dark:text-neutral-400 mt-2 max-w-md">
            Manage your student information and profile picture.
          </p>
        </div>
      </div>

      {/* Profile summary card */}
      <div className="rounded-3xl border border-[#FF8C1A]/45 bg-white dark:bg-[#0B0C10] shadow-[0_0_44px_rgba(255,140,26,0.12)] p-5 sm:p-6">
        <div className="flex flex-col items-center gap-5 text-center">
          <div className="relative shrink-0 mx-auto">
            <span className="absolute -inset-1.5 rounded-full bg-gradient-to-br from-[#FF8C1A] to-[#b45309]" aria-hidden />
            <img
              src={avatarSrc}
              alt={user.fullName}
              referrerPolicy="no-referrer"
              className={`relative w-28 h-28 rounded-full object-cover bg-neutral-200 dark:bg-[#1a1b20] ${photoBusy ? 'opacity-60' : ''}`}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={photoBusy}
              className="absolute -bottom-1 -right-1 w-11 h-11 rounded-full bg-[#0B0C10] border-2 border-[#FF8C1A] flex items-center justify-center text-white hover:scale-105 transition-transform"
              aria-label="Upload a new profile photo"
            >
              <Camera className="w-5 h-5" />
            </button>
          </div>

          <div className="w-full min-w-0">
            <div className="flex items-center justify-center gap-2.5">
              <h2 className="font-display text-2xl sm:text-3xl font-semibold text-neutral-900 dark:text-white truncate">
                {user.fullName}
              </h2>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="text-[#FF8C1A] hover:scale-110 transition-transform"
                aria-label="Edit your profile photo"
              >
                <Pencil className="w-4.5 h-4.5" />
              </button>
            </div>
            <div className="mt-2.5 space-y-1.5 text-sm text-neutral-700 dark:text-neutral-200">
              <div className="flex items-center justify-center gap-2.5">
                <GraduationCap className="w-4.5 h-4.5 shrink-0 text-[#FF8C1A]" />
                <span>{user.academicLevel || 'Level not set'}</span>
              </div>
              <div className="flex items-center justify-center gap-2.5">
                <Landmark className="w-4.5 h-4.5 shrink-0 text-[#FF8C1A]" />
                <span className="truncate">{user.institution || 'Institution not set'}</span>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={photoBusy}
            className="shrink-0 inline-flex items-center gap-2 rounded-xl border-2 border-[#FF8C1A] px-4 py-2.5 text-sm font-bold text-[#FF8C1A] hover:bg-[#FF8C1A] hover:text-[#171721] transition-colors disabled:opacity-60"
          >
            <ImageIcon className="w-4.5 h-4.5" />
            {photoBusy ? 'Uploading...' : 'Change Photo'}
          </button>
        </div>
        <input
          ref={fileInputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          className="hidden"
          onChange={handlePhotoChange}
        />
        {photoMsg && (
          <p className={`mt-3 text-xs font-medium flex items-center gap-1.5 ${photoMsg.includes('updated') ? 'text-emerald-500' : 'text-red-500'}`}>
            {photoMsg}
          </p>
        )}
      </div>

      <form
        onSubmit={handleSaveProfile}
        className="rounded-3xl border border-[#FF8C1A]/35 bg-white dark:bg-[#0B0C10] p-5 sm:p-7 space-y-5"
      >
        <div className="flex items-center gap-3">
          <span className="w-9 h-9 rounded-xl bg-[#FF8C1A]/15 flex items-center justify-center shrink-0">
            <User className="w-5 h-5 text-[#FF8C1A]" />
          </span>
          <h2 className="font-display text-xl sm:text-2xl font-semibold text-neutral-900 dark:text-white">
            Edit Your Information
          </h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-4">
          <div>
            <label htmlFor="profile-full-name" className={labelClass}>
              Full Name <span className="text-red-500">*</span>
            </label>
            <input
              id="profile-full-name"
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className={plainInputClass}
            />
          </div>

          <div>
            <label htmlFor="profile-academic-level" className={labelClass}>
              Academic Level <span className="text-red-500">*</span>
            </label>
            <select
              id="profile-academic-level"
              value={academicLevel}
              onChange={(e) => setAcademicLevel(e.target.value)}
              className={plainInputClass}
            >
              {!academicLevel && <option value="">Choose your level</option>}
              {ACADEMIC_LEVELS.map((level) => (
                <option key={level} value={level}>{level}</option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2">
            <label htmlFor="profile-institution" className={labelClass}>
              Institution <span className="text-red-500">*</span>
            </label>
            <div className="relative">
              <Landmark className={fieldIconClass} />
              <select
                id="profile-institution"
                value={institutionChoice}
                onChange={(e) => setInstitutionChoice(e.target.value)}
                className={inputClass}
              >
                {!user.institution && <option value="">Choose your institution</option>}
                {institutionOptions.map((option) => (
                  <option key={option.value} value={option.value}>{option.label}</option>
                ))}
              </select>
            </div>
            {institutionChoice === '__other__' && (
              <input
                type="text"
                value={institutionOther}
                onChange={(e) => setInstitutionOther(e.target.value)}
                placeholder="Type your institution's full name"
                className={`${plainInputClass} mt-2`}
                aria-label="Institution not listed"
              />
            )}
          </div>

          <div>
            <label htmlFor="profile-phone" className={labelClass}>Phone Number</label>
            <div className="relative">
              <Phone className={fieldIconClass} />
              <input
                id="profile-phone"
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="e.g. 0803 123 4567"
                className={inputClass}
              />
            </div>
          </div>

          <div>
            <label htmlFor="profile-lga" className={labelClass}>Local Government</label>
            <div className="relative">
              <MapPin className={fieldIconClass} />
              {geoStates.length > 0 ? (
                <select
                  id="profile-lga"
                  value={localGovernment}
                  onChange={(e) => setLocalGovernment(e.target.value)}
                  className={inputClass}
                  disabled={!stateOfOrigin}
                >
                  <option value="">{stateOfOrigin ? 'Choose an LGA' : 'Choose your state of origin first'}</option>
                  {lgaOptions.map((lga) => (
                    <option key={lga} value={lga}>{lga}</option>
                  ))}
                </select>
              ) : (
                <input
                  id="profile-lga"
                  type="text"
                  value={localGovernment}
                  onChange={(e) => setLocalGovernment(e.target.value)}
                  placeholder="Local government area"
                  className={inputClass}
                />
              )}
            </div>
          </div>

          <div>
            <label htmlFor="profile-state" className={labelClass}>State of Origin</label>
            <div className="relative">
              <Feather className={fieldIconClass} />
              {geoStates.length > 0 ? (
                <select
                  id="profile-state"
                  value={stateOfOrigin}
                  onChange={(e) => {
                    setStateOfOrigin(e.target.value);
                    if (e.target.value !== stateOfOrigin) setLocalGovernment('');
                  }}
                  className={inputClass}
                >
                  <option value="">Choose your state</option>
                  {geoStates.map((entry) => (
                    <option key={entry.state} value={entry.state}>{entry.state}</option>
                  ))}
                </select>
              ) : (
                <input
                  id="profile-state"
                  type="text"
                  value={stateOfOrigin}
                  onChange={(e) => setStateOfOrigin(e.target.value)}
                  placeholder="State of origin"
                  className={inputClass}
                />
              )}
            </div>
          </div>

          <div>
            <label htmlFor="profile-faculty" className={labelClass}>Faculty / Department</label>
            <div className="relative">
              <Landmark className={fieldIconClass} />
              <input
                id="profile-faculty"
                type="text"
                value={faculty}
                onChange={(e) => setFaculty(e.target.value)}
                placeholder="e.g. Law"
                className={inputClass}
              />
            </div>
          </div>
        </div>

        <div className="rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-neutral-50 dark:bg-[#111217] px-4 sm:px-5 py-4 flex flex-col sm:flex-row sm:items-center gap-3 sm:justify-between">
          <div className="flex items-center gap-3">
            <span className="w-10 h-10 rounded-xl bg-[#FF8C1A]/15 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5 text-[#FF8C1A]" />
            </span>
            <div>
              <div className="font-display text-base font-semibold text-neutral-900 dark:text-white">Account Security</div>
              <div className="text-xs text-neutral-500 dark:text-neutral-400">Keep your account safe</div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setEmailOpen(true)}
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-neutral-300 dark:border-white/15 px-4 py-2.5 text-sm font-semibold text-neutral-800 dark:text-neutral-200 hover:border-[#FF8C1A] hover:text-[#FF8C1A] transition-colors"
            >
              <User className="w-4 h-4" />
              Change Email
            </button>
            <button
              type="button"
              onClick={handleSyncAccount}
              disabled={syncing}
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-neutral-300 dark:border-white/15 px-4 py-2.5 text-sm font-semibold text-neutral-800 dark:text-neutral-200 hover:border-[#FF8C1A] hover:text-[#FF8C1A] disabled:opacity-60 transition-colors"
            >
              {syncing ? 'Syncing...' : 'Sync Google details'}
            </button>
            <button
              type="button"
              onClick={() => setPwOpen(true)}
              className="inline-flex items-center justify-center gap-2 rounded-xl border-2 border-[#FF8C1A] px-4 py-2.5 text-sm font-bold text-[#FF8C1A] hover:bg-[#FF8C1A] hover:text-[#171721] transition-colors"
            >
              <LockKeyhole className="w-4 h-4" />
              Change Password
            </button>
          </div>
        </div>

        <div className="text-xs text-neutral-500 dark:text-neutral-400">
          Account Email: <span className="font-mono-tabular">{user.email}</span> · Username: @{user.username}
          {user.studentNumber ? <> · Student ID: {user.studentNumber}</> : null}
        </div>

        {savedMsg && (
          <div className={`text-xs font-semibold flex items-center gap-1.5 ${savedError ? 'text-red-500' : 'text-emerald-500'}`}>
            {savedError ? <AlertCircle className="w-3.5 h-3.5" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
            {savedMsg}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 rounded-xl bg-[#FF8C1A] px-6 py-3 text-sm font-bold text-[#171721] disabled:opacity-60"
          >
            <Save className="w-4 h-4" />
            {saving ? 'Saving...' : 'Save Changes'}
          </button>
          <button
            type="button"
            onClick={handleCancel}
            className="inline-flex items-center gap-2 rounded-xl border border-neutral-300 dark:border-white/15 px-6 py-3 text-sm font-semibold text-neutral-800 dark:text-neutral-200"
          >
            <X className="w-4 h-4" />
            Cancel
          </button>
        </div>
      </form>

      {pwOpen && <ChangePasswordDialog onClose={() => setPwOpen(false)} />}
      {emailOpen && (
        <ChangeEmailDialog
          currentEmail={user.email}
          onClose={() => setEmailOpen(false)}
          onSynced={(updated) => {
            onUserUpdated(updated);
            setSavedMsg('Account email updated.');
          }}
        />
      )}
    </div>
  );
};
