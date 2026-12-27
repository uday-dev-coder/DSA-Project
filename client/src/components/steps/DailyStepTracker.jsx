import { useEffect, useState } from 'react';
import { Award, Check, ChevronDown, ChevronUp, Footprints, Target } from 'lucide-react';
import { formatDistance } from '../../utils/mapConfig.js';

const PRESET_GOALS = [5000, 8000, 10000, 12000];

export default function DailyStepTracker({
  stepSummary,
  campusUser,
  isTrackingGps,
  onSaveTarget
}) {
  const [expanded, setExpanded] = useState(false);
  const [editingGoal, setEditingGoal] = useState(false);
  const [goalInput, setGoalInput] = useState(String(stepSummary?.targetSteps || 10000));
  const [savingGoal, setSavingGoal] = useState(false);
  const [goalErr, setGoalErr] = useState('');

  useEffect(() => {
    setGoalInput(String(stepSummary?.targetSteps || 10000));
  }, [stepSummary?.targetSteps]);

  const steps = stepSummary?.steps || 0;
  const targetSteps = stepSummary?.targetSteps || 10000;
  const distanceMeters = stepSummary?.distanceMeters || 0;
  const progressPercent = Math.min(100, Math.round((steps / Math.max(1, targetSteps)) * 100));
  const remainingSteps = Math.max(0, targetSteps - steps);
  const goalReached = steps >= targetSteps;

  const handleSave = async (valToSave = null) => {
    const parsed = Math.round(Number(valToSave ?? goalInput));
    if (!Number.isFinite(parsed) || parsed < 500 || parsed > 100000) {
      setGoalErr('Enter a daily target between 500 and 100,000 steps.');
      return;
    }
    setSavingGoal(true);
    setGoalErr('');
    try {
      await onSaveTarget?.(parsed);
      setGoalInput(String(parsed));
      setEditingGoal(false);
    } catch (err) {
      setGoalErr(err.message);
    } finally {
      setSavingGoal(false);
    }
  };

  return (
    <div className={`pm-step-tracker-card ${goalReached ? 'goal-done' : ''} ${expanded ? 'expanded' : 'compact'}`}>
      {/* Compact Always-Visible Progress Summary Bar */}
      <button
        type="button"
        className="pm-step-compact-trigger"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
        title="Click to manage daily step goal and walk history"
      >
        <div className="pm-step-compact-left">
          <Footprints size={15} className="pm-step-ico" />
          <div className="pm-step-compact-text">
            <span className="pm-step-compact-title">Daily Walking Steps</span>
            <small>
              <strong>{steps.toLocaleString()}</strong> / {targetSteps.toLocaleString()} •{' '}
              {goalReached ? 'Goal Reached!' : `${progressPercent}%`}
            </small>
          </div>
        </div>
        <div className="pm-step-compact-right">
          {goalReached && <Award size={14} color="#15803d" />}
          {expanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
        </div>
      </button>

      <div className="pm-step-progress-track" role="progressbar" aria-valuenow={progressPercent} aria-valuemin={0} aria-valuemax={100}>
        <div className="pm-step-progress-fill" style={{ width: `${progressPercent}%` }} />
      </div>

      {/* Expanded Goal Editor & Walk History */}
      {expanded && (
        <div className="pm-step-expanded-body">
          <div className="pm-step-meta-row">
            <span>
              {goalReached
                ? `Walked ${formatDistance(distanceMeters)} today`
                : `${remainingSteps.toLocaleString()} steps left • ${formatDistance(distanceMeters)}`}
            </span>
            <span className="pm-step-owner-tag">
              {campusUser
                ? `${campusUser.role === 'faculty' ? 'Faculty' : 'Student'}: ${campusUser.username}`
                : 'Visitor (Today)'}
            </span>
          </div>

          <div className="pm-step-action-line">
            <span className="pm-step-gps-hint">
              {isTrackingGps ? 'Live GPS movement counting active' : 'Log walks or enable GPS to count steps'}
            </span>
            <button
              type="button"
              className="pm-step-goal-btn"
              onClick={() => {
                setEditingGoal((v) => !v);
                setGoalErr('');
              }}
            >
              <Target size={12} /> {editingGoal ? 'Cancel' : 'Fix Target'}
            </button>
          </div>

          {editingGoal && (
            <div className="pm-step-goal-editor">
              <div className="pm-step-presets">
                {PRESET_GOALS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    className={Number(goalInput) === preset ? 'active' : ''}
                    onClick={() => handleSave(preset)}
                    disabled={savingGoal}
                  >
                    {preset.toLocaleString()}
                  </button>
                ))}
              </div>
              <div className="pm-step-custom-row">
                <input
                  type="number"
                  min={500}
                  max={100000}
                  step={500}
                  value={goalInput}
                  onChange={(e) => setGoalInput(e.target.value)}
                  placeholder="10000"
                />
                <button
                  type="button"
                  className="pm-btn-primary pm-btn-sm"
                  disabled={savingGoal}
                  onClick={() => handleSave()}
                >
                  <Check size={13} /> Save
                </button>
              </div>
              {goalErr && <div className="pm-gps-err" style={{ marginTop: 4 }}>{goalErr}</div>}
            </div>
          )}

          {(stepSummary?.walks?.length > 0 || stepSummary?.history?.length > 1) && (
            <div className="pm-step-walks-list">
              {stepSummary.walks?.slice(0, 4).map((w, idx) => (
                <div key={`${w.loggedAt || idx}-${idx}`} className="pm-step-walk-item">
                  <span>{w.label}</span>
                  <strong>+{w.steps.toLocaleString()} steps</strong>
                </div>
              ))}
              {stepSummary.history?.length > 1 && (
                <div className="pm-step-history-days">
                  {stepSummary.history.slice(1, 4).map((day) => (
                    <div key={day.dateKey} className="pm-step-walk-item muted">
                      <span>{day.dateKey}</span>
                      <span>
                        {day.steps.toLocaleString()} / {day.targetSteps.toLocaleString()}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
