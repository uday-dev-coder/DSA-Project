const API_BASE = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '');

export function resolveAssetUrl(url) {
  if (!url) return '';
  if (/^https?:\/\//i.test(url) || url.startsWith('data:') || url.startsWith('blob:')) {
    return url;
  }
  return API_BASE && url.startsWith('/') ? `${API_BASE}${url}` : url;
}

function buildHeaders(extra = {}, includeAuth = false) {
  const headers = { ...extra };
  if (includeAuth) {
    const token = sessionStorage.getItem('pm_auth_token');
    if (token) headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

function buildUserHeaders(extra = {}) {
  const headers = { ...extra };
  const token = sessionStorage.getItem('pm_user_token');
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

async function request(path, options = {}) {
  const res = await fetch(`${API_BASE}${path}`, {
    credentials: 'include',
    ...options
  });
  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await res.json() : await res.text();
  if (!res.ok) {
    const message = typeof data === 'object' && data?.error ? data.error : `Request failed (${res.status})`;
    const err = new Error(message);
    err.status = res.status;
    err.payload = data;
    throw err;
  }
  return data;
}

export const api = {
  getLocations: (params = '') => request(`/api/locations${params}`),
  getOverlays: () => request('/api/locations/overlays'),
  searchLocations: (q, category = '') =>
    request(`/api/locations/search?q=${encodeURIComponent(q)}&category=${encodeURIComponent(category)}`),
  getLocationDetails: (id) => request(`/api/locations/${encodeURIComponent(id)}`),
  getPathways: () => request('/api/pathways'),
  calculateRoute: (payload) =>
    request('/api/navigation/route', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    }),
  calculateMultiRoute: (payload) =>
    request('/api/navigation/multi-route', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    }),
  findNearestEssential: (payload) =>
    request('/api/navigation/nearest-essential', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    }),
  getCampusPulse: (timeSlot = 'auto') =>
    request(`/api/campus/pulse?timeSlot=${encodeURIComponent(timeSlot)}`),
  submitPulseCheckin: (payload) =>
    request('/api/campus/pulse/checkin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    }),
  recalculateRoute: (payload) =>
    request('/api/navigation/recalculate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    }),
  verifyGpsLocation: (payload) =>
    request('/api/location/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    }),
  getNearbyLocations: (lat, lon, category = '') =>
    request(`/api/location/nearby?lat=${lat}&lon=${lon}&category=${encodeURIComponent(category)}`),
  getPhotos: (locationId) => request(`/api/photos/${encodeURIComponent(locationId)}`),
  uploadPhoto: (formData) =>
    request('/api/photos/upload', {
      method: 'POST',
      headers: buildHeaders({}, true),
      body: formData
    }),
  submitReport: (formData) =>
    request('/api/reports/pathway', {
      method: 'POST',
      body: formData
    }),

  // Sharing
  createSharingSession: (payload) =>
    request('/api/sharing/create', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    }),
  getSharingSession: (shareId) => request(`/api/sharing/${encodeURIComponent(shareId)}`),
  stopSharingSession: (shareId) =>
    request(`/api/sharing/${encodeURIComponent(shareId)}/stop`, { method: 'POST' }),

  // Admin & Survey
  adminLogin: (payload) =>
    request('/api/admin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    }),
  adminLogout: () => request('/api/admin/logout', { method: 'POST' }),
  adminMe: () => request('/api/admin/me', { headers: buildHeaders({}, true) }),
  adminDashboard: () => request('/api/admin/dashboard', { headers: buildHeaders({}, true) }),
  adminReports: () => request('/api/admin/reports', { headers: buildHeaders({}, true) }),
  adminReviewReport: (id, payload) =>
    request(`/api/admin/reports/${encodeURIComponent(id)}`, {
      method: 'PUT',
      headers: buildHeaders({ 'Content-Type': 'application/json' }, true),
      body: JSON.stringify(payload)
    }),
  adminPhotoQueue: () => request('/api/photos/admin/queue', { headers: buildHeaders({}, true) }),
  adminModeratePhoto: (id, payload) =>
    request(`/api/photos/admin/${encodeURIComponent(id)}`, {
      method: 'PUT',
      headers: buildHeaders({ 'Content-Type': 'application/json' }, true),
      body: JSON.stringify(payload)
    }),
  adminCreateLocation: (payload) =>
    request('/api/locations', {
      method: 'POST',
      headers: buildHeaders({ 'Content-Type': 'application/json' }, true),
      body: JSON.stringify(payload)
    }),
  adminUpdateLocation: (id, payload) =>
    request(`/api/locations/${encodeURIComponent(id)}`, {
      method: 'PUT',
      headers: buildHeaders({ 'Content-Type': 'application/json' }, true),
      body: JSON.stringify(payload)
    }),
  adminDeleteLocation: (id) =>
    request(`/api/locations/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: buildHeaders({}, true)
    }),
  getDepartments: () => request('/api/locations/departments'),
  adminCreateDepartment: (payload) =>
    request('/api/admin/departments', {
      method: 'POST',
      headers: buildHeaders({ 'Content-Type': 'application/json' }, true),
      body: JSON.stringify(payload)
    }),
  adminUpdateDepartment: (id, payload) =>
    request(`/api/admin/departments/${encodeURIComponent(id)}`, {
      method: 'PUT',
      headers: buildHeaders({ 'Content-Type': 'application/json' }, true),
      body: JSON.stringify(payload)
    }),
  adminDeleteDepartment: (id) =>
    request(`/api/admin/departments/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: buildHeaders({}, true)
    }),
  adminCreatePathway: (payload) =>
    request('/api/pathways', {
      method: 'POST',
      headers: buildHeaders({ 'Content-Type': 'application/json' }, true),
      body: JSON.stringify(payload)
    }),
  adminUpdatePathway: (id, payload) =>
    request(`/api/pathways/${encodeURIComponent(id)}`, {
      method: 'PUT',
      headers: buildHeaders({ 'Content-Type': 'application/json' }, true),
      body: JSON.stringify(payload)
    }),
  adminDeletePathway: (id) =>
    request(`/api/pathways/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: buildHeaders({}, true)
    }),
  adminSyncOsm: () =>
    request('/api/admin/sync/osm', {
      method: 'POST',
      headers: buildHeaders({}, true)
    }),
  getSurveyRecords: () => request('/api/admin/survey/records', { headers: buildHeaders({}, true) }),
  createSurveyRecord: (formData) =>
    request('/api/admin/survey/records', {
      method: 'POST',
      headers: buildHeaders({}, true),
      body: formData
    }),
  approveSurveyRecord: (id) =>
    request(`/api/admin/survey/records/${encodeURIComponent(id)}/approve`, {
      method: 'PUT',
      headers: buildHeaders({}, true)
    }),
  exportCampusUrl: (format) => `${API_BASE}/api/admin/export?format=${format}`,

  // Buildings, Floors, Rooms & Indoor Survey Floor Editor
  getBuildings: () => request('/api/buildings'),
  getBuildingDetails: (buildingId) => request(`/api/buildings/${encodeURIComponent(buildingId)}`),
  getFloorLayout: (buildingId, floorId) =>
    request(`/api/buildings/${encodeURIComponent(buildingId)}/floors/${encodeURIComponent(floorId)}`),
  searchRooms: (q = '', roomType = '', buildingId = '') =>
    request(
      `/api/buildings/rooms/search?q=${encodeURIComponent(q)}&roomType=${encodeURIComponent(roomType)}&buildingId=${encodeURIComponent(buildingId)}`
    ),
  createFloor: (buildingId, payload) =>
    request(`/api/buildings/${encodeURIComponent(buildingId)}/floors`, {
      method: 'POST',
      headers: buildHeaders({ 'Content-Type': 'application/json' }, true),
      body: JSON.stringify(payload)
    }),
  createRoom: (buildingId, floorId, payload) =>
    request(`/api/buildings/${encodeURIComponent(buildingId)}/floors/${encodeURIComponent(floorId)}/rooms`, {
      method: 'POST',
      headers: buildHeaders({ 'Content-Type': 'application/json' }, true),
      body: JSON.stringify(payload)
    }),
  updateRoom: (buildingId, floorId, roomId, payload) =>
    request(
      `/api/buildings/${encodeURIComponent(buildingId)}/floors/${encodeURIComponent(floorId)}/rooms/${encodeURIComponent(roomId)}`,
      {
        method: 'PUT',
        headers: buildHeaders({ 'Content-Type': 'application/json' }, true),
        body: JSON.stringify(payload)
      }
    ),
  deleteRoom: (buildingId, floorId, roomId) =>
    request(
      `/api/buildings/${encodeURIComponent(buildingId)}/floors/${encodeURIComponent(floorId)}/rooms/${encodeURIComponent(roomId)}`,
      {
        method: 'DELETE',
        headers: buildHeaders({}, true)
      }
    ),

  // Official Faculty Directory & Cabin Assignment
  getFaculty: ({
    q = '',
    school = 'All',
    department = 'All',
    buildingId = 'All',
    floorId = 'All',
    status = 'All',
    verifiedOnly = false,
    page = 1,
    limit = 40
  } = {}) =>
    request(
      `/api/faculty?q=${encodeURIComponent(q)}&school=${encodeURIComponent(school)}&department=${encodeURIComponent(department)}&buildingId=${encodeURIComponent(buildingId)}&floorId=${encodeURIComponent(floorId)}&status=${encodeURIComponent(status)}&verifiedOnly=${verifiedOnly}&page=${page}&limit=${limit}`
    ),
  getFacultyMember: (facultyId) => request(`/api/faculty/${encodeURIComponent(facultyId)}`),
  verifyFacultyCabin: (facultyId, payload) =>
    request(`/api/faculty/${encodeURIComponent(facultyId)}/cabin`, {
      method: 'PUT',
      headers: buildHeaders({ 'Content-Type': 'application/json' }, true),
      body: JSON.stringify(payload)
    }),

  // Campus Chatbot Assistant & Crowd Advisory
  sendChatMessage: (payload) =>
    request('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    }),
  getCrowdStatus: (timeSlot = 'auto') =>
    request(`/api/navigation/crowd-status?timeSlot=${encodeURIComponent(timeSlot)}`),

  // 3-User Portal Auth (Visitor = guest/no auth, Student & Faculty = JWT login)
  getDemoAccounts: () => request('/api/auth/demo-accounts'),
  userMe: () => request('/api/auth/me', { headers: buildUserHeaders() }),
  userLogin: (payload) =>
    request('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    }),
  userLogout: () => request('/api/auth/logout', { method: 'POST' }),

  // Daily Walking Step Tracker & Goal
  getTodaySteps: () => request('/api/steps/today', { headers: buildUserHeaders() }),
  updateStepTarget: (targetSteps) =>
    request('/api/steps/target', {
      method: 'PUT',
      headers: buildUserHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ targetSteps })
    }),
  logWalkSteps: (payload) =>
    request('/api/steps/log', {
      method: 'POST',
      headers: buildUserHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(payload)
    }),

  // Experience Review & Star Ratings
  getReviews: (limit = 20) => request(`/api/reviews?limit=${limit}`),
  submitReview: (payload) =>
    request('/api/reviews', {
      method: 'POST',
      headers: buildUserHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(payload)
    }),
  adminDeleteReview: (reviewId) =>
    request(`/api/reviews/admin/${encodeURIComponent(reviewId)}`, {
      method: 'DELETE',
      headers: buildHeaders({}, true)
    })
};
