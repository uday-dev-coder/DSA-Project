import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Briefcase,
  Compass,
  Eye,
  EyeOff,
  Footprints,
  GraduationCap,
  Lock,
  LogIn,
  MapPin,
  Route,
  Search,
  Shield,
  Star,
  Users
} from 'lucide-react';
import { api } from '../../services/api.js';

export default function LoginPage({
  campusUser,
  onLoginSuccess,
  onContinueAsVisitor,
  onOpenAdminLogin,
  onOpenReviews,
  reviewStats = { totalReviews: 0, averageRating: 0 }
}) {
  const [roleTab, setRoleTab] = useState(
    campusUser?.role === 'faculty' ? 'faculty' : 'student'
  );
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [filterText, setFilterText] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [demoAccounts, setDemoAccounts] = useState({
    students: [],
    faculty: [],
    defaultPasswords: { student: 'student123', faculty: 'faculty123' }
  });

  useEffect(() => {
    api
      .getDemoAccounts()
      .then((res) => setDemoAccounts(res))
      .catch(() => {});
  }, []);

  const defaultPass =
    roleTab === 'faculty'
      ? demoAccounts.defaultPasswords?.faculty || 'faculty123'
      : demoAccounts.defaultPasswords?.student || 'student123';

  const activeList = (roleTab === 'faculty' ? demoAccounts.faculty : demoAccounts.students) || [];
  const filteredAccounts = activeList.filter((acct) => {
    const q = filterText.trim().toLowerCase();
    if (!q) return true;
    return (
      acct.displayName?.toLowerCase().includes(q) ||
      acct.username?.toLowerCase().includes(q) ||
      acct.idNumber?.toLowerCase().includes(q) ||
      acct.department?.toLowerCase().includes(q)
    );
  });

  const handleLogin = async (e, overrideUser = null, overridePass = null) => {
    if (e) e.preventDefault();
    const u = (overrideUser ?? username).trim();
    const p = overridePass ?? password;
    if (!u || !p) {
      setError('Please enter your Campus ID / username and password.');
      return;
    }

    setSubmitting(true);
    setError('');
    try {
      const res = await api.userLogin({
        username: u,
        password: p,
        expectedRole: roleTab
      });
      if (res.token) {
        sessionStorage.setItem('pm_user_token', res.token);
      }
      onLoginSuccess?.(res.user);
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="pm-login-page">
      {/* Left Hero / Campus Info + Direct Visitor Access */}
      <div className="pm-login-brand-pane">
        <div className="pm-login-brand-top">
          <div className="pm-login-logo-row">
            <div className="pm-login-logo-badge">
              <Compass size={26} />
            </div>
            <div>
              <h1>Presidency Maps</h1>
              <p>Presidency University, Bengaluru • Smart Campus Navigation</p>
            </div>
          </div>

          <div className="pm-login-headline">
            <h2>One Portal for Students, Faculty & Campus Visitors</h2>
            <p>
              Sign in with your university Student or Faculty account to sync your daily 10,000-step
              walking tracker and jump straight to your department—or enter immediately as a Visitor.
            </p>
          </div>

          <div className="pm-login-highlights">
            <div className="pm-login-hl-item">
              <Route size={18} />
              <div>
                <strong>Multi-Level Dijkstra Routing</strong>
                <span>Shortest outdoor & indoor routes with multi-path options & crowd relocation.</span>
              </div>
            </div>
            <div className="pm-login-hl-item">
              <Users size={18} />
              <div>
                <strong>661 Faculty Cabins & Floor Plans</strong>
                <span>Interactive floor maps across 22 buildings & 44 configured floors.</span>
              </div>
            </div>
            <div className="pm-login-hl-item">
              <Footprints size={18} />
              <div>
                <strong>Personal 10,000-Step Daily Goal</strong>
                <span>Tracks campus walks and live GPS movement individually per user.</span>
              </div>
            </div>
          </div>
        </div>

        {/* Visitor Direct Access Box (No Login Required) */}
        <div className="pm-login-visitor-card">
          <div className="pm-login-visitor-badge">
            <MapPin size={14} /> 1. Visitor / Guest Access — No Login Required
          </div>
          <p>
            Visiting campus for admissions, events, or a tour? Skip login and use the full navigation
            map directly.
          </p>
          <button
            type="button"
            className="pm-login-visitor-btn"
            onClick={() => onContinueAsVisitor?.()}
          >
            <span>Continue Directly as Visitor</span>
            <ArrowRight size={16} />
          </button>
        </div>
      </div>

      {/* Right Authentication Form + 10 Demo Student / Faculty Accounts */}
      <div className="pm-login-form-pane">
        <div className="pm-login-card">
          <div className="pm-login-card-top">
            <button
              type="button"
              className="pm-login-back-link"
              onClick={() => onContinueAsVisitor?.(false)}
            >
              <ArrowLeft size={15} /> Back to Map
            </button>
            <div style={{ display: 'flex', gap: 6 }}>
              {onOpenReviews && (
                <button
                  type="button"
                  className="pm-login-admin-link"
                  onClick={onOpenReviews}
                >
                  <Star size={14} fill="#f59e0b" color="#f59e0b" />
                  {reviewStats.averageRating > 0 ? ` ${reviewStats.averageRating.toFixed(1)}★` : ' Rate App'}
                </button>
              )}
              <button
                type="button"
                className="pm-login-admin-link"
                onClick={() => onOpenAdminLogin?.()}
              >
                <Shield size={14} /> Admin / Surveyor
              </button>
            </div>
          </div>

          <h3>Sign In to Presidency Maps</h3>
          <p className="pm-login-sub">
            Choose <strong>Faculty</strong> or <strong>Student</strong> login below.
          </p>

          {/* Segmented Role Switch */}
          <div className="pm-login-role-switch" role="tablist" aria-label="Login Account Type">
            <button
              type="button"
              role="tab"
              aria-selected={roleTab === 'student'}
              className={`pm-login-role-btn ${roleTab === 'student' ? 'active' : ''}`}
              onClick={() => {
                setRoleTab('student');
                setError('');
              }}
            >
              <GraduationCap size={17} />
              <span>Student Login</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={roleTab === 'faculty'}
              className={`pm-login-role-btn ${roleTab === 'faculty' ? 'active' : ''}`}
              onClick={() => {
                setRoleTab('faculty');
                setError('');
              }}
            >
              <Briefcase size={17} />
              <span>Faculty Login</span>
            </button>
          </div>

          <form className="pm-login-form" onSubmit={(e) => handleLogin(e)}>
            <div className="pm-login-field">
              <label>{roleTab === 'faculty' ? 'Faculty ID or Username' : 'Student USN or Username'}</label>
              <input
                type="text"
                autoComplete="username"
                placeholder={roleTab === 'faculty' ? 'e.g. faculty1 or PUFAC001' : 'e.g. student1 or 20241MCA001'}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
              />
            </div>

            <div className="pm-login-field">
              <label>Password</label>
              <div className="pm-login-pass-wrap">
                <Lock size={15} className="pm-pass-ico" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  placeholder={`Enter ${roleTab} password`}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
                <button
                  type="button"
                  className="pm-pass-eye"
                  onClick={() => setShowPassword((v) => !v)}
                  title={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </div>
            </div>

            {error && <div className="pm-error-box">{error}</div>}

            <button type="submit" className="pm-login-submit-btn" disabled={submitting}>
              <LogIn size={16} />
              <span>
                {submitting
                  ? 'Authenticating...'
                  : `Sign In as ${roleTab === 'faculty' ? 'Faculty' : 'Student'}`}
              </span>
            </button>
          </form>

          {/* 10 Dummy Accounts Quick-Sign-In List */}
          <div className="pm-login-demo-panel">
            <div className="pm-login-demo-head">
              <strong>
                10 Demo {roleTab === 'faculty' ? 'Faculty' : 'Student'} Accounts
              </strong>
              <span>
                Pass: <code>{defaultPass}</code>
              </span>
            </div>

            <div className="pm-login-demo-filter">
              <Search size={13} />
              <input
                type="text"
                placeholder={`Filter ${roleTab} by name, ID, or department...`}
                value={filterText}
                onChange={(e) => setFilterText(e.target.value)}
              />
            </div>

            <div className="pm-login-demo-list">
              {filteredAccounts.map((acct) => {
                const isCurrent = campusUser?.username === acct.username;
                return (
                  <div key={acct.username} className={`pm-login-demo-row ${isCurrent ? 'current' : ''}`}>
                    <div>
                      <strong>{acct.displayName}</strong>
                      <span>
                        <code>{acct.username}</code> ({acct.idNumber}) • {acct.department}
                      </span>
                    </div>
                    <button
                      type="button"
                      className="pm-btn-secondary pm-btn-sm"
                      disabled={submitting}
                      onClick={() => {
                        setUsername(acct.username);
                        setPassword(defaultPass);
                        handleLogin(null, acct.username, defaultPass);
                      }}
                    >
                      {isCurrent ? 'Signed In' : 'Sign In'}
                    </button>
                  </div>
                );
              })}
              {filteredAccounts.length === 0 && (
                <div className="pm-empty-small">No demo accounts match "{filterText}".</div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
