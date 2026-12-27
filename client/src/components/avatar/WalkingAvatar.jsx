import { useEffect, useState } from 'react';
import { Sparkles, X } from 'lucide-react';

const ROLE_PALETTE = {
  visitor: {
    shirt: '#16a34a',
    pants: '#1e293b',
    pack: '#f59e0b',
    hair: '#3b2f2f',
    skin: '#f3c6a5',
    glasses: false,
    title: 'Visitor Explorer'
  },
  student: {
    shirt: '#1a73e8',
    pants: '#0f172a',
    pack: '#0ea5e9',
    hair: '#1e1b18',
    skin: '#f1c29b',
    glasses: false,
    title: 'Campus Student'
  },
  faculty: {
    shirt: '#7c3aed',
    pants: '#1e293b',
    pack: '#64748b',
    hair: '#2d2a2e',
    skin: '#ecc098',
    glasses: true,
    title: 'Faculty Mentor'
  }
};

export default function WalkingAvatar({
  campusUser = null,
  stepSummary = null,
  activeRoute = null,
  isLoginPage = false
}) {
  const [visible, setVisible] = useState(true);
  const [paused, setPaused] = useState(false);
  const [posX, setPosX] = useState(14); // percentage across viewport [4 .. 88]
  const [dir, setDir] = useState(1); // 1 = right, -1 = left
  const [tipIdx, setTipIdx] = useState(0);
  const [showBubble, setShowBubble] = useState(true);

  const role = campusUser?.role === 'faculty' ? 'faculty' : campusUser?.role === 'student' ? 'student' : 'visitor';
  const theme = ROLE_PALETTE[role];

  const tips = [
    campusUser
      ? `Hi ${campusUser.displayName.split(' ')[0]}! ${(stepSummary?.steps || 0).toLocaleString()} / ${(stepSummary?.targetSteps || 10000).toLocaleString()} steps today`
      : 'Exploring Presidency University? No login needed!',
    activeRoute
      ? `Walking route: ${Math.round(activeRoute.totalDistanceMeters || 0)} m (~${activeRoute.estimatedMinutes || 1} min)`
      : isLoginPage
        ? 'Pick Student, Faculty, or jump straight in as Visitor!'
        : 'Goal: 10,000 steps/day • Log walks in Route tab!',
    'Ask Campus AI for crowd-free paths & faculty cabins!'
  ];

  // Smooth horizontal pacing across bottom of the website
  useEffect(() => {
    if (!visible || paused) return;
    const interval = setInterval(() => {
      setPosX((prev) => {
        const next = prev + dir * 0.42;
        if (next >= 86) {
          setDir(-1);
          return 86;
        }
        if (next <= 4) {
          setDir(1);
          return 4;
        }
        return next;
      });
    }, 60);
    return () => clearInterval(interval);
  }, [dir, paused, visible]);

  // Cycle friendly contextual tips cleanly
  useEffect(() => {
    if (!visible) return;
    const t = setInterval(() => {
      setTipIdx((i) => (i + 1) % 3);
    }, 6500);
    return () => clearInterval(t);
  }, [visible]);

  if (!visible) {
    return (
      <button
        type="button"
        className="pm-avatar-restore-btn"
        onClick={() => setVisible(true)}
        title="Show walking campus buddy"
      >
        <Sparkles size={13} /> Show Buddy
      </button>
    );
  }

  return (
    <div className="pm-avatar-lane" aria-live="off">
      <div
        className={`pm-avatar-walker ${paused ? 'paused' : ''}`}
        style={{ left: `${posX}%` }}
      >
        {showBubble && (
          <div className="pm-avatar-bubble">
            <span>{tips[tipIdx % tips.length]}</span>
            <button
              type="button"
              className="pm-avatar-close"
              onClick={() => setVisible(false)}
              title="Hide walking avatar"
              aria-label="Hide walking avatar"
            >
              <X size={11} />
            </button>
          </div>
        )}

        <button
          type="button"
          className="pm-avatar-char-btn"
          onClick={() => {
            setPaused((p) => !p);
            setShowBubble(true);
            setTipIdx((i) => (i + 1) % tips.length);
          }}
          title={`${theme.title} — click to pause/wave`}
          aria-label="Interactive walking Bitmoji campus buddy"
        >
          <svg
            viewBox="0 0 64 76"
            width="52"
            height="62"
            className="pm-bitmoji-svg"
            style={{ transform: `scaleX(${dir})` }}
          >
            {/* Ground shadow */}
            <ellipse cx="32" cy="72" rx="14" ry="3.5" fill="rgba(15, 23, 42, 0.22)" />

            {/* Back Arm */}
            <g className="pm-arm-back">
              <rect x="27" y="34" width="6" height="16" rx="3" fill={theme.shirt} opacity="0.88" />
              <circle cx="30" cy="51" r="3" fill={theme.skin} />
            </g>

            {/* Back Leg */}
            <g className="pm-leg-back">
              <rect x="27" y="49" width="6.5" height="17" rx="3" fill={theme.pants} opacity="0.85" />
              <rect x="27" y="64" width="10" height="5" rx="2.5" fill="#ffffff" stroke="#334155" strokeWidth="1" />
            </g>

            {/* Backpack / Satchel */}
            <rect x="17" y="32" width="9" height="16" rx="4" fill={theme.pack} />

            {/* Torso */}
            <rect x="23" y="31" width="16" height="20" rx="6" fill={theme.shirt} />
            {/* Collar / ID Lanyard accent */}
            <path d="M29 31 L32 37 L35 31" stroke="#ffffff" strokeWidth="1.6" fill="none" />

            {/* Front Leg */}
            <g className="pm-leg-front">
              <rect x="30" y="49" width="6.5" height="17" rx="3" fill={theme.pants} />
              <rect x="30" y="64" width="10" height="5" rx="2.5" fill="#ffffff" stroke="#334155" strokeWidth="1" />
            </g>

            {/* Front Arm */}
            <g className="pm-arm-front">
              <rect x="31" y="34" width="6" height="16" rx="3" fill={theme.shirt} />
              <circle cx="34" cy="51" r="3" fill={theme.skin} />
            </g>

            {/* Bitmoji-style expressive head */}
            <g className="pm-head-bob">
              <circle cx="32" cy="18" r="13" fill={theme.skin} />
              {/* Hair */}
              <path
                d="M19 16 C19 6, 45 5, 45 16 C42 11, 24 11, 19 16 Z"
                fill={theme.hair}
              />
              {/* Expressive Eyes */}
              <circle cx="30" cy="18" r="1.8" fill="#0f172a" />
              <circle cx="37.5" cy="18" r="1.8" fill="#0f172a" />
              <circle cx="30.6" cy="17.3" r="0.6" fill="#ffffff" />
              <circle cx="38.1" cy="17.3" r="0.6" fill="#ffffff" />
              {/* Rosy cheek + happy smile */}
              <circle cx="27" cy="21" r="2" fill="#fda4af" opacity="0.55" />
              <path d="M30 22.5 Q34 25.5 38 22.5" stroke="#7c2d12" strokeWidth="1.6" strokeLinecap="round" fill="none" />
              {theme.glasses && (
                <g stroke="#0f172a" strokeWidth="1.2" fill="none">
                  <rect x="27" y="15.2" width="5.5" height="4.8" rx="1.2" />
                  <rect x="34.5" y="15.2" width="5.5" height="4.8" rx="1.2" />
                  <line x1="32.5" y1="17.5" x2="34.5" y2="17.5" />
                </g>
              )}
            </g>
          </svg>
        </button>
      </div>
    </div>
  );
}
