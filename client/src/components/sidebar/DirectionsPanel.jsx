import { useState } from 'react';
import {
  Accessibility,
  ArrowRightLeft,
  ChevronDown,
  ChevronUp,
  Clock,
  Footprints,
  Layers,
  Navigation,
  Pause,
  Play,
  Plus,
  Route,
  SlidersHorizontal,
  Trash2,
  Users,
  X
} from 'lucide-react';
import { formatDistance } from '../../utils/mapConfig.js';

export default function DirectionsPanel({
  mappedLocations,
  startMode,
  setStartMode,
  manualStartId,
  setManualStartId,
  destinationId,
  setDestinationId,
  waypoints = [],
  onAddWaypoint,
  onUpdateWaypoint,
  onRemoveWaypoint,
  indoorTargetLabel,
  onClearIndoorTarget,
  onOpenIndoorRoute,
  preferences,
  setPreferences,
  crowdTimeSlot = 'auto',
  onChangeCrowdTimeSlot,
  crowdAdvisory = null,
  showCrowdOverlay = true,
  onToggleCrowdOverlay,
  onRelocateAvoidCrowds,
  onSelectRouteOption,
  onLogRouteWalk,
  userPosition,
  gpsStatus,
  poorAccuracy,
  offCampusInfo = null,
  activeRoute,
  routeError,
  calculating,
  onCalculateRoute,
  onStartNavigation,
  isPreviewing = false,
  onTogglePreview,
  onClearRoute,
  onRequestGps,
  onFallbackToManualStart
}) {
  const [showOptions, setShowOptions] = useState(false);

  const togglePref = (key) => {
    setPreferences((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const activePrefsCount = [
    preferences.avoidStairs,
    preferences.preferRamps,
    preferences.wheelchairOnly,
    preferences.avoidCrowds
  ].filter(Boolean).length;

  return (
    <div className="pm-directions-panel">
      <div className="pm-dir-header">
        <Route size={18} />
        <span>Pedestrian Directions (Dijkstra)</span>
      </div>

      <div className="pm-dir-inputs">
        <div className="pm-dir-field">
          <label>Starting Point</label>
          <select
            value={startMode === 'gps' ? '__gps__' : manualStartId}
            onChange={(e) => {
              if (e.target.value === '__gps__') {
                setStartMode('gps');
                onRequestGps?.();
              } else {
                setStartMode('manual');
                setManualStartId(e.target.value);
              }
            }}
          >
            <option value="__gps__">
              {userPosition
                ? `Live GPS (${userPosition.latitude.toFixed(5)}, ${userPosition.longitude.toFixed(5)}, ±${userPosition.accuracy}m)`
                : gpsStatus === 'denied' || gpsStatus === 'unavailable'
                  ? 'Retry Live GPS Position (Blocked in Current Browser)'
                  : 'Use Live GPS Position'}
            </option>
            {mappedLocations.map((loc) => (
              <option key={loc.locationId} value={loc.locationId}>
                {loc.officialName}
              </option>
            ))}
          </select>
        </div>

        <div className="pm-dir-swap-row">
          <button
            type="button"
            className="pm-swap-btn"
            title="Swap manual start and destination"
            disabled={startMode === 'gps' || !destinationId}
            onClick={() => {
              const prevStart = manualStartId;
              setManualStartId(destinationId);
              setDestinationId(prevStart);
            }}
          >
            <ArrowRightLeft size={14} /> Swap
          </button>
        </div>

        {waypoints.map((wpId, idx) => (
          <div key={`wp-${idx}`} className="pm-dir-field pm-wp-row">
            <label>Stop {idx + 1} (Optional Waypoint)</label>
            <div className="pm-wp-input-wrap">
              <select
                value={wpId}
                onChange={(e) => onUpdateWaypoint?.(idx, e.target.value)}
              >
                <option value="">Choose intermediate stop...</option>
                {mappedLocations.map((loc) => (
                  <option key={loc.locationId} value={loc.locationId}>
                    {loc.officialName}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="pm-icon-ghost"
                title="Remove stop"
                onClick={() => onRemoveWaypoint?.(idx)}
              >
                <Trash2 size={14} />
              </button>
            </div>
          </div>
        ))}

        <div className="pm-dir-field">
          <div className="pm-dir-label-row">
            <label>Final Destination</label>
            {waypoints.length < 3 && onAddWaypoint && (
              <button type="button" className="pm-add-stop-link" onClick={onAddWaypoint}>
                <Plus size={12} /> Add Stop
              </button>
            )}
          </div>
          <select value={destinationId} onChange={(e) => {
            setDestinationId(e.target.value);
            onClearIndoorTarget?.();
          }}>
            <option value="">Select destination...</option>
            {mappedLocations.map((loc) => (
              <option key={loc.locationId} value={loc.locationId}>
                {loc.officialName}
              </option>
            ))}
          </select>
        </div>

        {indoorTargetLabel && (
          <div className="pm-indoor-target-chip">
            <span>
              <Layers size={13} /> Indoor Target: <strong>{indoorTargetLabel}</strong>
            </span>
            <button type="button" onClick={onClearIndoorTarget} title="Clear indoor room/cabin filter">
              <X size={13} />
            </button>
          </div>
        )}
      </div>

      {startMode === 'gps' && poorAccuracy && (
        <div className="pm-warning-box">
          GPS accuracy is ±{userPosition.accuracy}m (weak or indoor signal). You may switch Starting Point to{' '}
          <strong>University Main Entrance (Main Gate)</strong> for exact routing.
        </div>
      )}

      {offCampusInfo && (
        <div className="pm-offcampus-box">
          <div>
            <strong>Off-Campus Detected ({offCampusInfo.distanceKm} km from Presidency Gate)</strong>
            <small>
              You are outside the Rajanukunte campus walking graph. Use external turn-by-turn directions to reach Main Gate, or switch Starting Point to Main Gate to preview campus paths.
            </small>
          </div>
          <div className="pm-inline-row" style={{ marginTop: 6, flexWrap: 'wrap' }}>
            <a
              href={offCampusInfo.externalOsmUrl}
              target="_blank"
              rel="noreferrer"
              className="pm-btn-sm-primary"
            >
              Directions to Campus Gate
            </a>
            {onFallbackToManualStart && (
              <button type="button" className="pm-btn-sm" onClick={onFallbackToManualStart}>
                Start from Main Gate
              </button>
            )}
          </div>
        </div>
      )}

      {/* Primary Step 1 CTA Right Below From/To */}
      <button
        type="button"
        className="pm-btn-primary full"
        disabled={!destinationId || calculating}
        onClick={onCalculateRoute}
      >
        <Navigation size={16} />
        {calculating ? 'Computing Shortest Path...' : 'Calculate Shortest Route (Dijkstra)'}
      </button>

      {/* Collapsible Step 2 Options: Accessibility & Time-Based Crowd Relocation */}
      <div className="pm-acc-prefs">
        <button
          type="button"
          className="pm-options-toggle"
          onClick={() => setShowOptions((v) => !v)}
          aria-expanded={showOptions}
        >
          <span className="pm-options-toggle-left">
            <SlidersHorizontal size={14} />
            <span>Route & Crowd Options</span>
            {activePrefsCount > 0 && <span className="pm-opt-count-pill">{activePrefsCount}</span>}
          </span>
          <span className="pm-options-toggle-right">
            {crowdAdvisory?.crowdedAreas?.length > 0 && (
              <small className="pm-crowd-mini-tag">
                {crowdAdvisory.label}: {crowdAdvisory.crowdedAreas.length} busy
              </small>
            )}
            {showOptions ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
          </span>
        </button>

        {showOptions && (
          <div className="pm-options-drawer">
            <div className="pm-acc-title" style={{ marginTop: 6 }}>
              <Accessibility size={13} /> Accessibility & Path Filters
            </div>
            <div className="pm-acc-grid">
              <label>
                <input
                  type="checkbox"
                  checked={preferences.avoidStairs}
                  onChange={() => togglePref('avoidStairs')}
                />
                Avoid stairs
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={preferences.preferRamps}
                  onChange={() => togglePref('preferRamps')}
                />
                Prefer ramps
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={preferences.wheelchairOnly}
                  onChange={() => togglePref('wheelchairOnly')}
                />
                Verified wheelchair only
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={preferences.avoidRestricted}
                  onChange={() => togglePref('avoidRestricted')}
                />
                Avoid restricted paths
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={Boolean(preferences.avoidCrowds)}
                  onChange={() => togglePref('avoidCrowds')}
                />
                Avoid crowds & relocate
              </label>
            </div>

            {/* Time-Window & Event Crowd Selector */}
            <div className="pm-crowd-slot-box">
              <div className="pm-crowd-slot-head">
                <span>
                  <Clock size={13} /> Campus Time / Event Crowd
                </span>
                <label className="pm-crowd-map-toggle">
                  <input
                    type="checkbox"
                    checked={showCrowdOverlay}
                    onChange={(e) => onToggleCrowdOverlay?.(e.target.checked)}
                  />
                  <span>Map Halos</span>
                </label>
              </div>
              <select
                className="pm-crowd-select"
                value={crowdTimeSlot}
                onChange={(e) => onChangeCrowdTimeSlot?.(e.target.value)}
              >
                <option value="auto">
                  Auto — Current Time ({crowdAdvisory?.clockTimeIst || 'IST'}: {crowdAdvisory?.label || 'Checking'})
                </option>
                <option value="morning_rush">Morning Rush (08:15 – 09:45 IST)</option>
                <option value="morning_break">Morning Break (10:30 – 11:15 IST)</option>
                <option value="lunch_break">Lunch Break (12:30 – 14:00 IST)</option>
                <option value="afternoon_break">Afternoon Break (15:15 – 15:45 IST)</option>
                <option value="evening_dispersal">Evening Dispersal (16:15 – 17:45 IST)</option>
                <option value="campus_event">Campus Event / Auditorium Fest</option>
                <option value="off_peak">Off-Peak / Class Hours (Quiet)</option>
              </select>

              {crowdAdvisory?.crowdedAreas?.length > 0 && (
                <div className="pm-crowd-hotspots">
                  <div className="pm-crowd-hotspots-title">
                    <Users size={12} /> {crowdAdvisory.crowdedAreas.length} Crowded Zone(s) • {crowdAdvisory.label}
                  </div>
                  {crowdAdvisory.crowdedAreas.slice(0, 3).map((spot) => (
                    <div key={spot.locationId} className="pm-crowd-spot-row">
                      <span className={`pm-crowd-pill ${spot.level.toLowerCase()}`}>{spot.level}</span>
                      <div>
                        <strong>{spot.officialName}</strong>
                        <small>{spot.relocationTip}</small>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {routeError && (
        <div className="pm-error-box">
          <div>{routeError}</div>
          {startMode === 'gps' && !userPosition && onFallbackToManualStart && (
            <button
              type="button"
              className="pm-btn-secondary pm-btn-sm"
              style={{ marginTop: 8 }}
              onClick={onFallbackToManualStart}
            >
              Use University Main Entrance & Calculate Route
            </button>
          )}
        </div>
      )}

      {activeRoute && (
        <div className="pm-route-summary">
          {activeRoute.isProvisionalRoute && (
            <div className="pm-provisional-banner">
              <strong>PROVISIONAL — NOT VERIFIED</strong>
              <div>{activeRoute.provisionalWarning}</div>
            </div>
          )}

          <div className="pm-route-metrics">
            <div>
              <div className="pm-metric-val">{activeRoute.estimatedMinutes} min</div>
              <div className="pm-metric-lbl">Walking ETA</div>
            </div>
            <div>
              <div className="pm-metric-val">{formatDistance(activeRoute.totalDistanceMeters)}</div>
              <div className="pm-metric-lbl">
                {activeRoute.segmentCount} segs • ~{Math.max(1, Math.round((activeRoute.totalDistanceMeters || 0) / 0.75)).toLocaleString()} steps
              </div>
            </div>
            <div>
              <div className="pm-algo-badge">{activeRoute.algorithm}</div>
              <div className="pm-metric-lbl">{activeRoute.isMultiLevel ? 'Multi-Level' : 'Outdoor'}</div>
            </div>
          </div>

          {activeRoute.isMultiStop && activeRoute.legs?.length > 1 && (
            <div className="pm-multistop-legs">
              <strong>Multi-Stop Legs ({activeRoute.legs.length})</strong>
              {activeRoute.legs.map((leg) => (
                <div key={`leg-${leg.legIndex}`} className="pm-leg-row">
                  <span>{leg.legIndex + 1}. {leg.fromName} → {leg.toName}</span>
                  <small>{formatDistance(leg.distanceMeters)} ({leg.estimatedMinutes} min)</small>
                </div>
              ))}
            </div>
          )}

          {activeRoute.alternativeRoutes?.length > 1 && (
            <div className="pm-alt-routes-box">
              <div className="pm-alt-routes-head">
                <Route size={13} /> Suggested Routes ({activeRoute.alternativeRoutes.length} Paths)
              </div>
              <div className="pm-alt-routes-list">
                {activeRoute.alternativeRoutes.map((opt) => {
                  const isSelected = (activeRoute.routeIndex ?? 0) === opt.routeIndex;
                  return (
                    <button
                      key={`route-opt-${opt.routeIndex}`}
                      type="button"
                      className={`pm-alt-route-card ${isSelected ? 'active' : ''}`}
                      onClick={() => onSelectRouteOption?.(opt)}
                    >
                      <div className="pm-alt-top">
                        <strong>{opt.title}</strong>
                        <span className={`pm-alt-badge ${opt.badge === 'Less Crowded' ? 'quiet' : ''}`}>
                          {opt.badge}
                        </span>
                      </div>
                      <div className="pm-alt-meta">
                        <span>{formatDistance(opt.totalDistanceMeters)} (~{opt.estimatedMinutes} min)</span>
                        <span>
                          {opt.deltaMeters > 0 ? `+${formatDistance(opt.deltaMeters)}` : 'Optimal'}
                          {opt.congestionWarnings?.length > 0
                            ? ` • ${opt.congestionWarnings.length} busy`
                            : ' • Clear'}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {activeRoute.isMultiLevel && (
            <div className="pm-indoor-route-banner">
              <div>
                <strong>Multi-Level Route</strong>
                {activeRoute.targetFloor?.floorName ? ` → ${activeRoute.targetFloor.floorName}` : ''}
                {activeRoute.floorTransitions?.length > 0 && (
                  <small>
                    {' '}({activeRoute.floorTransitions.map((t) => t.type === 'elevator' ? 'Elevator' : 'Stairs').join(', ')})
                  </small>
                )}
              </div>
              <button
                type="button"
                className="pm-btn-secondary pm-btn-sm"
                onClick={() => onOpenIndoorRoute?.(activeRoute)}
              >
                <Layers size={14} /> Open Floor Plan
              </button>
            </div>
          )}

          {activeRoute.startSnapDistanceMeters > 2 && (
            <div className="pm-snap-note">
              GPS snapped to nearest verified walkway ({activeRoute.startSnapDistanceMeters} m away).
            </div>
          )}

          {activeRoute.crowdRelocation?.relocated && (
            <div className="pm-crowd-relocated-banner">
              <strong>Crowd-Relocated Alternate Route ({activeRoute.crowdContext?.label})</strong>
              <div>
                Bypassed {activeRoute.crowdRelocation.avoidedCrowdedEdges.length} congested walkway segment(s)
                {activeRoute.crowdRelocation.detourMeters > 0
                  ? ` (+${activeRoute.crowdRelocation.detourMeters} m alternate detour vs baseline).`
                  : ' with minimal extra distance.'}
              </div>
            </div>
          )}

          {activeRoute.congestionWarnings?.length > 0 && (
            <div className="pm-warning-box">
              <div>
                {activeRoute.crowdContext?.label || 'Schedule'} crowd / congestion along{' '}
                {activeRoute.congestionWarnings.length} segment(s):{' '}
                {activeRoute.congestionWarnings
                  .slice(0, 2)
                  .map((w) => w.reason || w.edgeId)
                  .join('; ')}
              </div>
              {!preferences.avoidCrowds && onRelocateAvoidCrowds && (
                <button
                  type="button"
                  className="pm-btn-primary pm-btn-sm"
                  style={{ marginTop: 6 }}
                  onClick={onRelocateAvoidCrowds}
                >
                  Relocate Route Away From Crowds
                </button>
              )}
            </div>
          )}

          <div className="pm-route-actions">
            <button type="button" className="pm-btn-go" onClick={onStartNavigation}>
              <Play size={16} /> Start Navigation
            </button>
            {onTogglePreview && (
              <button
                type="button"
                className={`pm-btn-secondary ${isPreviewing ? 'active' : ''}`}
                onClick={onTogglePreview}
                title="Animate a route preview walk along this path (simulation)"
              >
                {isPreviewing ? <Pause size={15} /> : <Play size={15} />}
                {isPreviewing ? 'Stop Preview' : 'Preview Walk'}
              </button>
            )}
            {onLogRouteWalk && (
              <button
                type="button"
                className="pm-btn-secondary"
                onClick={() => onLogRouteWalk(activeRoute)}
                title="Add this route's steps to your daily walking goal"
              >
                <Footprints size={15} /> Log Walk
              </button>
            )}
            <button type="button" className="pm-btn-outline" onClick={onClearRoute}>
              Clear
            </button>
          </div>

          <div className="pm-steps-preview">
            {activeRoute.instructions?.map((step) => (
              <div key={step.stepIndex} className="pm-step-row">
                <span className="pm-step-num">{step.stepIndex + 1}</span>
                <span>{step.instruction}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
