import { useEffect, useState } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import { api } from '../../services/api.js';

export default function ReportIssueModal({
  isOpen,
  onClose,
  targetLocation,
  pathways,
  userPosition
}) {
  const [reportType, setReportType] = useState('Blocked Pathway');
  const [targetPathwayId, setTargetPathwayId] = useState('');
  const [suggestedStatus, setSuggestedStatus] = useState('Temporarily Blocked');
  const [description, setDescription] = useState('');
  const [reporterName, setReporterName] = useState('');
  const [photo, setPhoto] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [resultMsg, setResultMsg] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (isOpen) {
      setResultMsg('');
      setError('');
      setDescription('');
      setPhoto(null);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    setError('');
    setResultMsg('');
    try {
      const fd = new FormData();
      fd.append('reportType', reportType);
      if (targetPathwayId) fd.append('targetPathwayId', targetPathwayId);
      if (targetLocation?.locationId) fd.append('targetLocationId', targetLocation.locationId);
      if (userPosition) {
        fd.append('latitude', String(userPosition.latitude));
        fd.append('longitude', String(userPosition.longitude));
      }
      fd.append('suggestedStatus', suggestedStatus);
      fd.append('description', description.trim());
      if (reporterName.trim()) fd.append('reporterName', reporterName.trim());
      if (photo) fd.append('photo', photo);

      const res = await api.submitReport(fd);
      setResultMsg(res.message);
      setDescription('');
      setPhoto(null);
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="pm-modal-backdrop" onClick={onClose}>
      <div className="pm-modal" onClick={(e) => e.stopPropagation()}>
        <div className="pm-modal-header">
          <div className="pm-modal-title">
            <AlertTriangle size={18} /> Report Blocked Pathway or Campus Issue
          </div>
          <button type="button" className="pm-icon-ghost" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <div className="pm-modal-body">
          {resultMsg ? (
            <div className="pm-success-box">
              <strong>Report Submitted</strong>
              <p>{resultMsg}</p>
              <button type="button" className="pm-btn-primary" onClick={onClose}>
                Close
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="pm-form-stack">
              {error && <div className="pm-error-box">{error}</div>}
              {targetLocation && (
                <div className="pm-inline-notice">
                  Reporting regarding: <strong>{targetLocation.officialName}</strong>
                </div>
              )}

              <label>Issue Type</label>
              <select value={reportType} onChange={(e) => setReportType(e.target.value)}>
                <option value="Blocked Pathway">Blocked Pathway</option>
                <option value="Under Maintenance">Under Maintenance</option>
                <option value="Incorrect Location">Incorrect Building Info / Coordinates</option>
                <option value="Missing Ramp">Accessibility Barrier / Missing Ramp</option>
                <option value="Congestion">High Crowd Congestion</option>
                <option value="Other">Other</option>
              </select>

              <label>Affected Walkway Segment (Optional)</label>
              <select value={targetPathwayId} onChange={(e) => setTargetPathwayId(e.target.value)}>
                <option value="">-- Select campus pathway if applicable --</option>
                {pathways.map((pw) => (
                  <option key={pw.edgeId} value={pw.edgeId}>
                    {pw.edgeId} ({pw.fromNode} ↔ {pw.toNode}, {pw.status})
                  </option>
                ))}
              </select>

              {targetPathwayId && (
                <>
                  <label>Suggested Pathway State</label>
                  <select value={suggestedStatus} onChange={(e) => setSuggestedStatus(e.target.value)}>
                    <option value="Temporarily Blocked">Temporarily Blocked</option>
                    <option value="Under Maintenance">Under Maintenance</option>
                    <option value="Closed">Closed</option>
                    <option value="Restricted">Restricted</option>
                  </select>
                </>
              )}

              <label>Description</label>
              <textarea
                rows={3}
                placeholder="Describe the blockage, construction, or coordinate discrepancy..."
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                required
              />

              <label>Your Name (Optional)</label>
              <input
                type="text"
                placeholder="e.g., MCA Student"
                value={reporterName}
                onChange={(e) => setReporterName(e.target.value)}
              />

              <label>Optional Photo Evidence (JPEG/PNG/WEBP, max 5MB)</label>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(e) => setPhoto(e.target.files?.[0] || null)}
              />

              <button type="submit" className="pm-btn-primary" disabled={submitting}>
                {submitting ? 'Submitting...' : 'Submit for Admin Verification'}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
