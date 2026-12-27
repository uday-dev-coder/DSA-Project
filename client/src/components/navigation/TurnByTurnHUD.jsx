import {
  ArrowUp,
  CheckCircle2,
  CornerUpLeft,
  CornerUpRight,
  Flag,
  Footprints,
  Layers,
  Pause,
  Play,
  RefreshCw,
  Square,
  Volume2,
  VolumeX
} from 'lucide-react';
import { formatDistance } from '../../utils/mapConfig.js';

function StepIcon({ maneuver }) {
  if (maneuver === 'turn-left') return <CornerUpLeft size={24} />;
  if (maneuver === 'turn-right') return <CornerUpRight size={24} />;
  if (maneuver === 'arrive') return <Flag size={24} />;
  return <ArrowUp size={24} />;
}

export default function TurnByTurnHUD({
  activeRoute,
  destinationName,
  currentStepIdx,
  isPaused,
  isRecalculating,
  rerouteNotice,
  voiceEnabled,
  onToggleVoice,
  onNextStep,
  onPrevStep,
  onTogglePause,
  onOpenIndoorRoute,
  onLogRouteWalk,
  onEndNavigation
}) {
  if (!activeRoute) return null;
  const instructions = activeRoute.instructions || [];
  const step = instructions[currentStepIdx] || instructions[0];
  const remainingSteps = instructions.slice(currentStepIdx);
  const remainingDist = remainingSteps.reduce((acc, s) => acc + (s.distanceMeters || 0), 0);
  const remainingMins = Math.max(1, Math.ceil(remainingDist / 80));
  const walkStepsRemaining = Math.max(1, Math.round(remainingDist / 0.75));
  const progressPct = instructions.length > 1
    ? Math.round((currentStepIdx / (instructions.length - 1)) * 100)
    : 100;
  const isAtFinalStep = currentStepIdx >= instructions.length - 1;

  return (
    <div className="pm-nav-hud">
      {/* Top Green Turn Banner */}
      <div className="pm-hud-banner">
        <div className="pm-hud-icon">
          <StepIcon maneuver={step?.maneuver} />
        </div>
        <div className="pm-hud-text">
          <div className="pm-hud-instruction">{step?.instruction}</div>
          <div className="pm-hud-sub">
            Step {currentStepIdx + 1} of {instructions.length} • {destinationName}
            {activeRoute.targetFloor?.floorName ? ` • ${activeRoute.targetFloor.floorName}` : ''}
          </div>
        </div>
        <button
          type="button"
          className="pm-hud-voice"
          onClick={onToggleVoice}
          title={voiceEnabled ? 'Mute voice guidance' : 'Enable voice guidance'}
        >
          {voiceEnabled ? <Volume2 size={20} /> : <VolumeX size={20} />}
        </button>
      </div>

      {activeRoute.isProvisionalRoute && (
        <div className="pm-hud-provisional-bar">
          PROVISIONAL — NOT VERIFIED: Demo cabin zone route ({activeRoute.targetFaculty?.cabinNumber})
        </div>
      )}

      {(isRecalculating || rerouteNotice) && (
        <div className="pm-reroute-banner">
          <RefreshCw size={15} className={isRecalculating ? 'spin' : ''} />
          <span>{isRecalculating ? 'Recalculating Route via Dijkstra...' : rerouteNotice}</span>
        </div>
      )}

      {isAtFinalStep && (
        <div className="pm-hud-arrival-bar">
          <span>
            <CheckCircle2 size={15} /> Approaching / Arrived at <strong>{destinationName}</strong>
          </span>
          <div className="pm-inline-row">
            {onLogRouteWalk && (
              <button type="button" className="pm-btn-sm-primary" onClick={() => onLogRouteWalk(activeRoute)}>
                <Footprints size={13} /> Log {Math.round((activeRoute.totalDistanceMeters || 0) / 0.75)} Steps
              </button>
            )}
            {(activeRoute.isMultiLevel || activeRoute.targetBuildingId) && (
              <button type="button" className="pm-btn-sm" onClick={() => onOpenIndoorRoute?.(activeRoute)}>
                <Layers size={13} /> Open Floor Plan
              </button>
            )}
          </div>
        </div>
      )}

      {/* Progress Track */}
      <div className="pm-hud-progress-track" aria-hidden="true">
        <div className="pm-hud-progress-fill" style={{ width: `${progressPct}%` }} />
      </div>

      {/* Bottom Live Progress Bar */}
      <div className="pm-hud-footer">
        <div className="pm-hud-eta">
          <strong>{remainingMins} min</strong>
          <span>{formatDistance(remainingDist)} • ~{walkStepsRemaining} steps left</span>
        </div>

        <div className="pm-hud-controls">
          {(activeRoute.isMultiLevel || activeRoute.targetBuildingId) && (
            <button type="button" className="pm-btn-sm" onClick={() => onOpenIndoorRoute?.(activeRoute)}>
              <Layers size={14} /> Floor Map
            </button>
          )}
          <button
            type="button"
            className="pm-btn-sm"
            disabled={currentStepIdx <= 0}
            onClick={onPrevStep}
          >
            Prev
          </button>
          <button
            type="button"
            className="pm-btn-sm"
            disabled={currentStepIdx >= instructions.length - 1}
            onClick={onNextStep}
          >
            Next Step
          </button>
          <button type="button" className="pm-btn-sm" onClick={onTogglePause}>
            {isPaused ? <Play size={14} /> : <Pause size={14} />}
            {isPaused ? 'Resume' : 'Pause'}
          </button>
          <button type="button" className="pm-btn-danger-sm" onClick={onEndNavigation}>
            <Square size={14} /> End
          </button>
        </div>
      </div>
    </div>
  );
}
