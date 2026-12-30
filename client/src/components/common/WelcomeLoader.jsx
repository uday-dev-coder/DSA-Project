export default function WelcomeLoader({ isExiting = false, isReady = false, onSkip }) {
  return (
    <div
      className={`pm-welcome-loader ${isExiting ? 'exiting' : ''}`}
      role="status"
      aria-live="polite"
      aria-label="Welcome to Presidency University"
    >
      <div className="pm-welcome-card">
        <div className="pm-welcome-logo-stage">
          <span className="pm-welcome-ring pm-welcome-ring-outer" aria-hidden="true" />
          <span className="pm-welcome-ring pm-welcome-ring-inner" aria-hidden="true" />
          <div className="pm-welcome-logo-wrap">
            <img
              src="/presidency-logo.png"
              alt="Presidency University Official Emblem"
              className="pm-welcome-logo"
              loading="eager"
              decoding="sync"
            />
          </div>
        </div>

        <h1 className="pm-welcome-title">Welcome to Presidency</h1>
        <p className="pm-welcome-subtitle">
          Presidency University, Bengaluru &bull; Smart Campus Navigation
        </p>

        <div className="pm-welcome-progress" aria-hidden="true">
          <span className={`pm-welcome-progress-bar ${isReady ? 'ready' : ''}`} />
        </div>

        <p className="pm-welcome-status">
          {isReady ? 'Campus map ready — launching Presidency Maps...' : 'Loading campus buildings, walkways & live map...'}
        </p>

        {onSkip && (
          <button type="button" className="pm-welcome-skip" onClick={onSkip}>
            Enter Campus Map &rarr;
          </button>
        )}
      </div>
    </div>
  );
}
