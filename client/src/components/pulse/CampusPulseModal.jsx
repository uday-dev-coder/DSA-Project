import { useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  DoorOpen,
  Footprints,
  Navigation,
  RefreshCw,
  ShieldCheck,
  Trophy,
  Users,
  X
} from 'lucide-react';
import { api } from '../../services/api.js';
import { formatTimeAgo } from '../../utils/mapConfig.js';

export default function CampusPulseModal({
  isOpen,
  onClose,
  crowdTimeSlot = 'auto',
  userPosition = null,
  selectedLocation = null,
  socketConnected = false,
  onStartFromGate,
  onRouteToLocation
}) {
  const [pulse, setPulse] = useState(null);
  const [loading, setLoading] = useState(false);
  const [checkinMsg, setCheckinMsg] = useState('');
  const [submittingCheckin, setSubmittingCheckin] = useState(false);

  const loadPulse = async () => {
    setLoading(true);
    try {
      const data = await api.getCampusPulse(crowdTimeSlot);
      setPulse(data);
    } catch {
      // Keep previous cached snapshot if offline
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      setCheckinMsg('');
      loadPulse();
    }
  }, [isOpen, crowdTimeSlot]);

  if (!isOpen) return null;

  const handleQuickCheckin = async (statusType) => {
    setSubmittingCheckin(true);
    setCheckinMsg('');
    try {
      const res = await api.submitPulseCheckin({
        locationId: selectedLocation?.locationId || null,
        statusType,
        latitude: userPosition?.latitude ?? null,
        longitude: userPosition?.longitude ?? null,
        notes: selectedLocation
          ? `${statusType} near ${selectedLocation.officialName}`
          : `${statusType} reported from live campus position`
      });
      setCheckinMsg(res.message || 'Check-in logged.');
      await loadPulse();
    } catch (err) {
      setCheckinMsg(err.message);
    } finally {
      setSubmittingCheckin(false);
    }
  };

  return (
    <div className="pm-modal-backdrop" onClick={onClose}>
      <div className="pm-modal pm-modal-wide" onClick={(e) => e.stopPropagation()}>
        <div className="pm-modal-header">
          <div className="pm-modal-title">
            <Activity size={18} color="#1a73e8" /> Live Campus Pulse & Operations Board
          </div>
          <div className="pm-inline-row">
            <span className={`pm-live-pill ${socketConnected ? 'online' : 'offline'}`}>
              <span className="pm-live-dot" />
              {socketConnected ? 'Socket Live' : 'Offline Cache'}
            </span>
            <button type="button" className="pm-btn-sm" onClick={loadPulse} disabled={loading}>
              <RefreshCw size={13} className={loading ? 'spin' : ''} /> Refresh
            </button>
            <button type="button" className="pm-icon-ghost" onClick={onClose} aria-label="Close Campus Pulse">
              <X size={18} />
            </button>
          </div>
        </div>

        <div className="pm-modal-body">
          {!pulse ? (
            <div className="pm-inline-notice">Loading live campus operations snapshot...</div>
          ) : (
            <div className="pm-admin-panel">
              {/* Top Real-Time Campus Metrics */}
              <div className="pm-stat-grid">
                <div className="pm-stat-card">
                  <strong>{pulse.network.openCount}/{pulse.network.totalOutdoorPathways}</strong>
                  <span>Walkways Open Now</span>
                </div>
                <div className={`pm-stat-card ${pulse.network.closedCount > 0 ? 'warn' : ''}`}>
                  <strong>{pulse.network.closedCount}</strong>
                  <span>Closed / Maintenance</span>
                </div>
                <div className="pm-stat-card">
                  <strong>{pulse.crowd.crowdedAreas?.length || 0}</strong>
                  <span>{pulse.crowd.label} Hotspots</span>
                </div>
                <div className="pm-stat-card">
                  <strong>{(pulse.communitySteps?.totalStepsToday || 0).toLocaleString()}</strong>
                  <span>Campus Steps Today ({pulse.communitySteps?.activeWalkersToday || 0} walkers)</span>
                </div>
              </div>

              {/* 1-Tap Field Check-in */}
              <div className="pm-card-section">
                <h4>1-Tap Field Status Check-In</h4>
                <p className="pm-sub-meta">
                  Report live crowd congestion or a blocked walkway{' '}
                  {selectedLocation ? `near ${selectedLocation.officialName}` : 'at your location'} for administrator verification.
                </p>
                <div className="pm-inline-row" style={{ flexWrap: 'wrap', marginTop: 8 }}>
                  <button
                    type="button"
                    className="pm-btn-sm"
                    disabled={submittingCheckin}
                    onClick={() => handleQuickCheckin('Crowded Area')}
                  >
                    <Users size={13} /> Looks Crowded Here
                  </button>
                  <button
                    type="button"
                    className="pm-btn-danger-sm"
                    disabled={submittingCheckin}
                    onClick={() => handleQuickCheckin('Blocked Pathway')}
                  >
                    <AlertTriangle size={13} /> Path Blocked
                  </button>
                  <button
                    type="button"
                    className="pm-btn-sm-primary"
                    disabled={submittingCheckin}
                    onClick={() => handleQuickCheckin('Access Verified')}
                  >
                    <CheckCircle2 size={13} /> Path Clear & Accessible
                  </button>
                </div>
                {checkinMsg && <div className="pm-inline-notice" style={{ marginTop: 8 }}>{checkinMsg}</div>}
              </div>

              <div className="pm-two-col">
                {/* Gate & Entry Advisor */}
                <div className="pm-card-section">
                  <h4><DoorOpen size={14} /> Campus Gates & Entry Guide</h4>
                  {pulse.gates.map((gate) => (
                    <div key={gate.locationId} className="pm-list-row">
                      <div>
                        <strong>{gate.officialName}</strong>
                        <div className="pm-sub-meta">{gate.description}</div>
                      </div>
                      <div className="pm-inline-row">
                        <button
                          type="button"
                          className="pm-btn-sm"
                          onClick={() => {
                            onStartFromGate?.(gate.locationId);
                            onClose();
                          }}
                        >
                          Start Here
                        </button>
                        <button
                          type="button"
                          className="pm-btn-sm-primary"
                          onClick={() => {
                            onRouteToLocation?.(gate);
                            onClose();
                          }}
                        >
                          <Navigation size={12} /> Go
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Today's Campus Walking Leaderboard */}
                <div className="pm-card-section">
                  <h4><Trophy size={14} /> Today&apos;s Campus Step Leaders ({pulse.dateKey})</h4>
                  {pulse.communitySteps?.leaderboard?.length === 0 ? (
                    <small>No student/faculty walks logged today yet.</small>
                  ) : (
                    pulse.communitySteps.leaderboard.map((entry) => (
                      <div key={`${entry.rank}-${entry.displayName}`} className="pm-list-row">
                        <div>
                          <strong>#{entry.rank} {entry.displayName}</strong>{' '}
                          <span className="pm-sub-badge">{entry.role}</span>
                          <div className="pm-sub-meta">{entry.department || 'Campus Member'}</div>
                        </div>
                        <div className="pm-inline-row">
                          <Footprints size={13} color="#1a73e8" />
                          <b>{entry.steps.toLocaleString()}</b>
                          {entry.goalReached && <ShieldCheck size={14} color="#16a34a" title="10k Goal Reached" />}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>

              {/* Active Network Alerts & Recent Reports */}
              {(pulse.network.alerts.length > 0 || pulse.recentReports.length > 0) && (
                <div className="pm-card-section">
                  <h4>Active Closures & Recent Field Alerts ({pulse.pendingReportCount} pending review)</h4>
                  {pulse.network.alerts.map((al) => (
                    <div key={al.edgeId} className="pm-list-row">
                      <span>Pathway <strong>{al.edgeId}</strong> ({al.fromNode} ↔ {al.toNode})</span>
                      <span className="pm-sub-badge">{al.status}</span>
                    </div>
                  ))}
                  {pulse.recentReports.map((rep) => (
                    <div key={rep.reportId} className="pm-list-row">
                      <span><strong>{rep.reportType}</strong> {rep.targetLocationId ? `• ${rep.targetLocationId}` : ''}</span>
                      <small>{rep.status} • {formatTimeAgo(new Date(rep.createdAt).getTime())}</small>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
