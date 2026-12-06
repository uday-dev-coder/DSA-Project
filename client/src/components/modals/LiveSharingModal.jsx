import { useState } from 'react';
import { Copy, Radio, Share2, StopCircle, Users, X } from 'lucide-react';
import { api } from '../../services/api.js';
import { formatTimeAgo } from '../../utils/mapConfig.js';

export default function LiveSharingModal({
  isOpen,
  onClose,
  activeShare,
  onStartShare,
  onStopShare,
  watchingShareId,
  sharedPeerLocation,
  onWatchShare,
  onStopWatching,
  userPosition
}) {
  const [ownerName, setOwnerName] = useState('');
  const [durationMinutes, setDurationMinutes] = useState(30);
  const [joinId, setJoinId] = useState('');
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);

  if (!isOpen) return null;

  const handleCreate = async (e) => {
    e.preventDefault();
    setError('');
    try {
      const res = await api.createSharingSession({
        ownerName: ownerName.trim() || 'Campus Student',
        durationMinutes
      });
      onStartShare(res);
    } catch (err) {
      setError(err.message);
    }
  };

  const handleJoin = async (e) => {
    e.preventDefault();
    setError('');
    const id = joinId.trim();
    if (!id) return;
    try {
      await api.getSharingSession(id);
      onWatchShare(id);
    } catch (err) {
      setError(err.message);
    }
  };

  const shareUrl = activeShare
    ? `${window.location.origin}/?share=${activeShare.shareId}`
    : '';

  const handleCopy = () => {
    navigator.clipboard?.writeText(shareUrl || activeShare.shareId);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="pm-modal-backdrop" onClick={onClose}>
      <div className="pm-modal" onClick={(e) => e.stopPropagation()}>
        <div className="pm-modal-header">
          <div className="pm-modal-title">
            <Share2 size={18} /> Consent-Based Live Location Sharing
          </div>
          <button type="button" className="pm-icon-ghost" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <div className="pm-modal-body">
          <p className="pm-modal-intro">
            Location sharing is strictly opt-in, temporary, and scoped to a private session ID. No continuous location history is stored.
          </p>

          {error && <div className="pm-error-box">{error}</div>}

          {/* Share My Location */}
          <div className="pm-card-section">
            <h4><Radio size={15} /> Share My Live GPS</h4>
            {!activeShare ? (
              <form onSubmit={handleCreate} className="pm-form-stack">
                <input
                  type="text"
                  placeholder="Your display name (e.g., Ananya)"
                  value={ownerName}
                  onChange={(e) => setOwnerName(e.target.value)}
                />
                <div className="pm-inline-row">
                  <label>Expires after:</label>
                  <select
                    value={durationMinutes}
                    onChange={(e) => setDurationMinutes(Number(e.target.value))}
                  >
                    <option value={15}>15 minutes</option>
                    <option value={30}>30 minutes</option>
                    <option value={60}>1 hour</option>
                  </select>
                </div>
                {!userPosition && (
                  <small className="pm-hint">
                    Note: Enable GPS tracking (Locate Me) so your live coordinates can be transmitted.
                  </small>
                )}
                <button type="submit" className="pm-btn-primary">
                  Create Temporary Sharing Session
                </button>
              </form>
            ) : (
              <div className="pm-active-share">
                <div className="pm-live-pill">LIVE SHARING ACTIVE</div>
                <div>Session ID: <code>{activeShare.shareId}</code></div>
                <div>Expires: {new Date(activeShare.expiresAt).toLocaleTimeString()}</div>
                <div className="pm-inline-row">
                  <button type="button" className="pm-btn-outline" onClick={handleCopy}>
                    <Copy size={14} /> {copied ? 'Copied Link!' : 'Copy Share Link'}
                  </button>
                  <button type="button" className="pm-btn-danger-sm" onClick={onStopShare}>
                    <StopCircle size={14} /> Stop Sharing Immediately
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* View Another User's Shared Location */}
          <div className="pm-card-section">
            <h4><Users size={15} /> View Shared Campus Location</h4>
            {!watchingShareId ? (
              <form onSubmit={handleJoin} className="pm-inline-row">
                <input
                  type="text"
                  placeholder="Paste share session ID"
                  value={joinId}
                  onChange={(e) => setJoinId(e.target.value)}
                />
                <button type="submit" className="pm-btn-primary">View</button>
              </form>
            ) : (
              <div className="pm-active-share">
                <div>Watching session: <code>{watchingShareId}</code></div>
                {sharedPeerLocation ? (
                  <div>
                    <strong>{sharedPeerLocation.ownerName}</strong> •{' '}
                    <code>
                      {sharedPeerLocation.latitude.toFixed(5)}, {sharedPeerLocation.longitude.toFixed(5)}
                    </code>{' '}
                    • Updated {formatTimeAgo(sharedPeerLocation.updatedAt)}
                  </div>
                ) : (
                  <small>Waiting for peer&apos;s live GPS update...</small>
                )}
                <button type="button" className="pm-btn-outline" onClick={onStopWatching}>
                  Stop Viewing
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
