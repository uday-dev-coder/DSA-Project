import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Camera,
  CheckCircle2,
  Clock,
  Copy,
  Heart,
  Layers,
  MapPin,
  Navigation,
  QrCode,
  ShieldAlert,
  Upload
} from 'lucide-react';
import { api, resolveAssetUrl } from '../../services/api.js';
import { CATEGORY_STYLE, VERIFICATION_BADGE, formatDistance } from '../../utils/mapConfig.js';
import { buildCampusShareUrl, buildQrSvgDataUri } from '../../utils/qrSvg.js';

export default function DestinationCard({
  location,
  isFavorite,
  onToggleFavorite,
  onDirections,
  onOpenIndoor,
  onClose,
  onSelectNearby,
  onReportIssue,
  refreshTrigger
}) {
  const [details, setDetails] = useState(null);
  const [buildingInfo, setBuildingInfo] = useState(null);
  const [loading, setLoading] = useState(false);
  const [showUpload, setShowUpload] = useState(false);
  const [caption, setCaption] = useState('');
  const [photoFile, setPhotoFile] = useState(null);
  const [uploadMsg, setUploadMsg] = useState('');
  const [uploading, setUploading] = useState(false);
  const [showQrCard, setShowQrCard] = useState(false);
  const [qrMode, setQrMode] = useState('destination'); // 'destination' | 'start'
  const [copiedLink, setCopiedLink] = useState(false);

  useEffect(() => {
    if (!location?.locationId) return;
    let active = true;
    setLoading(true);
    setBuildingInfo(null);
    setShowQrCard(false);
    setCopiedLink(false);
    api
      .getLocationDetails(location.locationId)
      .then((data) => {
        if (active) setDetails(data);
      })
      .catch(() => {
        if (active) setDetails({ location, photos: [], nearby: [] });
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    api
      .getBuildingDetails(location.locationId)
      .then((bData) => {
        if (active) setBuildingInfo(bData);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [location?.locationId, refreshTrigger]);

  if (!location) return null;
  const loc = details?.location || location;
  const photos = details?.photos || [];
  const nearby = details?.nearby || [];
  const catStyle = CATEGORY_STYLE[loc.category] || CATEGORY_STYLE.Facility;
  const verBadge =
    VERIFICATION_BADGE[loc.provenance?.verificationStatus] || VERIFICATION_BADGE['Pending verification'];

  const handlePhotoUpload = async (e) => {
    e.preventDefault();
    if (!photoFile || !caption.trim()) return;
    setUploading(true);
    setUploadMsg('');
    try {
      const fd = new FormData();
      fd.append('locationId', loc.locationId);
      fd.append('caption', caption.trim());
      fd.append('photo', photoFile);
      const res = await api.uploadPhoto(fd);
      setUploadMsg(res.message || 'Submitted.');
      setCaption('');
      setPhotoFile(null);
      setShowUpload(false);
      const refreshed = await api.getLocationDetails(loc.locationId);
      setDetails(refreshed);
    } catch (err) {
      setUploadMsg(err.message);
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="pm-dest-card">
      <div className="pm-dest-topbar">
        <button type="button" className="pm-icon-ghost" onClick={onClose} title="Back to search">
          <ArrowLeft size={18} />
        </button>
        <span className="pm-cat-pill" style={{ background: catStyle.bg, color: catStyle.color }}>
          {loc.category}
        </span>
        <span className="pm-ver-pill" style={{ background: verBadge.bg, color: verBadge.color }}>
          <CheckCircle2 size={13} /> {verBadge.text}
        </span>
      </div>

      {/* Campus Photograph / Google Maps Style Hero Visual */}
      <div className="pm-photo-strip">
        {photos.length > 0 ? (
          photos.map((p) => (
            <div key={p._id || p.imageUrl} className="pm-photo-card">
              <img src={resolveAssetUrl(p.imageUrl)} alt={p.caption} loading="eager" decoding="async" />
              {p.isRecentlyUpdated && <span className="pm-recent-tag">Recently Updated</span>}
              <div className="pm-photo-cap">
                <div>{p.caption}</div>
                <small>Source: {p.uploaderOrSource}</small>
              </div>
            </div>
          ))
        ) : (
          <div
            className="pm-hero-placeholder"
            style={{
              background: `linear-gradient(135deg, ${catStyle.color}22 0%, ${catStyle.color}0a 100%)`,
              borderColor: `${catStyle.color}33`
            }}
          >
            <div className="pm-hero-icon" style={{ background: catStyle.bg, color: catStyle.color }}>
              <MapPin size={22} />
            </div>
            <div>
              <strong>{loc.officialName}</strong>
              <small>Verified campus photograph pending community/survey upload</small>
            </div>
          </div>
        )}
      </div>

      <div className="pm-dest-body">
        <h2 className="pm-dest-title">{loc.officialName}</h2>
        {loc.alternativeNames?.length > 0 && (
          <div className="pm-dest-aliases">Also searched as: {loc.alternativeNames.join(' · ')}</div>
        )}

        <p className="pm-dest-desc">{loc.description}</p>

        {/* Quick Action Row */}
        <div className="pm-action-row">
          <button
            type="button"
            className="pm-btn-primary"
            disabled={loc.latitude == null || loc.longitude == null}
            onClick={() => onDirections(loc)}
          >
            <Navigation size={16} /> Directions
          </button>
          {buildingInfo?.floors?.length > 0 && (
            <button
              type="button"
              className="pm-btn-outline"
              onClick={() =>
                onOpenIndoor?.(buildingInfo.building.buildingId, buildingInfo.floors[0]?.floorId, null)
              }
            >
              <Layers size={15} /> Indoor Floors ({buildingInfo.floors.length})
            </button>
          )}
          <button
            type="button"
            className={`pm-btn-outline ${isFavorite ? 'saved' : ''}`}
            onClick={() => onToggleFavorite(loc.locationId)}
          >
            <Heart size={16} fill={isFavorite ? '#dc2626' : 'none'} />
            {isFavorite ? 'Saved' : 'Save'}
          </button>
          <button
            type="button"
            className="pm-btn-outline"
            onClick={() => setShowUpload((s) => !s)}
          >
            <Upload size={15} /> Photo
          </button>
          <button
            type="button"
            className="pm-btn-outline"
            onClick={() => onReportIssue(loc)}
            title="Report incorrect information or blocked access"
          >
            <AlertTriangle size={15} /> Report
          </button>
          <button
            type="button"
            className={`pm-btn-outline ${showQrCard ? 'saved' : ''}`}
            onClick={() => setShowQrCard((s) => !s)}
            title="Share deep-link & QR code"
          >
            <QrCode size={15} /> Share / QR
          </button>
        </div>

        {showQrCard && (
          <div className="pm-qr-share-card">
            <img
              src={buildQrSvgDataUri(
                qrMode === 'start'
                  ? buildCampusShareUrl({ startLocationId: loc.locationId })
                  : buildCampusShareUrl({ locationId: loc.locationId })
              )}
              alt={`QR Code for ${loc.officialName}`}
              className="pm-qr-img"
            />
            <div className="pm-qr-info">
              <div className="pm-qr-mode-pills">
                <button
                  type="button"
                  className={qrMode === 'destination' ? 'active' : ''}
                  onClick={() => setQrMode('destination')}
                >
                  Destination QR
                </button>
                <button
                  type="button"
                  className={qrMode === 'start' ? 'active' : ''}
                  onClick={() => setQrMode('start')}
                >
                  Start-Here QR
                </button>
              </div>
              <small>
                {qrMode === 'start'
                  ? `Wall QR: sets ${loc.officialName} as Starting Point.`
                  : `Share QR: opens ${loc.officialName} directly.`}
              </small>
              <button
                type="button"
                className="pm-btn-sm-primary"
                onClick={() => {
                  const url =
                    qrMode === 'start'
                      ? buildCampusShareUrl({ startLocationId: loc.locationId })
                      : buildCampusShareUrl({ locationId: loc.locationId });
                  navigator.clipboard?.writeText(url).then(() => {
                    setCopiedLink(true);
                    setTimeout(() => setCopiedLink(false), 2200);
                  }).catch(() => {});
                }}
              >
                <Copy size={13} /> {copiedLink ? 'Link Copied!' : 'Copy QR Link'}
              </button>
            </div>
          </div>
        )}

        {uploadMsg && <div className="pm-inline-notice">{uploadMsg}</div>}

        {showUpload && (
          <form className="pm-upload-box" onSubmit={handlePhotoUpload}>
            <div className="pm-upload-title">Submit Verified Campus Photograph</div>
            <input
              type="text"
              placeholder="Photo caption (e.g., Main entrance ramp)"
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              required
            />
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={(e) => setPhotoFile(e.target.files?.[0] || null)}
              required
            />
            <div className="pm-upload-actions">
              <button type="submit" className="pm-btn-sm-primary" disabled={uploading}>
                {uploading ? 'Uploading...' : 'Submit Photo'}
              </button>
              <button type="button" className="pm-btn-sm" onClick={() => setShowUpload(false)}>
                Cancel
              </button>
            </div>
            <small className="pm-hint">User submissions are reviewed by an Admin before public display.</small>
          </form>
        )}

        {/* Metadata Rows */}
        <div className="pm-meta-list">
          <div className="pm-meta-item">
            <MapPin size={16} />
            <div>
              <strong>Coordinates:</strong>{' '}
              {loc.latitude != null && loc.longitude != null ? (
                <code>{loc.latitude.toFixed(6)}, {loc.longitude.toFixed(6)}</code>
              ) : (
                <span className="pm-pending-text">Pending on-site GPS survey</span>
              )}
            </div>
          </div>

          <div className="pm-meta-item">
            <Clock size={16} />
            <div>
              <strong>Hours:</strong> {loc.openingHours || 'Not verified'}
            </div>
          </div>

          <div className="pm-meta-item">
            <ShieldAlert size={16} />
            <div>
              <strong>Accessibility:</strong>{' '}
              {loc.accessibilityDetails?.verified
                ? loc.accessibilityDetails.notes
                : `Unverified (${loc.accessibilityDetails?.notes || 'Requires field survey'})`}
            </div>
          </div>

          <div className="pm-meta-item">
            <CheckCircle2 size={16} />
            <div>
              <strong>Data Provenance:</strong> {loc.provenance?.source} ({loc.provenance?.verificationMethod})
              {loc.provenance?.conflictNote && (
                <div className="pm-conflict-note">Map Conflict Note: {loc.provenance.conflictNote}</div>
              )}
            </div>
          </div>
        </div>

        {/* Sub-facilities (e.g., MCA Department, Seminar Halls) */}
        {loc.subFacilities?.length > 0 && (
          <div className="pm-section">
            <h4>Departments & Facilities Inside</h4>
            <div className="pm-sub-list">
              {loc.subFacilities.map((sub, i) => (
                <div key={sub.id || i} className="pm-sub-item">
                  <div>
                    <strong>{sub.name}</strong>
                    <div className="pm-sub-meta">{sub.floor || 'Floor pending'} • {sub.source}</div>
                  </div>
                  <span className="pm-sub-badge">{sub.verificationStatus || sub.status}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Nearby Mapped Locations */}
        {!loading && nearby.length > 0 && (
          <div className="pm-section">
            <h4>Nearby Campus Facilities</h4>
            <div className="pm-nearby-chips">
              {nearby.map((n) => (
                <button
                  key={n.locationId}
                  type="button"
                  className="pm-nearby-chip"
                  onClick={() => onSelectNearby(n.locationId)}
                >
                  <span>{n.officialName}</span>
                  <small>{formatDistance(n.distanceMeters)}</small>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
