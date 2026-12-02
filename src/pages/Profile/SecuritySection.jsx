import { useState } from "react";
import {
  LockKeyhole,
  Eye,
  EyeOff,
  ShieldCheck,
  CheckCircle2,
  AlertCircle,
  Loader2,
} from "lucide-react";

/**
 * ==============================================================================
 * SecuritySection Component
 * ==============================================================================
 * Allows any authenticated user (student, coordinator, or admin) to change
 * their account password from their Profile page after verifying their current
 * password.
 */
export default function SecuritySection({ onChangePassword, embedded = false }) {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [successMsg, setSuccessMsg] = useState("");

  const isMinLength = newPassword.length >= 8;
  const isDifferent = Boolean(currentPassword && newPassword && newPassword !== currentPassword);
  const isMatching = Boolean(newPassword && newPassword === confirmPassword);
  const canSubmit = Boolean(currentPassword) && isMinLength && isDifferent && isMatching && !submitting;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg("");
    setSuccessMsg("");

    if (!currentPassword) {
      setErrorMsg("Please enter your current password.");
      return;
    }
    if (!isMinLength) {
      setErrorMsg("New password must be at least 8 characters long.");
      return;
    }
    if (!isDifferent) {
      setErrorMsg("New password must be different from your current password.");
      return;
    }
    if (!isMatching) {
      setErrorMsg("New password and confirmation do not match.");
      return;
    }

    try {
      setSubmitting(true);
      await onChangePassword(newPassword, currentPassword);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setSuccessMsg("Password updated successfully. Use your new password on next sign-in.");
    } catch (err) {
      setErrorMsg(err?.message || "Failed to update password. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  const body = (
    <>
      {!embedded && (
        <div className="flex items-center gap-2.5 pb-2 border-b border-gray-100">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-100 text-amber-800 shadow-inner">
            <LockKeyhole size={18} />
          </div>
          <div>
            <h3 className="font-extrabold text-base text-emerald-950">
              Account Security &amp; Password
            </h3>
            <p className="text-xs text-gray-500">
              Update your sign-in password anytime. Requires your current password.
            </p>
          </div>
        </div>
      )}

      {errorMsg && (
        <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-700">
          <AlertCircle size={15} className="shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {successMsg && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-semibold text-emerald-800">
          <CheckCircle2 size={15} className="shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {/* Current Password */}
          <div>
            <label className="block text-xs font-bold text-gray-700 mb-1">
              Current Password
            </label>
            <div className="relative">
              <input
                type={showCurrent ? "text" : "password"}
                value={currentPassword}
                onChange={(e) => {
                  setCurrentPassword(e.target.value);
                  if (errorMsg) setErrorMsg("");
                  if (successMsg) setSuccessMsg("");
                }}
                placeholder="Enter current password"
                autoComplete="current-password"
                className="w-full rounded-xl border border-gray-200 bg-gray-50/50 px-3.5 py-2.5 pr-10 text-xs font-semibold text-gray-900 transition focus:border-emerald-600 focus:bg-white focus:outline-none focus:ring-1 focus:ring-emerald-600"
              />
              <button
                type="button"
                onClick={() => setShowCurrent((v) => !v)}
                aria-label={showCurrent ? "Hide current password" : "Show current password"}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
              >
                {showCurrent ? <EyeOff size={15} /> : <Eye size={15} />}
              </button>
            </div>
          </div>

          {/* New Password */}
          <div>
            <label className="block text-xs font-bold text-gray-700 mb-1">
              New Password
            </label>
            <div className="relative">
              <input
                type={showNew ? "text" : "password"}
                value={newPassword}
                onChange={(e) => {
                  setNewPassword(e.target.value);
                  if (errorMsg) setErrorMsg("");
                  if (successMsg) setSuccessMsg("");
                }}
                placeholder="Minimum 8 characters"
                autoComplete="new-password"
                className="w-full rounded-xl border border-gray-200 bg-gray-50/50 px-3.5 py-2.5 pr-10 text-xs font-semibold text-gray-900 transition focus:border-emerald-600 focus:bg-white focus:outline-none focus:ring-1 focus:ring-emerald-600"
              />
              <button
                type="button"
                onClick={() => setShowNew((v) => !v)}
                aria-label={showNew ? "Hide new password" : "Show new password"}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
              >
                {showNew ? <EyeOff size={15} /> : <Eye size={15} />}
              </button>
            </div>
          </div>

          {/* Confirm New Password */}
          <div>
            <label className="block text-xs font-bold text-gray-700 mb-1">
              Confirm New Password
            </label>
            <input
              type={showNew ? "text" : "password"}
              value={confirmPassword}
              onChange={(e) => {
                setConfirmPassword(e.target.value);
                if (errorMsg) setErrorMsg("");
                if (successMsg) setSuccessMsg("");
              }}
              placeholder="Repeat new password"
              autoComplete="new-password"
              className="w-full rounded-xl border border-gray-200 bg-gray-50/50 px-3.5 py-2.5 text-xs font-semibold text-gray-900 transition focus:border-emerald-600 focus:bg-white focus:outline-none focus:ring-1 focus:ring-emerald-600"
            />
          </div>
        </div>

        {/* Checklist & Submit */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl bg-gray-50 px-4 py-3 border border-gray-100">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px]">
            <span className={`inline-flex items-center gap-1.5 font-semibold ${isMinLength ? "text-emerald-700" : "text-gray-500"}`}>
              <ShieldCheck size={13} className={isMinLength ? "text-emerald-600" : "text-gray-400"} />
              8+ characters
            </span>
            <span className={`inline-flex items-center gap-1.5 font-semibold ${isMatching ? "text-emerald-700" : "text-gray-500"}`}>
              <ShieldCheck size={13} className={isMatching ? "text-emerald-600" : "text-gray-400"} />
              Passwords match
            </span>
            <span className={`inline-flex items-center gap-1.5 font-semibold ${isDifferent ? "text-emerald-700" : "text-gray-500"}`}>
              <ShieldCheck size={13} className={isDifferent ? "text-emerald-600" : "text-gray-400"} />
              Different from current
            </span>
          </div>

          <button
            type="submit"
            disabled={!canSubmit}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-700 px-5 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-emerald-800 transition active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed shrink-0"
          >
            {submitting ? (
              <>
                <Loader2 size={14} className="animate-spin" />
                <span>Updating Password...</span>
              </>
            ) : (
              <>
                <LockKeyhole size={14} />
                <span>Update Password</span>
              </>
            )}
          </button>
        </div>
      </form>
    </>
  );

  if (embedded) return body;
  return (
    <div className="rounded-3xl bg-white p-6 shadow-sm ring-1 ring-gray-100 sm:p-7 space-y-5">
      {body}
    </div>
  );
}
