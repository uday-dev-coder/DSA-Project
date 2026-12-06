export const CAMPUS_CENTER = [13.1695, 77.5352];
export const CAMPUS_DEFAULT_ZOOM = 17;

export const CATEGORY_STYLE = {
  Academic: { color: '#1a73e8', bg: '#e8f0fe', label: 'Academic' },
  Administrative: { color: '#4f46e5', bg: '#eef2ff', label: 'Admin' },
  Entrance: { color: '#dc2626', bg: '#fef2f2', label: 'Entrance' },
  Facility: { color: '#7c3aed', bg: '#f5f3ff', label: 'Facility' },
  Dining: { color: '#ea580c', bg: '#fff7ed', label: 'Dining' },
  Sports: { color: '#059669', bg: '#ecfdf5', label: 'Sports' },
  Parking: { color: '#475569', bg: '#f1f5f9', label: 'Parking' },
  Landmark: { color: '#0284c7', bg: '#f0f9ff', label: 'Landmark' },
  Health: { color: '#e11d48', bg: '#fff1f2', label: 'Health' },
  Banking: { color: '#0d9488', bg: '#f0fdfa', label: 'Banking' },
  Restroom: { color: '#6366f1', bg: '#eef2ff', label: 'Restroom' },
  Hostel: { color: '#b45309', bg: '#fffbeb', label: 'Hostel' }
};

export const VERIFICATION_BADGE = {
  Verified: { color: '#137333', bg: '#e6f4ea', text: 'Verified' },
  Estimated: { color: '#b06000', bg: '#fef7e0', text: 'Estimated' },
  'Pending verification': { color: '#c5221f', bg: '#fce8e6', text: 'Pending Survey' },
  'Needs correction': { color: '#c5221f', bg: '#fce8e6', text: 'Needs Correction' }
};

export function formatDistance(meters) {
  if (meters == null) return '—';
  if (meters >= 1000) return `${(meters / 1000).toFixed(2)} km`;
  return `${Math.round(meters)} m`;
}

export function formatTimeAgo(ts) {
  if (!ts) return '—';
  const diffSec = Math.max(0, Math.round((Date.now() - new Date(ts).getTime()) / 1000));
  if (diffSec < 5) return 'just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}
