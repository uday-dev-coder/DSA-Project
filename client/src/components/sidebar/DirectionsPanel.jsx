import { useState } from 'react';
import {
  Accessibility,
  ArrowDown,
  ArrowRightLeft,
  ArrowUp,
  ChevronDown,
  ChevronUp,
  Clock,
  Footprints,
  Layers,
  Navigation,
  Pause,
  Play,
  Plus,
  QrCode,
  Route,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Users,
  X
} from 'lucide-react';
import { formatDistance } from '../../utils/mapConfig.js';

export default function DirectionsPanel({
  mappedLocations,
  departments = [],
  roomsList = [],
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
  onMoveStop,
  optimizeStopOrder = true,
  onToggleOptimizeStopOrder,
  onOpenQrScanner,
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

  const totalMultiStops = waypoints.filter(Boolean).length + (destinationId ? 1 : 0);

  const renderStopOptions = () => (
    <>
      <optgroup label="Buildings & Facilities">
        {mappedLocations.map((loc) => (
          <option key={`loc-${loc.locationId}`} value={loc.locationId}>
            {loc.officialName}
          </option>
        ))}
      </optgroup>
      {departments.length > 0 && (
        <optgroup label="Departments">
          {departments.map((d) => (
            <option key={`dept-${d.departmentId}`} value={`dept:${d.departmentId}`}>
              {d.shortName ? `${d.shortName} Dept — ${d.name}` : d.name}
            </option>
          ))}
        </optgroup>
      )}
      {roomsList.length > 0 && (
        <optgroup label="Classrooms, Labs & Offices">
          {roomsList.slice(0, 45).map((rm) => (
            <option key={`room-${rm.roomId}`} value={`room:${rm.roomId}`}>
              {rm.roomNumber ? `${rm.roomNumber} · ` : ''}{rm.name}
            </option>
          ))}
        </optgroup>
      )}
    </>
  );

  return (
    <div className="pm-directions-panel">
      {/* Ola / Uber Hybrid Pickup -> Stops -> Drop-off Card */}
      <div className="pm-ride-card">
        <div className="pm-ride-card-top">
          <span className="pm-ride-heading">
            <Route size={15} color="#1a73e8" /> Plan Campus Walk
          </span>
          <div className="pm-inline-row" style={{ gap: 6 }}>
            {onOpenQrScanner && (
              <button
                type="button"
                className="pm-ride-mini-btn"
                onClick={onOpenQrScanner}
                title="Scan a campus QR code to set your starting point"
              >
                <QrCode size={13} /> Scan QR Start
              </button>
            )}
            <button
              type="button"
              className="pm-ride-mini-btn"
              title="Swap manual start and destination"
              disabled={startMode === 'gps' || !destinationId || String(destinationId).includes(':')}
              onClick={() => {
                const prevStart = manualStartId;
                setManualStartId(destinationId);
                setDestinationId(prevStart);
              }}
            >
              <ArrowRightLeft size={13} /> Swap
            </button>
          </div>
        </div>

        <div className="pm-timeline-list">
          {/* Pickup / Start */}
          <div className="pm-timeline-row">
            <span className="pm-tl-dot pickup" aria-hidden="true" />
            <div className="pm-tl-field">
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
                    ? `Live GPS (±${userPosition.accuracy}m)`
                    : gpsStatus === 'denied' || gpsStatus === 'unavailable'
                      ? 'Retry Live GPS Position'
                      : 'Use Live GPS Position'}
                </option>
                {mappedLocations.map((loc) => (
                  <option key={loc.locationId} value={loc.locationId}>
                    {loc.officialName}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Intermediate Waypoints (Manual Order + Up/Down) */}
          {waypoints.map((wpVal, idx) => (
            <div key={`wp-${idx}`} className="pm-timeline-row">
              <span className="pm-tl-dot stop" aria-hidden="true">{idx + 1}</span>
              <div className="pm-tl-field">
                <div className="pm-dir-label-row">
                  <label>Stop {idx + 1} (Department / Building / Room)</label>
                  <div className="pm-reorder-group">
                    <button
                      type="button"
                      className="pm-reorder-btn"
                      disabled={idx === 0}
                      onClick={() => onMoveStop?.(idx, -1)}
                      title="Move stop up"
                      aria-label={`Move stop ${idx + 1} up`}
                    >
                      <ArrowUp size={12} />
                    </button>
                    <button
                      type="button"
                      className="pm-reorder-btn"
                      onClick={() => onMoveStop?.(idx, 1)}
                      title="Move stop down"
                      aria-label={`Move stop ${idx + 1} down`}
                    >
                      <ArrowDown size={12} />
                    </button>
                    <button
                      type="button"
                      className="pm-reorder-btn danger"
                      onClick={() => onRemoveWaypoint?.(idx)}
                      title="Remove stop"
                      aria-label={`Remove stop ${idx + 1}`}
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                </div>
                <select
                  value={wpVal}
                  onChange={(e) => onUpdateWaypoint?.(idx, e.target.value)}
                >
                  <option value="">Choose stop building, department, or room...</option>
                  {renderStopOptions()}
                </select>
              </div>
            </div>
          ))}

          {/* Final Drop-off Destination */}
          <div className="pm-timeline-row last">
            <span className="pm-tl-dot drop" aria-hidden="true" />
            <div className="pm-tl-field">
              <div className="pm-dir-label-row">
                <label>{waypoints.length > 0 ? `Stop ${waypoints.length + 1} (Final Destination)` : 'Where to?'}</label>
                {waypoints.length > 0 && (
                  <div className="pm-reorder-group">
                    <button
                      type="button"
                      className="pm-reorder-btn"
                      onClick={() => onMoveStop?.(waypoints.length, -1)}
                      title="Move final destination up"
                      aria-label="Move final destination up"
                    >
                      <ArrowUp size={12} />
                    </button>
                  </div>
                )}
              </div>
              <select
                value={destinationId}
                onChange={(e) => {
                  setDestinationId(e.target.value);
                  onClearIndoorTarget?.();
                }}
              >
                <option value="">Select destination building, department, or room...</option>
                {renderStopOptions()}
              </select>
            </div>
          </div>
        </div>

        {/* Multi-Stop Add & Auto-Optimize Controls */}
        <div className="pm-ride-footer-bar">
          {waypoints.length < 4 && onAddWaypoint && (
            <button type="button" className="pm-add-stop-link" onClick={onAddWaypoint}>
              <Plus size={13} /> Add Stop
            </button>
          )}
          {waypoints.length > 0 && onToggleOptimizeStopOrder && (
            <label className="pm-optimize-toggle">
              <input
                type="checkbox"
                checked={optimizeStopOrder}
                onChange={(e) => onToggleOptimizeStopOrder(e.target.checked)}
              />
              <Sparkles size={12} color="#1a73e8" />
              <span>Auto-Optimize Order</span>
            </label>
          )}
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
          GPS accuracy is ±{userPosition.accuracy}m (weak or indoor signal). Switch Starting Point to{' '}
          <strong>University Main Entrance (Main Gate)</strong> for exact routing.
        </div>
      )}

      {offCampusInfo && (
        <div className="pm-offcampus-box">
          <div>
            <strong>Off-Campus ({offCampusInfo.distanceKm} km from Presidency Gate)</strong>
            <small>
              Use external turn-by-turn directions to reach Main Gate, or switch Starting Point to Main Gate to preview campus paths.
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

      {/* Primary Step 1 CTA */}
      <button
        type="button"
        className="pm-btn-primary full pm-btn-pill-lg"
        disabled={!destinationId || calculating}
        onClick={onCalculateRoute}
      >
        <Navigation size={16} />
        {calculating
          ? 'Calculating Shortest Path...'
          : totalMultiStops > 1
            ? `Calculate ${totalMultiStops}-Stop Route (Dijkstra)`
            : 'Calculate Shortest Route (Dijkstra)'}
      </button>

      {/* Collapsible Accessibility & Time-Based Crowd Options */}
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

      {/* Ola / Uber Style Selected Route & Alternatives Summary */}
      {activeRoute && (
        <div className="pm-route-summary pm-ride-summary">
          {activeRoute.isProvisionalRoute && (
            <div className="pm-provisional-banner">
              <strong>PROVISIONAL — NOT VERIFIED</strong>
              <div>{activeRoute.provisionalWarning}</div>
            </div>
          )}

          {activeRoute.optimizedOrderApplied && (
            <div className="pm-opt-saved-banner">
              <Sparkles size={14} />
              <span>
                Auto-Optimized Visit Order
                {activeRoute.savedMeters > 0 ? ` — saved ${formatDistance(activeRoute.savedMeters)}` : ' (already optimal)'}
              </span>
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
              <strong>Stop-by-Stop Legs ({activeRoute.legs.length})</strong>
              {activeRoute.legs.map((leg) => (
                <div key={`leg-${leg.legIndex}`} className="pm-leg-row">
                  <span>
                    <b className="pm-leg-badge">{leg.legIndex + 1}</b> {leg.fromName} → {leg.toName}
                  </span>
                  <small>{formatDistance(leg.distanceMeters)} ({leg.estimatedMinutes} min)</small>
                </div>
              ))}
            </div>
          )}

          {activeRoute.alternativeRoutes?.length > 1 && (
            <div className="pm-alt-routes-box">
              <div className="pm-alt-routes-head">
                <Route size={13} /> Choose Path Option ({activeRoute.alternativeRoutes.length})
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
                          {opt.deltaMeters > 0 ? `+${formatDistance(opt.deltaMeters)}` : 'Fastest'}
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
                Bypassed {activeRoute.crowdRelocation.avoidedCrowdedEdges.length} congested segment(s)
                {activeRoute.crowdRelocation.detourMeters > 0
                  ? ` (+${activeRoute.crowdRelocation.detourMeters} m alternate detour vs baseline).`
                  : ' with minimal extra distance.'}
              </div>
            </div>
          )}

          {activeRoute.congestionWarnings?.length > 0 && (
            <div className="pm-warning-box">
              <div>
                {activeRoute.crowdContext?.label || 'Schedule'} crowd along{' '}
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
                  Relocate Away From Crowds
                </button>
              )}
            </div>
          )}

          <div className="pm-route-actions">
            <button type="button" className="pm-btn-go" onClick={onStartNavigation}>
              <Play size={16} /> Start Walk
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
                <Footprints size={15} /> Log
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
