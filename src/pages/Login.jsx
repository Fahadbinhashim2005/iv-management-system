import { AtSign, LockKeyhole, GraduationCap, ShieldCheck, Crown, Eye, EyeOff, AlertCircle, CheckCircle2, Clock, HelpCircle, X } from "lucide-react";
import { useState, useEffect } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { api } from "../services/api";
import { validateUsername, USERNAME_RULES } from "../../shared/username";

function Login() {
    const navigate = useNavigate();
    const [searchParams] = useSearchParams();
    const { login, logout, user, profile, loading } = useAuth();

    const [selectedRole, setSelectedRole] = useState(
        () => localStorage.getItem("iv_saved_role") || "Student"
    );
    const [showPassword, setShowPassword] = useState(false);
    const [username, setUsername] = useState(
        () => localStorage.getItem("iv_saved_username") || ""
    );
    const [password, setPassword] = useState("");
    const [submitting, setSubmitting] = useState(false);
    const [statusBanner, setStatusBanner] = useState(null);
    const [showHelpModal, setShowHelpModal] = useState(false);

    useEffect(() => {
        if (!showHelpModal) return;
        const onKeyDown = (e) => {
            if (e.key === "Escape") setShowHelpModal(false);
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [showHelpModal]);

    // If user is already signed in, skip login screen on reload / direct visit
    useEffect(() => {
        if (loading || !user || !profile?.role || profile.is_active === false) return;
        const returnTo = searchParams.get("returnTo");
        const safeReturnTo =
            returnTo && returnTo.startsWith("/") && !returnTo.startsWith("//")
                ? returnTo
                : null;
        const role = String(profile.role).toLowerCase();
        navigate(safeReturnTo || `/${role}/dashboard`, { replace: true });
    }, [loading, user, profile, navigate, searchParams]); // { type: 'success' | 'pending' | 'error', message: string }

    const handleSubmit = async (e) => {
        if (e) e.preventDefault();
        setStatusBanner(null);

        if (!username.trim() || !password) {
            setStatusBanner({
                type: 'error',
                message: "Please enter both your username and password.",
            });
            return;
        }

        const usernameCheck = validateUsername(username);
        if (!usernameCheck.valid) {
            setStatusBanner({
                type: 'error',
                message: usernameCheck.error,
            });
            return;
        }
        const cleanUsername = usernameCheck.normalized;

        try {
            setSubmitting(true);

            // Step 1: Check status or register first-time access request
            const checkRes = await api.signInOrRequest(cleanUsername, password, selectedRole);

            if (checkRes.status === 'request_created') {
                // First-time typing! Access request was dispatched to Admin
                setStatusBanner({
                    type: 'success',
                    message: `Access Request Submitted! Since this is your first time signing in, a request has been sent to the Admin. As soon as the Admin approves your account, you can log in right here with this password to view your dashboard.`,
                });
                setPassword("");
                setSubmitting(false);
                return;
            }

            if (checkRes.status === 'pending') {
                setStatusBanner({
                    type: 'pending',
                    message: "Your access request is currently pending Admin approval. You will be able to log in as soon as the administrator approves your request.",
                });
                setSubmitting(false);
                return;
            }

            if (checkRes.status === 'rejected') {
                setStatusBanner({
                    type: 'error',
                    message: "Your access request was declined by the administrator. Please contact your department office.",
                });
                setSubmitting(false);
                return;
            }

            if (checkRes.status === 'inactive') {
                setStatusBanner({
                    type: 'error',
                    message: "Your account has been deactivated. Please contact your administrator.",
                });
                setSubmitting(false);
                return;
            }

            if (checkRes.status === 'wrong_password') {
                setStatusBanner({
                    type: 'error',
                    message: "Incorrect password for an existing account. Please double-check your password and try again.",
                });
                setSubmitting(false);
                return;
            }

            // Step 2: Account is approved! Authenticate with username
            const { profile } = await login(cleanUsername, password, checkRes);

            const userRole = (profile?.role || "").toLowerCase();
            const chosenTab = selectedRole.toLowerCase();

            if (userRole !== chosenTab && userRole !== 'admin') {
                await logout();
                setStatusBanner({
                    type: 'error',
                    message: `This account is authorized as '${profile?.role}'. Please switch to the ${profile?.role} tab to continue.`,
                });
                setSubmitting(false);
                return;
            }

            // Successfully approved and verified — save convenience username/role for next login
            localStorage.setItem("iv_saved_username", cleanUsername);
            localStorage.removeItem("iv_saved_email");
            localStorage.setItem("iv_saved_role", selectedRole);

            const returnTo = searchParams.get("returnTo");
            const safeReturnTo =
                returnTo && returnTo.startsWith("/") && !returnTo.startsWith("//")
                    ? returnTo
                    : null;
            navigate(safeReturnTo || `/${userRole}/dashboard`, { replace: true });
        } catch (err) {
            console.error("Login/Request error:", err);
            const errText = err.message || "Invalid credentials or unauthorized login.";
            
            if (errText.includes("pending Admin approval")) {
                setStatusBanner({
                    type: 'pending',
                    message: "Your access request is currently pending Admin approval. You will be able to log in once approved.",
                });
            } else {
                setStatusBanner({
                    type: 'error',
                    message: errText,
                });
            }
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <main className="login-page">
            <img src="/images/login-overlay.png" alt="" className="login-overlay" aria-hidden="true"/>
            <div 
                className="brand-logo" 
                style={{ cursor: "pointer" }}
                onClick={() => navigate("/")}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => { if (e.key === 'Enter') navigate('/'); }}
            >
                <h1>IV Connect</h1>
                <p>Industrial Visit Management System</p>
            </div>
            <section className="login-branding">
                <div className="brand-content">
                    <h2>Every Journey Begins With Connection...</h2>
                    <p>Plan, manage and experience industrial visits seamlessly with IV Connect...</p>
                </div>
                <div className="brand-features">
                    <div className="feature-item">
                        <span>📍</span>
                        <p>Smart Visit Planning </p>
                    </div>
                    <div className="feature-item">
                        <span>🚌</span>
                        <p>Travel Coordination</p>
                    </div>
                    <div className="feature-item">
                        <span>📋</span>
                        <p>Digital Attendance</p>
                    </div>
                    <div className="feature-item">
                        <span>🤝</span>
                        <p>Seamless Collaboration</p>
                    </div>
                </div>
            </section>

            <section className="login-section">
                <div className="login-card">
                    <div className="login-header">
                        <h2>Sign In</h2>
                        <p>Access your IV dashboard</p>
                    </div>

                    {/* Role tabs */}
                    <div className="role-selector" role="group" aria-label="Select portal role">
                        <button
                            type="button"
                            aria-pressed={selectedRole === "Student"}
                            className={`role-option ${selectedRole === "Student" ? "active" : ""}`}
                            onClick={() => { setSelectedRole("Student"); setStatusBanner(null); }}
                        >
                            <GraduationCap size={20} />
                            <span>Student</span>
                        </button>

                        <button
                            type="button"
                            aria-pressed={selectedRole === "Coordinator"}
                            className={`role-option ${selectedRole === "Coordinator" ? "active" : ""}`}
                            onClick={() => { setSelectedRole("Coordinator"); setStatusBanner(null); }}
                        >
                            <ShieldCheck size={20} />
                            <span>Coordinator</span>
                        </button>

                        <button
                            type="button"
                            aria-pressed={selectedRole === "Admin"}
                            className={`role-option ${selectedRole === "Admin" ? "active" : ""}`}
                            onClick={() => { setSelectedRole("Admin"); setStatusBanner(null); }}
                        >
                            <Crown size={20} />
                            <span>Admin</span>
                        </button>
                    </div>

                    {/* Status Feedback Banner */}
                    {statusBanner && (
                        <div className={`flex items-start gap-2.5 rounded-2xl p-3.5 text-xs font-semibold mb-4 border ${
                            statusBanner.type === 'success'
                                ? 'bg-emerald-50 text-emerald-900 border-emerald-300'
                                : statusBanner.type === 'pending'
                                ? 'bg-amber-50 text-amber-900 border-amber-300'
                                : 'bg-red-50 text-red-800 border-red-200'
                        }`}>
                            {statusBanner.type === 'success' ? (
                                <CheckCircle2 size={18} className="text-emerald-700 shrink-0 mt-0.5" />
                            ) : statusBanner.type === 'pending' ? (
                                <Clock size={18} className="text-amber-700 shrink-0 mt-0.5" />
                            ) : (
                                <AlertCircle size={18} className="text-red-700 shrink-0 mt-0.5" />
                            )}
                            <div className="flex-1 leading-relaxed">
                                {statusBanner.message}
                            </div>
                        </div>
                    )}

                    <form className="login-form" onSubmit={handleSubmit}>
                        <div className="form-group">
                            <AtSign className="input-icon" size={19} strokeWidth={1.7} />
                            <input 
                                type="text"
                                id="username"
                                name="username"
                                required
                                value={username}
                                onChange={(e) => setUsername(e.target.value)}
                                placeholder="Username (e.g. a-man-govind)"
                                autoComplete="username"
                                autoCapitalize="none"
                                spellCheck={false}
                            />
                        </div>
                        <div className="form-group">
                            <LockKeyhole className="input-icon" size={19} strokeWidth={1.7} />
                            <input 
                                type={showPassword ? "text" : "password"}
                                name="password" 
                                id="password" 
                                required
                                value={password}
                                onChange={(e) => setPassword(e.target.value)}
                                placeholder="Password" 
                                autoComplete="current-password"
                            />
                            <button
                                type="button"
                                className="password-toggle"
                                onClick={() => setShowPassword(!showPassword)}
                                aria-label={showPassword ? "Hide password" : "Show password"}
                            >
                                {showPassword ? (<EyeOff size={22} strokeWidth={1.7} />) : (<Eye size={22} strokeWidth={1.7} />)}
                            </button>
                        </div>
                        <div className="login-options">
                            <label className="remember-me">
                                <input 
                                    type="checkbox" 
                                    name="rememberMe" 
                                />
                                Remember Me
                            </label>
                            <button
                                type="button"
                                className="forgot-password"
                                onClick={() => setShowHelpModal(true)}
                            >
                                Help & Support
                            </button>
                        </div>

                        <button
                            type="submit"
                            disabled={submitting}
                            className="login-button disabled:opacity-70 disabled:cursor-not-allowed"
                        >
                            {submitting ? "Checking Authorization..." : "Sign In"}  
                        </button>
                    </form>

                    <div className="login-divider">
                        <span></span>
                        <p>Instant Self-Request & Admin Approval</p>
                        <span></span>
                    </div>

                    <div className="login-landscape">
                        <img
                            src="/images/login-svg.png"
                            alt="Kerala landscape with palm trees, road and tourist bus"
                        />
                    </div>
                </div>
            </section>

            {showHelpModal && (
                <div
                    className="fixed inset-0 z-[70] flex items-center justify-center bg-black/55 backdrop-blur-xs p-4"
                    role="dialog"
                    aria-modal="true"
                    aria-label="Sign In Help & Support"
                    onClick={() => setShowHelpModal(false)}
                >
                    <div
                        className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl border border-gray-100 space-y-4 text-left"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="flex items-start justify-between gap-3 border-b border-gray-100 pb-3">
                            <div className="flex items-center gap-2.5">
                                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-emerald-800">
                                    <HelpCircle size={18} />
                                </div>
                                <div>
                                    <h3 className="text-base font-extrabold text-emerald-950">Help &amp; Support</h3>
                                    <p className="text-[11px] text-gray-500">First-time access &amp; username rules</p>
                                </div>
                            </div>
                            <button
                                type="button"
                                aria-label="Close help modal"
                                onClick={() => setShowHelpModal(false)}
                                className="rounded-full p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-700"
                            >
                                <X size={18} />
                            </button>
                        </div>

                        <div className="space-y-3 text-xs text-gray-600 leading-relaxed">
                            <div className="rounded-2xl bg-emerald-50/70 border border-emerald-200/70 p-3.5 text-emerald-950">
                                <p className="font-bold text-emerald-900 mb-1">Instant Self-Request &amp; Admin Approval</p>
                                <p className="text-[11px]">
                                    First time here? Choose a valid username and password above and click <strong>Sign In</strong>. An access request will be sent to the administrator. Once approved, sign in with the same credentials.
                                </p>
                            </div>

                            <div className="rounded-2xl bg-gray-50 border border-gray-200/80 p-3.5 space-y-1.5">
                                <p className="font-bold text-gray-900">Username Rules</p>
                                <ul className="list-disc pl-4 space-y-1 text-[11px] text-gray-600">
                                    {USERNAME_RULES.map((rule) => (
                                        <li key={rule}>{rule}</li>
                                    ))}
                                </ul>
                                <p className="text-[10px] text-gray-400 pt-1">
                                    Example: <span className="font-mono font-semibold text-emerald-800">a-man-govind</span>
                                </p>
                            </div>

                            <p className="text-[11px] text-gray-500">
                                For password resets or account issues, please contact your department administrator.
                            </p>
                        </div>

                        <button
                            type="button"
                            onClick={() => setShowHelpModal(false)}
                            className="w-full rounded-xl bg-emerald-800 py-2.5 text-xs font-bold text-white shadow-xs hover:bg-emerald-900 transition"
                        >
                            Got it
                        </button>
                    </div>
                </div>
            )}
        </main>
    );
}

export default Login;
