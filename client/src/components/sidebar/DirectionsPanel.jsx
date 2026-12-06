import { Accessibility, ArrowRightLeft, Layers, Navigation, Play, Route, X } from 'lucide-react';
import { formatDistance } from '../../utils/mapConfig.js';

export default function DirectionsPanel({
  mappedLocations,
  startMode,
  setStartMode,
  manualStartId,
  setManualStartId,
  destinationId,
  setDestinationId,
  indoorTargetLabel,
  onClearIndoorTarget,
  onOpenIndoorRoute,
  preferences,
  setPreferences,
  userPosition,
  poorAccuracy,
  activeRoute,
  routeError,
  calculating,
  onCalculateRoute,
  onStartNavigation,
  onClearRoute
}) {
  const togglePref = (key) => {
    setPreferences((prev) => ({ ...prev, [key]: !prev[key] }));
  };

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
              } else {
                setStartMode('manual');
                setManualStartId(e.target.value);
              }
            }}
          >
            <option value="__gps__">
              {userPosition
                ? `Live GPS (${userPosition.latitude.toFixed(5)}, ${userPosition.longitude.toFixed(5)}, ±${userPosition.accuracy}m)`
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

        <div className="pm-dir-field">
          <label>Destination</label>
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

      {/* Accessibility Preferences */}
      <div className="pm-acc-prefs">
        <div className="pm-acc-title">
          <Accessibility size={14} /> Route Preferences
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
        </div>
      </div>

      <button
        type="button"
        className="pm-btn-primary full"
        disabled={!destinationId || calculating}
        onClick={onCalculateRoute}
      >
        <Navigation size={16} />
        {calculating ? 'Computing Shortest Path...' : 'Calculate Shortest Route (Dijkstra)'}
      </button>

      {routeError && <div className="pm-error-box">{routeError}</div>}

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
              <div className="pm-metric-lbl">{activeRoute.segmentCount} segments</div>
            </div>
            <div>
              <div className="pm-algo-badge">{activeRoute.algorithm}</div>
              <div className="pm-metric-lbl">{activeRoute.isMultiLevel ? 'Multi-Level' : 'Outdoor'}</div>
            </div>
          </div>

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

          {activeRoute.congestionWarnings?.length > 0 && (
            <div className="pm-warning-box">
              Moderate/High congestion reported along {activeRoute.congestionWarnings.length} pathway segment(s).
            </div>
          )}

          <div className="pm-route-actions">
            <button type="button" className="pm-btn-go" onClick={onStartNavigation}>
              <Play size={16} /> Start Navigation
            </button>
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
