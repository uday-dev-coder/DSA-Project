import { useEffect, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  Building2,
  Camera,
  CheckCircle,
  ClipboardCheck,
  Compass,
  Crosshair,
  Download,
  Edit3,
  Eye,
  EyeOff,
  Lock,
  LogOut,
  MapPin,
  RefreshCw,
  Route,
  Search,
  Shield,
  Trash2,
  UserCheck,
  X
} from 'lucide-react';
import { api, resolveAssetUrl } from '../../services/api.js';

export default function AdminDashboard({
  isOpen = true,
  fullPage = true,
  initialRole = 'admin',
  onClose,
  locations = [],
  pathways = [],
  graphNodes = [],
  userPosition = null,
  isTrackingGps = false,
  onRequestGps,
  onDataChanged,
  onStartPlacementMode,
  onStartNodePickMode,
  initialPathNodes = null,
  initialFacultyForCabin = null
}) {
  const [user, setUser] = useState(null);
  const [loginRole, setLoginRole] = useState(initialRole === 'surveyor' ? 'surveyor' : 'admin');
  const [username, setUsername] = useState(initialRole === 'surveyor' ? 'surveyor' : 'admin');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loginError, setLoginError] = useState('');
  const [tab, setTab] = useState(initialRole === 'surveyor' ? 'survey' : 'overview');
  const [dashboardData, setDashboardData] = useState(null);
  const [reports, setReports] = useState([]);
  const [photoQueue, setPhotoQueue] = useState([]);
  const [surveyRecords, setSurveyRecords] = useState([]);
  const [osmSyncResult, setOsmSyncResult] = useState(null);
  const [statusMsg, setStatusMsg] = useState('');

  // Quick Filters
  const [locFilter, setLocFilter] = useState('');
  const [pathFilter, setPathFilter] = useState('');

  // Faculty Cabin Verification state
  const [buildingsList, setBuildingsList] = useState([]);
  const [departmentsList, setDepartmentsList] = useState([]);
  const [editingLoc, setEditingLoc] = useState(null);
  const [deptForm, setDeptForm] = useState({
    departmentId: '',
    name: '',
    shortName: '',
    schoolName: 'Presidency School of Management',
    buildingLocationId: 'school_of_management',
    floor: '',
    roomInfo: '',
    aliases: ''
  });
  const [editingDeptId, setEditingDeptId] = useState(null);
  const [pathDistanceDrafts, setPathDistanceDrafts] = useState({});
  const [facultyQuery, setFacultyQuery] = useState('');
  const [facultyFilters, setFacultyFilters] = useState({
    school: 'All',
    department: 'All',
    buildingId: 'All',
    floorId: 'All',
    status: 'All'
  });
  const [facultyMeta, setFacultyMeta] = useState({ schools: [], departments: [], floors: [] });
  const [facultyList, setFacultyList] = useState([]);
  const [cabinForm, setCabinForm] = useState({
    facultyId: '',
    facultyName: '',
    buildingId: 'school_of_management',
    floorId: 'som_f1',
    cabinNumber: '',
    department: '',
    verificationStatus: 'Verified'
  });

  // New location form
  const [newLoc, setNewLoc] = useState({
    locationId: '',
    officialName: '',
    category: 'Academic',
    description: ''
  });

  // Quick Building Photo Upload form (Admin / Surveyor)
  const [photoForm, setPhotoForm] = useState({
    locationId: '',
    caption: '',
    file: null
  });
  const [uploadingPhoto, setUploadingPhoto] = useState(false);

  // New pathway form
  const [newPath, setNewPath] = useState({
    fromNode: '',
    toNode: '',
    distanceMeters: ''
  });

  // Campus Survey form
  const [surveyTargetId, setSurveyTargetId] = useState('');
  const [surveyName, setSurveyName] = useState('');
  const [surveyNotes, setSurveyNotes] = useState('');
  const [surveyPhoto, setSurveyPhoto] = useState(null);
  const [walkTrack, setWalkTrack] = useState([]);
  const [isRecordingWalk, setIsRecordingWalk] = useState(false);

  useEffect(() => {
    if (initialRole === 'surveyor') {
      setLoginRole('surveyor');
      setUsername((prev) => (prev === 'admin' ? 'surveyor' : prev));
      setTab((prev) => (prev === 'overview' ? 'survey' : prev));
    }
  }, [initialRole]);

  useEffect(() => {
    if (initialPathNodes?.fromNode && initialPathNodes?.toNode) {
      setTab('pathways');
      setNewPath({
        fromNode: initialPathNodes.fromNode,
        toNode: initialPathNodes.toNode,
        distanceMeters: initialPathNodes.distanceMeters != null ? String(initialPathNodes.distanceMeters) : ''
      });
      setStatusMsg(
        `Picked nodes from map: ${initialPathNodes.fromNode} ↔ ${initialPathNodes.toNode}. Review and click Add Walkway Edge.`
      );
    }
  }, [initialPathNodes]);

  const loadFacultyList = async (qVal = facultyQuery, filters = facultyFilters) => {
    const res = await api.getFaculty({
      q: qVal,
      school: filters.school,
      department: filters.department,
      buildingId: filters.buildingId,
      floorId: filters.floorId,
      status: filters.status,
      limit: 30
    });
    setFacultyList(res.faculty || []);
    setFacultyMeta({
      schools: res.schools || [],
      departments: res.departments || [],
      floors: res.floors || []
    });
  };

  const loadAdminData = async () => {
    try {
      const [dash, rep, ph, srv, blds, depts] = await Promise.all([
        api.adminDashboard().catch(() => null),
        api.adminReports().catch(() => ({ reports: [] })),
        api.adminPhotoQueue().catch(() => ({ photos: [] })),
        api.getSurveyRecords().catch(() => ({ records: [] })),
        api.getBuildings().catch(() => ({ buildings: [] })),
        api.getDepartments().catch(() => ({ departments: [] }))
      ]);
      if (dash) setDashboardData(dash);
      setReports(rep?.reports || []);
      setPhotoQueue(ph?.photos || []);
      setSurveyRecords(srv?.records || []);
      setBuildingsList(blds?.buildings || []);
      setDepartmentsList(depts?.departments || []);
      await loadFacultyList().catch(() => {});
    } catch {
      // Preserve loaded panels cleanly
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    if (initialFacultyForCabin) {
      setTab('faculty');
      setCabinForm((prev) => ({
        ...prev,
        facultyId: initialFacultyForCabin.facultyId,
        facultyName: initialFacultyForCabin.name,
        buildingId: initialFacultyForCabin.buildingId || prev.buildingId,
        floorId: initialFacultyForCabin.floorId || prev.floorId,
        cabinNumber: initialFacultyForCabin.cabinNumber || '',
        department: initialFacultyForCabin.department || initialFacultyForCabin.school,
        verificationStatus: initialFacultyForCabin.verificationStatus === 'Verified' ? 'Verified' : 'Provisional'
      }));
    }
    api
      .adminMe()
      .then((res) => {
        setUser(res.user);
        if (res.user?.role === 'surveyor' && !initialFacultyForCabin && !initialPathNodes) {
          setTab('survey');
        }
        loadAdminData();
      })
      .catch(() => setUser(null));
  }, [isOpen, initialFacultyForCabin]);

  // Append GPS points while Survey Walk Mode is active
  useEffect(() => {
    if (!isRecordingWalk || !userPosition) return;
    setWalkTrack((prev) => {
      const last = prev[prev.length - 1];
      if (last && last[0] === userPosition.latitude && last[1] === userPosition.longitude) {
        return prev;
      }
      return [...prev, [userPosition.latitude, userPosition.longitude]];
    });
  }, [isRecordingWalk, userPosition]);

  if (!isOpen) return null;

  const handleLogin = async (e) => {
    e.preventDefault();
    setLoginError('');
    try {
      const res = await api.adminLogin({ username, password });
      sessionStorage.setItem('pm_auth_token', res.token);
      setUser(res.user);
      setPassword('');
      if (res.user?.role === 'surveyor' && !initialFacultyForCabin && !initialPathNodes) {
        setTab('survey');
      } else if (tab === 'survey' && res.user?.role === 'admin' && initialRole !== 'surveyor') {
        setTab('overview');
      }
      await loadAdminData();
    } catch (err) {
      setLoginError(err.message);
    }
  };

  const handleLogout = async () => {
    await api.adminLogout();
    sessionStorage.removeItem('pm_auth_token');
    setUser(null);
  };

  const handlePathwayUpdate = async (edgeId, patch) => {
    try {
      await api.adminUpdatePathway(edgeId, patch);
      setStatusMsg(`Updated pathway ${edgeId}`);
      await onDataChanged?.();
      await loadAdminData();
    } catch (err) {
      setStatusMsg(`Error: ${err.message}`);
    }
  };

  const handleCreatePathway = async (e) => {
    e.preventDefault();
    const nA = graphNodes.find((n) => n.nodeId === newPath.fromNode);
    const nB = graphNodes.find((n) => n.nodeId === newPath.toNode);
    if (!nA || !nB) {
      setStatusMsg('Error: Please select both start and end graph nodes.');
      return;
    }
    if (nA.nodeId === nB.nodeId) {
      setStatusMsg('Error: Start and end nodes cannot be the same node.');
      return;
    }
    try {
      await api.adminCreatePathway({
        fromNode: nA.nodeId,
        toNode: nB.nodeId,
        geometry: [
          [nA.latitude, nA.longitude],
          [nB.latitude, nB.longitude]
        ],
        distanceMeters: newPath.distanceMeters ? Number(newPath.distanceMeters) : undefined
      });
      setNewPath({ fromNode: '', toNode: '', distanceMeters: '' });
      setStatusMsg('New pathway segment saved to campus graph.');
      await onDataChanged?.();
      await loadAdminData();
    } catch (err) {
      setStatusMsg(`Error: ${err.message}`);
    }
  };

  const handleCreateLocation = async (e) => {
    e.preventDefault();
    try {
      await api.adminCreateLocation(newLoc);
      const createdId = newLoc.locationId;
      const createdName = newLoc.officialName;
      setNewLoc({ locationId: '', officialName: '', category: 'Academic', description: '' });
      await onDataChanged?.();
      setStatusMsg(`Created "${createdName}". Switching to map to place pin...`);
      onStartPlacementMode?.(createdId, createdName);
    } catch (err) {
      setStatusMsg(`Error: ${err.message}`);
    }
  };

  const handleUploadLocationPhoto = async (e) => {
    e.preventDefault();
    if (!photoForm.locationId || !photoForm.caption.trim() || !photoForm.file) {
      setStatusMsg('Error: Select a building/location, enter a caption, and attach an image.');
      return;
    }
    setUploadingPhoto(true);
    try {
      const fd = new FormData();
      fd.append('locationId', photoForm.locationId);
      fd.append('caption', photoForm.caption.trim());
      fd.append('photo', photoForm.file);
      const res = await api.uploadPhoto(fd);
      setPhotoForm({ locationId: '', caption: '', file: null });
      setStatusMsg(res.message || 'Building photograph uploaded.');
      await onDataChanged?.();
      await loadAdminData();
    } catch (err) {
      setStatusMsg(`Photo Upload Error: ${err.message}`);
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleMarkVerified = async (loc) => {
    try {
      await api.adminUpdateLocation(loc.locationId, { markVerified: true });
      await onDataChanged?.();
      await loadAdminData();
      setStatusMsg(`Marked "${loc.officialName}" as Verified.`);
    } catch (err) {
      setStatusMsg(`Error: ${err.message}`);
    }
  };

  const handleReviewReport = async (reportId, status) => {
    try {
      await api.adminReviewReport(reportId, { status });
      await onDataChanged?.();
      await loadAdminData();
      setStatusMsg(`Report ${reportId} marked ${status}.`);
    } catch (err) {
      setStatusMsg(`Error: ${err.message}`);
    }
  };

  const handleModeratePhoto = async (id, verificationStatus) => {
    try {
      await api.adminModeratePhoto(id, { verificationStatus });
      await loadAdminData();
      setStatusMsg(`Photo ${verificationStatus}.`);
    } catch (err) {
      setStatusMsg(`Error: ${err.message}`);
    }
  };

  const handleDeleteReview = async (reviewId) => {
    try {
      await api.adminDeleteReview(reviewId);
      await loadAdminData();
      setStatusMsg(`Removed review ${reviewId}.`);
    } catch (err) {
      setStatusMsg(`Error: ${err.message}`);
    }
  };

  const handleSaveLocationEdit = async (e) => {
    e.preventDefault();
    if (!editingLoc) return;
    try {
      await api.adminUpdateLocation(editingLoc.locationId, {
        officialName: editingLoc.officialName,
        category: editingLoc.category,
        description: editingLoc.description,
        openingHours: editingLoc.openingHours
      });
      setStatusMsg(`Updated building/location "${editingLoc.officialName}".`);
      setEditingLoc(null);
      await onDataChanged?.();
      await loadAdminData();
    } catch (err) {
      setStatusMsg(`Error: ${err.message}`);
    }
  };

  const handleDeleteLocation = async (loc) => {
    try {
      await api.adminDeleteLocation(loc.locationId);
      setStatusMsg(`Deleted location "${loc.officialName}".`);
      await onDataChanged?.();
      await loadAdminData();
    } catch (err) {
      setStatusMsg(`Error: ${err.message}`);
    }
  };

  const handleSaveDepartment = async (e) => {
    e.preventDefault();
    try {
      if (editingDeptId) {
        await api.adminUpdateDepartment(editingDeptId, deptForm);
        setStatusMsg(`Updated department "${deptForm.name}".`);
        setEditingDeptId(null);
      } else {
        await api.adminCreateDepartment(deptForm);
        setStatusMsg(`Created department "${deptForm.name}".`);
      }
      setDeptForm({
        departmentId: '',
        name: '',
        shortName: '',
        schoolName: 'Presidency School of Management',
        buildingLocationId: 'school_of_management',
        floor: '',
        roomInfo: '',
        aliases: ''
      });
      await onDataChanged?.();
      await loadAdminData();
    } catch (err) {
      setStatusMsg(`Error: ${err.message}`);
    }
  };

  const handleDeleteDepartment = async (dept) => {
    try {
      await api.adminDeleteDepartment(dept.departmentId);
      setStatusMsg(`Deleted department "${dept.name}".`);
      await onDataChanged?.();
      await loadAdminData();
    } catch (err) {
      setStatusMsg(`Error: ${err.message}`);
    }
  };

  const handleDeletePathway = async (edgeId) => {
    try {
      await api.adminDeletePathway(edgeId);
      setStatusMsg(`Deleted pathway ${edgeId}.`);
      await onDataChanged?.();
      await loadAdminData();
    } catch (err) {
      setStatusMsg(`Error: ${err.message}`);
    }
  };

  const handleOsmSync = async () => {
    setStatusMsg('Syncing with OpenStreetMap API (read-only validation)...');
    try {
      const res = await api.adminSyncOsm();
      setOsmSyncResult(res);
      setStatusMsg(`OSM sync completed: ${res.totalOsmElements} elements scanned; ${res.protectedVerifiedCount} verified records protected.`);
    } catch (err) {
      setStatusMsg(`OSM Sync Error: ${err.message}`);
    }
  };

  const handleSubmitLocationSurvey = async (e) => {
    e.preventDefault();
    if (!userPosition) {
      setStatusMsg('Enable live GPS first to capture accurate entrance coordinates.');
      return;
    }
    try {
      const fd = new FormData();
      fd.append('recordType', 'Location');
      fd.append('targetId', surveyTargetId);
      fd.append('name', surveyName || surveyTargetId);
      fd.append('capturedLatitude', String(userPosition.latitude));
      fd.append('capturedLongitude', String(userPosition.longitude));
      fd.append('gpsAccuracyMeters', String(userPosition.accuracy));
      fd.append('measurementMethod', 'Walked GPS Track');
      fd.append('notes', surveyNotes);
      if (surveyPhoto) fd.append('photo', surveyPhoto);

      await api.createSurveyRecord(fd);
      setSurveyName('');
      setSurveyNotes('');
      setSurveyPhoto(null);
      await loadAdminData();
      setStatusMsg('GPS survey point captured and queued for approval.');
    } catch (err) {
      setStatusMsg(`Survey Error: ${err.message}`);
    }
  };

  const handleSubmitWalkedPathway = async () => {
    if (walkTrack.length < 2) {
      setStatusMsg('Walk along a pathway with GPS active until at least 2 points are recorded.');
      return;
    }
    try {
      const fd = new FormData();
      fd.append('recordType', 'Pathway');
      fd.append('name', surveyName || 'Walked Campus Pathway');
      fd.append('geometry', JSON.stringify(walkTrack));
      fd.append('gpsAccuracyMeters', String(userPosition?.accuracy || 0));
      fd.append('measurementMethod', 'Walked GPS Track');
      fd.append('notes', surveyNotes);
      await api.createSurveyRecord(fd);
      setIsRecordingWalk(false);
      setWalkTrack([]);
      await loadAdminData();
      setStatusMsg('Walked pathway geometry saved to survey records.');
    } catch (err) {
      setStatusMsg(`Error: ${err.message}`);
    }
  };

  const handleApproveSurvey = async (surveyId) => {
    try {
      await api.approveSurveyRecord(surveyId);
      await onDataChanged?.();
      await loadAdminData();
      setStatusMsg('Survey record approved and applied to verified campus database.');
    } catch (err) {
      setStatusMsg(`Error: ${err.message}`);
    }
  };

  const handleVerifyFacultyCabin = async (e) => {
    e.preventDefault();
    if (!cabinForm.facultyId || !cabinForm.buildingId || !cabinForm.floorId || !cabinForm.cabinNumber) {
      setStatusMsg('Error: Select a faculty member, building, floor, and enter cabin number.');
      return;
    }
    try {
      await api.verifyFacultyCabin(cabinForm.facultyId, {
        buildingId: cabinForm.buildingId,
        floorId: cabinForm.floorId,
        cabinNumber: cabinForm.cabinNumber,
        department: cabinForm.department,
        verificationStatus: cabinForm.verificationStatus || 'Verified'
      });
      setStatusMsg(
        `${cabinForm.verificationStatus === 'Verified' ? 'Verified' : 'Assigned provisional'} cabin ${cabinForm.cabinNumber} for ${cabinForm.facultyName || cabinForm.facultyId}.`
      );
      await onDataChanged?.();
      await loadAdminData();
    } catch (err) {
      setStatusMsg(`Error: ${err.message}`);
    }
  };

  const pendingModCount =
    reports.filter((r) => r.status === 'Pending').length +
    photoQueue.filter((p) => p.verificationStatus === 'Pending').length;

  const filteredLocations = locations.filter((l) => {
    const q = locFilter.trim().toLowerCase();
    if (!q) return true;
    return (
      l.officialName?.toLowerCase().includes(q) ||
      l.locationId?.toLowerCase().includes(q) ||
      l.category?.toLowerCase().includes(q)
    );
  });

  const filteredPathways = pathways.filter((p) => {
    const q = pathFilter.trim().toLowerCase();
    if (!q) return true;
    return (
      p.edgeId?.toLowerCase().includes(q) ||
      p.fromNode?.toLowerCase().includes(q) ||
      p.toNode?.toLowerCase().includes(q) ||
      p.status?.toLowerCase().includes(q)
    );
  });

  // =========================================================
  // DEDICATED FULL-PAGE SIGN IN VIEW FOR ADMIN & FIELD SURVEYOR
  // =========================================================
  if (!user) {
    return (
      <div className={fullPage ? 'pm-admin-auth-page' : 'pm-modal-backdrop'} onClick={fullPage ? undefined : onClose}>
        <div className="pm-admin-auth-shell" onClick={(e) => e.stopPropagation()}>
          <div className="pm-admin-auth-hero">
            <div className="pm-brand-row">
              <div className="pm-brand-badge">
                <Shield size={22} color="#fff" />
              </div>
              <div>
                <h1 className="pm-brand-title" style={{ color: '#fff' }}>Presidency Maps</h1>
                <p className="pm-brand-sub" style={{ color: '#dbeafe' }}>
                  GIS Administration &amp; Campus Field Survey Portal
                </p>
              </div>
            </div>

            <h2>Campus Operations &amp; Survey Verification Center</h2>
            <p className="pm-admin-hero-lead">
              Dedicated governance console for Presidency University Bengaluru GIS Administrators and Field Surveyors.
            </p>

            <div className="pm-admin-role-cards">
              <div className={`pm-admin-role-info ${loginRole === 'admin' ? 'active' : ''}`}>
                <Shield size={18} />
                <div>
                  <strong>Campus Administrator (admin)</strong>
                  <span>Manage buildings, departments, pathways, photos, reports, faculty cabins &amp; analytics.</span>
                </div>
              </div>
              <div className={`pm-admin-role-info ${loginRole === 'surveyor' ? 'active' : ''}`}>
                <ClipboardCheck size={18} />
                <div>
                  <strong>Campus Field Surveyor (surveyor)</strong>
                  <span>Walk campus entrances &amp; pathways with live GPS to capture verified coordinates &amp; photos.</span>
                </div>
              </div>
            </div>

            <div className="pm-admin-hero-footer">
              <button type="button" className="pm-btn-white-outline" onClick={onClose}>
                <ArrowLeft size={15} /> Back to Campus Map
              </button>
              <span className="pm-hero-gps-pill">
                <Crosshair size={13} />
                {userPosition ? `GPS Ready (±${userPosition.accuracy}m)` : 'GPS Standby'}
              </span>
            </div>
          </div>

          <div className="pm-admin-auth-card">
            <div className="pm-login-form-top">
              <button type="button" className="pm-login-back-link" onClick={onClose}>
                <ArrowLeft size={15} /> Return to Map
              </button>
              <span className="pm-sub-badge">{loginRole === 'surveyor' ? 'Field Survey Mode' : 'Admin Mode'}</span>
            </div>

            <h3>Sign In to Operations Console</h3>
            <p className="pm-login-sub">
              Authenticate with role credentials configured in server environment variables.
            </p>

            <div className="pm-login-role-switch" role="tablist" aria-label="Operations Account Role">
              <button
                type="button"
                role="tab"
                aria-selected={loginRole === 'admin'}
                className={`pm-login-role-btn ${loginRole === 'admin' ? 'active' : ''}`}
                onClick={() => {
                  setLoginRole('admin');
                  setUsername('admin');
                  setLoginError('');
                }}
              >
                <Shield size={16} /> Administrator
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={loginRole === 'surveyor'}
                className={`pm-login-role-btn ${loginRole === 'surveyor' ? 'active' : ''}`}
                onClick={() => {
                  setLoginRole('surveyor');
                  setUsername('surveyor');
                  setLoginError('');
                }}
              >
                <ClipboardCheck size={16} /> Field Surveyor
              </button>
            </div>

            {loginError && <div className="pm-error-box">{loginError}</div>}

            <form onSubmit={handleLogin} className="pm-login-form">
              <div className="pm-login-field">
                <label>Username</label>
                <input
                  type="text"
                  placeholder={loginRole === 'surveyor' ? 'surveyor' : 'admin'}
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  required
                />
              </div>
              <div className="pm-login-field">
                <label>Password</label>
                <div className="pm-login-pass-wrap">
                  <Lock size={15} className="pm-pass-ico" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    placeholder={`Enter ${loginRole} password`}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                  />
                  <button
                    type="button"
                    className="pm-pass-eye"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                </div>
              </div>
              <button type="submit" className="pm-btn-primary pm-btn-pill-lg">
                Sign In as {loginRole === 'surveyor' ? 'Field Surveyor' : 'Administrator'}
              </button>
            </form>
          </div>
        </div>
      </div>
    );
  }

  // =========================================================
  // AUTHENTICATED FULL-PAGE ADMIN & FIELD SURVEYOR WORKSPACE
  // =========================================================
  const navItems = [
    { id: 'overview', label: 'Quality & Analytics', Icon: Activity },
    { id: 'survey', label: 'Field Survey & GPS', Icon: ClipboardCheck },
    { id: 'locations', label: `Buildings (${locations.length})`, Icon: MapPin },
    { id: 'departments', label: `Departments (${departmentsList.length})`, Icon: Building2 },
    { id: 'pathways', label: `Pathways (${pathways.length})`, Icon: Route },
    { id: 'moderation', label: `Moderation (${pendingModCount})`, Icon: CheckCircle },
    { id: 'faculty', label: 'Faculty Cabins', Icon: UserCheck }
  ];

  return (
    <div className={fullPage ? 'pm-admin-page' : 'pm-modal-backdrop'}>
      {/* Sticky Top Header Bar */}
      <header className="pm-admin-topbar">
        <div className="pm-admin-top-left">
          <button type="button" className="pm-btn-secondary pm-btn-sm" onClick={onClose}>
            <ArrowLeft size={15} /> Campus Map
          </button>
          <div className="pm-admin-top-title">
            <Shield size={18} color="#1a73e8" />
            <div>
              <strong>Presidency Maps — {user.role === 'surveyor' ? 'Field Surveyor Console' : 'Admin & Survey Console'}</strong>
              <small>Signed in as {user.displayName || user.username}</small>
            </div>
          </div>
        </div>

        <div className="pm-admin-top-right">
          <span className={`pm-role-pill ${user.role}`}>
            {user.role === 'surveyor' ? 'FIELD SURVEYOR' : 'ADMINISTRATOR'}
          </span>
          <button
            type="button"
            className={`pm-btn-sm ${userPosition ? 'active-gps' : ''}`}
            onClick={() => onRequestGps?.()}
            title="Enable or refresh device GPS coordinates for surveys"
          >
            <Crosshair size={14} />
            {userPosition ? `${userPosition.latitude.toFixed(5)}, ${userPosition.longitude.toFixed(5)} (±${userPosition.accuracy}m)` : isTrackingGps ? 'Locating GPS...' : 'Enable GPS'}
          </button>
          <button type="button" className="pm-btn-sm" onClick={handleLogout}>
            <LogOut size={14} /> Logout
          </button>
          {!fullPage && (
            <button type="button" className="pm-icon-ghost" onClick={onClose}>
              <X size={18} />
            </button>
          )}
        </div>
      </header>

      {/* Main Split Shell: Left Navigation Rail (Desktop) + Content Canvas */}
      <div className="pm-admin-shell">
        <nav className="pm-admin-rail" aria-label="Admin & Surveyor Navigation">
          {navItems.map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              className={`pm-admin-rail-btn ${tab === id ? 'active' : ''}`}
              onClick={() => setTab(id)}
            >
              <Icon size={16} />
              <span>{label}</span>
            </button>
          ))}
        </nav>

        <main className="pm-admin-workspace">
          {statusMsg && <div className="pm-inline-notice">{statusMsg}</div>}

          {/* TAB 1: QUALITY & ANALYTICS */}
          {tab === 'overview' && dashboardData && (
            <div className="pm-admin-panel">
              <div className="pm-stat-grid">
                <div className="pm-stat-card">
                  <strong>{dashboardData.dataQuality.locations.verified}</strong>
                  <span>Verified Locations</span>
                </div>
                <div className="pm-stat-card">
                  <strong>{dashboardData.dataQuality.locations.estimated}</strong>
                  <span>Estimated Locations</span>
                </div>
                <div className="pm-stat-card warn">
                  <strong>{dashboardData.dataQuality.locations.pendingVerification}</strong>
                  <span>Pending Survey</span>
                </div>
                <div className="pm-stat-card">
                  <strong>{dashboardData.dataQuality.pathways.open}/{dashboardData.dataQuality.pathways.total}</strong>
                  <span>Open Pathways</span>
                </div>
                <div className="pm-stat-card">
                  <strong>{dashboardData.dataQuality.indoorAndDirectory?.buildingsTotal ?? buildingsList.length} / {dashboardData.dataQuality.indoorAndDirectory?.floorsTotal ?? 0}</strong>
                  <span>Buildings / Floors</span>
                </div>
                <div className="pm-stat-card">
                  <strong>{dashboardData.dataQuality.indoorAndDirectory?.facultyVerified ?? 0} / {dashboardData.dataQuality.indoorAndDirectory?.facultyTotal ?? 0}</strong>
                  <span>Verified Cabins / Faculty</span>
                </div>
                <div className="pm-stat-card warn">
                  <strong>{dashboardData.dataQuality.indoorAndDirectory?.facultyProvisional ?? 0}</strong>
                  <span>Provisional Demo Cabins</span>
                </div>
                <div className="pm-stat-card">
                  <strong>{dashboardData.analytics.totalNavigationSessions}</strong>
                  <span>Dijkstra Sessions</span>
                </div>
                <div className="pm-stat-card">
                  <strong>{dashboardData.analytics.totalReroutes ?? 0}</strong>
                  <span>Deviation Reroutes</span>
                </div>
                <div className="pm-stat-card">
                  <strong>{dashboardData.analytics.avgRouteDistanceMeters ?? 0} m</strong>
                  <span>Avg Route Distance</span>
                </div>
                <div className="pm-stat-card">
                  <strong>{dashboardData.reviewSummary?.averageRating ?? 0} ★</strong>
                  <span>Avg Experience Rating</span>
                </div>
                <div className="pm-stat-card warn">
                  <strong>{dashboardData.dataQuality.locations.conflictingRecords}</strong>
                  <span>Map Conflicts Flagged</span>
                </div>
              </div>

              <div className="pm-two-col">
                <div className="pm-card-section">
                  <h4>Top Navigated Destinations</h4>
                  {dashboardData.analytics.popularDestinations.length === 0 ? (
                    <small>No navigation sessions recorded yet.</small>
                  ) : (
                    dashboardData.analytics.popularDestinations.map((d) => (
                      <div key={d.locationId} className="pm-list-row">
                        <span>{d.officialName}</span>
                        <b>{d.popularityCount} trips</b>
                      </div>
                    ))
                  )}
                </div>
                <div className="pm-card-section">
                  <h4>Frequently Searched Facilities</h4>
                  {dashboardData.analytics.topSearched.length === 0 ? (
                    <small>No searches logged yet.</small>
                  ) : (
                    dashboardData.analytics.topSearched.map((s) => (
                      <div key={s.locationId} className="pm-list-row">
                        <span>{s.officialName}</span>
                        <b>{s.searchCount} searches</b>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: LOCATIONS & BUILDING PHOTOS */}
          {tab === 'locations' && (
            <div className="pm-admin-panel">
              <div className="pm-two-col">
                {user.role === 'admin' && (
                  <form onSubmit={handleCreateLocation} className="pm-card-section pm-form-stack">
                    <h4>Add New Campus Building / Location</h4>
                    <input
                      type="text"
                      placeholder="Unique ID (e.g. robotics_lab)"
                      value={newLoc.locationId}
                      onChange={(e) => setNewLoc({ ...newLoc, locationId: e.target.value })}
                      required
                    />
                    <input
                      type="text"
                      placeholder="Official Name"
                      value={newLoc.officialName}
                      onChange={(e) => setNewLoc({ ...newLoc, officialName: e.target.value })}
                      required
                    />
                    <select
                      value={newLoc.category}
                      onChange={(e) => setNewLoc({ ...newLoc, category: e.target.value })}
                    >
                      <option value="Academic">Academic</option>
                      <option value="Administrative">Administrative</option>
                      <option value="Facility">Facility</option>
                      <option value="Dining">Dining</option>
                      <option value="Sports">Sports</option>
                      <option value="Parking">Parking</option>
                      <option value="Health">Health</option>
                    </select>
                    <button type="submit" className="pm-btn-primary">Create &amp; Place Pin on Map</button>
                  </form>
                )}

                <form onSubmit={handleUploadLocationPhoto} className="pm-card-section pm-form-stack">
                  <h4><Camera size={15} style={{ verticalAlign: 'middle' }} /> Upload Verified Building Photo</h4>
                  <select
                    value={photoForm.locationId}
                    onChange={(e) => setPhotoForm({ ...photoForm, locationId: e.target.value })}
                    required
                  >
                    <option value="">Choose building / facility...</option>
                    {locations.map((l) => (
                      <option key={l.locationId} value={l.locationId}>{l.officialName}</option>
                    ))}
                  </select>
                  <input
                    type="text"
                    placeholder="Photo caption (e.g. SOM South Entrance)"
                    value={photoForm.caption}
                    onChange={(e) => setPhotoForm({ ...photoForm, caption: e.target.value })}
                    required
                  />
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={(e) => setPhotoForm({ ...photoForm, file: e.target.files?.[0] || null })}
                    required
                  />
                  <button type="submit" className="pm-btn-primary" disabled={uploadingPhoto}>
                    {uploadingPhoto ? 'Uploading...' : user.role === 'admin' ? 'Upload & Publish Photo' : 'Submit Photo for Approval'}
                  </button>
                </form>
              </div>

              {user.role === 'admin' && editingLoc && (
                <form onSubmit={handleSaveLocationEdit} className="pm-card-section pm-form-grid">
                  <h4 style={{ gridColumn: '1 / -1', margin: 0 }}>Edit Building / Location: {editingLoc.locationId}</h4>
                  <input
                    type="text"
                    placeholder="Official Name"
                    value={editingLoc.officialName}
                    onChange={(e) => setEditingLoc({ ...editingLoc, officialName: e.target.value })}
                    required
                  />
                  <select
                    value={editingLoc.category}
                    onChange={(e) => setEditingLoc({ ...editingLoc, category: e.target.value })}
                  >
                    <option value="Academic">Academic</option>
                    <option value="Administrative">Administrative</option>
                    <option value="Facility">Facility</option>
                    <option value="Dining">Dining</option>
                    <option value="Sports">Sports</option>
                    <option value="Parking">Parking</option>
                    <option value="Health">Health</option>
                    <option value="Entrance">Entrance</option>
                    <option value="Landmark">Landmark</option>
                  </select>
                  <input
                    type="text"
                    placeholder="Opening hours (e.g. 8:30 AM - 5:30 PM)"
                    value={editingLoc.openingHours || ''}
                    onChange={(e) => setEditingLoc({ ...editingLoc, openingHours: e.target.value })}
                  />
                  <input
                    type="text"
                    placeholder="Description"
                    value={editingLoc.description || ''}
                    onChange={(e) => setEditingLoc({ ...editingLoc, description: e.target.value })}
                  />
                  <div className="pm-inline-row">
                    <button type="submit" className="pm-btn-sm-primary">Save Changes</button>
                    <button type="button" className="pm-btn-sm" onClick={() => setEditingLoc(null)}>Cancel</button>
                  </div>
                </form>
              )}

              <div className="pm-card-section">
                <div className="pm-inline-row" style={{ justifyContent: 'space-between', marginBottom: 10 }}>
                  <h4 style={{ margin: 0 }}>Campus Locations ({filteredLocations.length})</h4>
                  <div className="pm-search-inline">
                    <Search size={14} />
                    <input
                      type="text"
                      placeholder="Filter buildings..."
                      value={locFilter}
                      onChange={(e) => setLocFilter(e.target.value)}
                    />
                  </div>
                </div>
                <div className="pm-table-list">
                  {filteredLocations.map((loc) => (
                    <div key={loc.locationId} className="pm-list-row">
                      <div>
                        <strong>{loc.officialName}</strong>{' '}
                        <span className="pm-sub-badge">{loc.provenance?.verificationStatus}</span>
                        <div className="pm-sub-meta">
                          {loc.latitude != null ? `${loc.latitude.toFixed(5)}, ${loc.longitude.toFixed(5)}` : 'Missing coordinates'} • {loc.provenance?.source}
                        </div>
                      </div>
                      {user.role === 'admin' && (
                        <div className="pm-inline-row">
                          <button
                            type="button"
                            className="pm-btn-sm"
                            onClick={() => setEditingLoc({ ...loc })}
                          >
                            <Edit3 size={12} /> Edit
                          </button>
                          <button
                            type="button"
                            className="pm-btn-sm"
                            onClick={() => onStartPlacementMode?.(loc.locationId, loc.officialName)}
                          >
                            Set Pin on Map
                          </button>
                          {loc.provenance?.verificationStatus !== 'Verified' && loc.latitude != null && (
                            <button
                              type="button"
                              className="pm-btn-sm-primary"
                              onClick={() => handleMarkVerified(loc)}
                            >
                              Verify
                            </button>
                          )}
                          <button
                            type="button"
                            className="pm-btn-danger-sm"
                            onClick={() => handleDeleteLocation(loc)}
                            title="Delete building/location"
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* TAB 2B: DEPARTMENTS CRUD */}
          {tab === 'departments' && (
            <div className="pm-admin-panel">
              {user.role === 'admin' && (
                <form onSubmit={handleSaveDepartment} className="pm-card-section pm-form-grid">
                  <h4 style={{ gridColumn: '1 / -1', margin: 0 }}>
                    {editingDeptId ? `Edit Department: ${editingDeptId}` : 'Add Campus Department'}
                  </h4>
                  <input
                    type="text"
                    placeholder="Department Name (e.g. Robotics & AI)"
                    value={deptForm.name}
                    onChange={(e) => setDeptForm({ ...deptForm, name: e.target.value })}
                    required
                  />
                  <input
                    type="text"
                    placeholder="Short Code (e.g. RAI)"
                    value={deptForm.shortName}
                    onChange={(e) => setDeptForm({ ...deptForm, shortName: e.target.value })}
                  />
                  <input
                    type="text"
                    placeholder="School Name"
                    value={deptForm.schoolName}
                    onChange={(e) => setDeptForm({ ...deptForm, schoolName: e.target.value })}
                    required
                  />
                  <select
                    value={deptForm.buildingLocationId}
                    onChange={(e) => setDeptForm({ ...deptForm, buildingLocationId: e.target.value })}
                    required
                  >
                    {locations.map((l) => (
                      <option key={l.locationId} value={l.locationId}>{l.officialName}</option>
                    ))}
                  </select>
                  <input
                    type="text"
                    placeholder="Floor (e.g. Second Floor)"
                    value={deptForm.floor}
                    onChange={(e) => setDeptForm({ ...deptForm, floor: e.target.value })}
                  />
                  <input
                    type="text"
                    placeholder="Aliases (comma-separated)"
                    value={deptForm.aliases}
                    onChange={(e) => setDeptForm({ ...deptForm, aliases: e.target.value })}
                  />
                  <div className="pm-inline-row">
                    <button type="submit" className="pm-btn-primary">
                      {editingDeptId ? 'Update Department' : 'Add Department'}
                    </button>
                    {editingDeptId && (
                      <button
                        type="button"
                        className="pm-btn-sm"
                        onClick={() => {
                          setEditingDeptId(null);
                          setDeptForm({
                            departmentId: '',
                            name: '',
                            shortName: '',
                            schoolName: 'Presidency School of Management',
                            buildingLocationId: 'school_of_management',
                            floor: '',
                            roomInfo: '',
                            aliases: ''
                          });
                        }}
                      >
                        Cancel
                      </button>
                    )}
                  </div>
                </form>
              )}

              <div className="pm-card-section">
                <div className="pm-table-list">
                  {departmentsList.map((dept) => (
                    <div key={dept.departmentId} className="pm-list-row">
                      <div>
                        <strong>{dept.shortName ? `${dept.shortName} — ` : ''}{dept.name}</strong>
                        <div className="pm-sub-meta">
                          {dept.schoolName} • Building: <b>{dept.buildingLocationId}</b> • {dept.floor}
                        </div>
                      </div>
                      {user.role === 'admin' && (
                        <div className="pm-inline-row">
                          <button
                            type="button"
                            className="pm-btn-sm"
                            onClick={() => {
                              setEditingDeptId(dept.departmentId);
                              setDeptForm({
                                departmentId: dept.departmentId,
                                name: dept.name || '',
                                shortName: dept.shortName || '',
                                schoolName: dept.schoolName || '',
                                buildingLocationId: dept.buildingLocationId || 'school_of_management',
                                floor: dept.floor || '',
                                roomInfo: dept.roomInfo || '',
                                aliases: Array.isArray(dept.aliases) ? dept.aliases.join(', ') : ''
                              });
                            }}
                          >
                            <Edit3 size={12} /> Edit
                          </button>
                          <button
                            type="button"
                            className="pm-btn-danger-sm"
                            onClick={() => handleDeleteDepartment(dept)}
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: LIVE PATHWAYS */}
          {tab === 'pathways' && (
            <div className="pm-admin-panel">
              {user.role === 'admin' && (
                <form onSubmit={handleCreatePathway} className="pm-card-section pm-form-grid">
                  <div className="pm-inline-row" style={{ justifyContent: 'space-between', gridColumn: '1 / -1' }}>
                    <h4 style={{ margin: 0 }}>Connect Two Graph Nodes</h4>
                    {onStartNodePickMode && (
                      <button
                        type="button"
                        className="pm-btn-sm"
                        onClick={() => onStartNodePickMode()}
                      >
                        <MapPin size={13} /> Pick 2 Nodes on Map
                      </button>
                    )}
                  </div>
                  <select
                    value={newPath.fromNode}
                    onChange={(e) => setNewPath({ ...newPath, fromNode: e.target.value })}
                    required
                  >
                    <option value="">From Node...</option>
                    {graphNodes.map((n) => (
                      <option key={n.nodeId} value={n.nodeId}>{n.name} ({n.nodeId})</option>
                    ))}
                  </select>
                  <select
                    value={newPath.toNode}
                    onChange={(e) => setNewPath({ ...newPath, toNode: e.target.value })}
                    required
                  >
                    <option value="">To Node...</option>
                    {graphNodes.map((n) => (
                      <option key={n.nodeId} value={n.nodeId}>{n.name} ({n.nodeId})</option>
                    ))}
                  </select>
                  <input
                    type="number"
                    step="0.1"
                    placeholder="Measured distance (m, optional)"
                    value={newPath.distanceMeters}
                    onChange={(e) => setNewPath({ ...newPath, distanceMeters: e.target.value })}
                  />
                  <button type="submit" className="pm-btn-primary">Add Walkway Edge</button>
                </form>
              )}

              <div className="pm-card-section">
                <div className="pm-inline-row" style={{ justifyContent: 'space-between', marginBottom: 10 }}>
                  <h4 style={{ margin: 0 }}>Walkway Edges ({filteredPathways.length})</h4>
                  <div className="pm-search-inline">
                    <Search size={14} />
                    <input
                      type="text"
                      placeholder="Search edge, node, status..."
                      value={pathFilter}
                      onChange={(e) => setPathFilter(e.target.value)}
                    />
                  </div>
                </div>
                <div className="pm-table-list">
                  {filteredPathways.map((pw) => (
                    <div key={pw.edgeId} className="pm-list-row">
                      <div>
                        <strong>{pw.edgeId}</strong> ({pw.distanceMeters} m)
                        <div className="pm-sub-meta">{pw.fromNode} ↔ {pw.toNode} • {pw.status}</div>
                      </div>
                      {user.role === 'admin' && (
                        <div className="pm-inline-row">
                          <div className="pm-inline-row" style={{ gap: 4 }}>
                            <input
                              type="number"
                              step="0.5"
                              style={{ width: 72, padding: '4px 6px', fontSize: 12, borderRadius: 6, border: '1px solid #dadce0' }}
                              value={pathDistanceDrafts[pw.edgeId] ?? pw.distanceMeters}
                              onChange={(e) =>
                                setPathDistanceDrafts((prev) => ({ ...prev, [pw.edgeId]: e.target.value }))
                              }
                              title="Pathway distance in meters"
                            />
                            <button
                              type="button"
                              className="pm-btn-sm"
                              onClick={() => {
                                const nextDist = Number(pathDistanceDrafts[pw.edgeId] ?? pw.distanceMeters);
                                if (Number.isFinite(nextDist) && nextDist > 0) {
                                  handlePathwayUpdate(pw.edgeId, { distanceMeters: nextDist });
                                }
                              }}
                            >
                              Save m
                            </button>
                          </div>
                          <select
                            value={pw.status}
                            onChange={(e) => handlePathwayUpdate(pw.edgeId, { status: e.target.value })}
                          >
                            <option value="Open">Open</option>
                            <option value="Closed">Closed</option>
                            <option value="Under Maintenance">Under Maintenance</option>
                            <option value="Restricted">Restricted</option>
                            <option value="Temporarily Blocked">Temporarily Blocked</option>
                          </select>
                          <select
                            value={pw.congestion}
                            onChange={(e) => handlePathwayUpdate(pw.edgeId, { congestion: e.target.value })}
                          >
                            <option value="Low">Low Congestion</option>
                            <option value="Moderate">Moderate</option>
                            <option value="High">High</option>
                          </select>
                          <button
                            type="button"
                            className="pm-btn-danger-sm"
                            title="Delete pathway edge"
                            onClick={() => handleDeletePathway(pw.edgeId)}
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* TAB 4: MODERATION */}
          {tab === 'moderation' && (
            <div className="pm-admin-panel">
              <div className="pm-card-section">
                <h4>Pathway &amp; Location Issue Reports</h4>
                {reports.length === 0 ? <small>No reports submitted.</small> : reports.map((r) => (
                  <div key={r.reportId} className="pm-list-row">
                    <div>
                      <strong>{r.reportType}</strong> ({r.status}) — {r.description}
                      <div className="pm-sub-meta">
                        By {r.reporterName} • Pathway: {r.targetPathwayId || 'N/A'} • Location: {r.targetLocationId || 'N/A'}
                      </div>
                    </div>
                    {user.role === 'admin' && r.status === 'Pending' && (
                      <div className="pm-inline-row">
                        <button type="button" className="pm-btn-sm-primary" onClick={() => handleReviewReport(r.reportId, 'Approved')}>Approve</button>
                        <button type="button" className="pm-btn-sm" onClick={() => handleReviewReport(r.reportId, 'Rejected')}>Reject</button>
                      </div>
                    )}
                  </div>
                ))}
              </div>

              {user.role === 'admin' && (
                <div className="pm-card-section">
                  <h4>Photo Submissions Queue ({photoQueue.length})</h4>
                  {photoQueue.map((p) => (
                    <div key={p._id} className="pm-list-row">
                      <div className="pm-inline-row">
                        <img src={resolveAssetUrl(p.imageUrl)} alt={p.caption} className="pm-thumb" />
                        <div>
                          <strong>{p.caption}</strong> ({p.verificationStatus})
                          <div className="pm-sub-meta">Location: {p.locationId} • Source: {p.uploaderOrSource}</div>
                        </div>
                      </div>
                      {p.verificationStatus === 'Pending' && (
                        <div className="pm-inline-row">
                          <button type="button" className="pm-btn-sm-primary" onClick={() => handleModeratePhoto(p._id, 'Approved')}>Approve</button>
                          <button type="button" className="pm-btn-sm" onClick={() => handleModeratePhoto(p._id, 'Rejected')}>Reject</button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {user.role === 'admin' && dashboardData?.reviewSummary?.recentReviews && (
                <div className="pm-card-section">
                  <h4>Campus Experience Reviews ({dashboardData.reviewSummary.recentCount})</h4>
                  {dashboardData.reviewSummary.recentReviews.length === 0 ? (
                    <small>No user reviews submitted yet.</small>
                  ) : (
                    dashboardData.reviewSummary.recentReviews.map((rev) => (
                      <div key={rev.reviewId} className="pm-list-row">
                        <div>
                          <strong>{rev.rating} ★ — {rev.authorName}</strong>{' '}
                          <span className="pm-sub-badge">{rev.userRole} • {rev.experienceTag}</span>
                          {rev.comment && <div className="pm-sub-meta">{rev.comment}</div>}
                        </div>
                        <button
                          type="button"
                          className="pm-btn-danger-sm"
                          title="Delete inappropriate review"
                          onClick={() => handleDeleteReview(rev.reviewId)}
                        >
                          <Trash2 size={13} /> Remove
                        </button>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          )}

          {/* TAB 5: CAMPUS SURVEY MODE & OSM SYNC */}
          {tab === 'survey' && (
            <div className="pm-admin-panel">
              <div className="pm-two-col">
                <form onSubmit={handleSubmitLocationSurvey} className="pm-card-section pm-form-stack">
                  <h4>1. On-Site Building Entrance GPS Capture</h4>
                  <select
                    value={surveyTargetId}
                    onChange={(e) => {
                      setSurveyTargetId(e.target.value);
                      const found = locations.find((l) => l.locationId === e.target.value);
                      if (found) setSurveyName(found.officialName);
                    }}
                    required
                  >
                    <option value="">Select building / pending facility...</option>
                    {locations.map((l) => (
                      <option key={l.locationId} value={l.locationId}>
                        {l.officialName} ({l.provenance?.verificationStatus})
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    placeholder="Survey Notes (e.g. Ramp width, entrance wing)"
                    value={surveyNotes}
                    onChange={(e) => setSurveyNotes(e.target.value)}
                  />
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={(e) => setSurveyPhoto(e.target.files?.[0] || null)}
                  />
                  <div className="pm-inline-row" style={{ justifyContent: 'space-between' }}>
                    <span className="pm-sub-meta">
                      {userPosition
                        ? `Live GPS: ${userPosition.latitude.toFixed(6)}, ${userPosition.longitude.toFixed(6)} (±${userPosition.accuracy}m)`
                        : 'GPS inactive — click Enable GPS in top bar.'}
                    </span>
                    {!userPosition && (
                      <button type="button" className="pm-btn-sm" onClick={() => onRequestGps?.()}>
                        <Compass size={13} /> Enable GPS
                      </button>
                    )}
                  </div>
                  <button type="submit" className="pm-btn-primary" disabled={!userPosition}>
                    Capture Entrance GPS &amp; Save Survey
                  </button>
                </form>

                <div className="pm-card-section pm-form-stack">
                  <h4>2. Walked Pathway Track &amp; Data Exports</h4>
                  <p className="pm-sub-meta">
                    Walk along a connecting walkway with GPS active to record real geometry and measured length.
                  </p>
                  <div className="pm-inline-row">
                    <button
                      type="button"
                      className={isRecordingWalk ? 'pm-btn-danger-sm' : 'pm-btn-primary'}
                      onClick={() => setIsRecordingWalk((r) => !r)}
                      disabled={!userPosition}
                    >
                      {isRecordingWalk ? `Stop Recording (${walkTrack.length} pts)` : 'Start Pathway Walk'}
                    </button>
                    {walkTrack.length >= 2 && (
                      <button type="button" className="pm-btn-sm-primary" onClick={handleSubmitWalkedPathway}>
                        Save Walked Path
                      </button>
                    )}
                  </div>

                  <hr />
                  <h4>3. Export &amp; Controlled OSM Sync</h4>
                  <div className="pm-inline-row">
                    <a className="pm-btn-outline" href={api.exportCampusUrl('geojson')} target="_blank" rel="noreferrer">
                      <Download size={14} /> Export GeoJSON
                    </a>
                    <a className="pm-btn-outline" href={api.exportCampusUrl('csv')} target="_blank" rel="noreferrer">
                      <Download size={14} /> Export CSV
                    </a>
                    {user.role === 'admin' && (
                      <button type="button" className="pm-btn-outline" onClick={handleOsmSync}>
                        <RefreshCw size={14} /> Sync OSM Snapshot
                      </button>
                    )}
                  </div>
                  {osmSyncResult && (
                    <div className="pm-inline-notice">
                      Source: {osmSyncResult.source}<br />
                      Verified Protected: {osmSyncResult.protectedVerifiedCount} • New Staged POIs: {osmSyncResult.stagedSuggestions.length}
                    </div>
                  )}
                </div>
              </div>

              <div className="pm-card-section">
                <h4>Submitted Field Survey Records ({surveyRecords.length})</h4>
                {surveyRecords.length === 0 ? (
                  <small>No field survey records captured yet.</small>
                ) : (
                  surveyRecords.map((sr) => (
                    <div key={sr.surveyId} className="pm-list-row">
                      <div>
                        <strong>{sr.name}</strong> ({sr.recordType} • {sr.status})
                        <div className="pm-sub-meta">
                          By {sr.surveyorName} • Accuracy: ±{sr.gpsAccuracyMeters ?? '?'}m • Method: {sr.measurementMethod}
                        </div>
                      </div>
                      {user.role === 'admin' && sr.status === 'Submitted' && (
                        <button type="button" className="pm-btn-sm-primary" onClick={() => handleApproveSurvey(sr.surveyId)}>
                          Approve &amp; Publish
                        </button>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {/* TAB 6: FACULTY CABIN ASSIGNMENT & VERIFICATION */}
          {tab === 'faculty' && (
            <div className="pm-admin-panel">
              <div className="pm-two-col">
                <div className="pm-card-section">
                  <h4>1. Search &amp; Filter Faculty ({facultyList.length} shown)</h4>
                  <div className="pm-inline-row" style={{ marginBottom: 8 }}>
                    <input
                      type="text"
                      placeholder="Name, cabin ID, or school..."
                      value={facultyQuery}
                      onChange={(e) => setFacultyQuery(e.target.value)}
                    />
                    <button
                      type="button"
                      className="pm-btn-sm-primary"
                      onClick={() => loadFacultyList(facultyQuery, facultyFilters)}
                    >
                      Search
                    </button>
                  </div>

                  <div className="pm-faculty-controls-grid" style={{ marginBottom: 10 }}>
                    <select
                      value={facultyFilters.school}
                      onChange={(e) => {
                        const next = { ...facultyFilters, school: e.target.value, department: 'All' };
                        setFacultyFilters(next);
                        loadFacultyList(facultyQuery, next);
                      }}
                    >
                      <option value="All">All Schools</option>
                      {facultyMeta.schools.map((s) => (
                        <option key={s} value={s}>{s}</option>
                      ))}
                    </select>

                    <select
                      value={facultyFilters.department}
                      onChange={(e) => {
                        const next = { ...facultyFilters, department: e.target.value };
                        setFacultyFilters(next);
                        loadFacultyList(facultyQuery, next);
                      }}
                    >
                      <option value="All">All Departments</option>
                      {facultyMeta.departments.map((d) => (
                        <option key={d} value={d}>{d}</option>
                      ))}
                    </select>

                    <select
                      value={facultyFilters.buildingId}
                      onChange={(e) => {
                        const next = { ...facultyFilters, buildingId: e.target.value, floorId: 'All' };
                        setFacultyFilters(next);
                        loadFacultyList(facultyQuery, next);
                      }}
                    >
                      <option value="All">All Buildings</option>
                      {buildingsList.map((b) => (
                        <option key={b.buildingId} value={b.buildingId}>{b.officialName}</option>
                      ))}
                    </select>

                    <select
                      value={facultyFilters.floorId}
                      onChange={(e) => {
                        const next = { ...facultyFilters, floorId: e.target.value };
                        setFacultyFilters(next);
                        loadFacultyList(facultyQuery, next);
                      }}
                    >
                      <option value="All">All Floors</option>
                      {facultyMeta.floors.map((fl) => (
                        <option key={fl.floorId} value={fl.floorId}>
                          {fl.floorName} ({fl.buildingId})
                        </option>
                      ))}
                    </select>

                    <select
                      value={facultyFilters.status}
                      onChange={(e) => {
                        const next = { ...facultyFilters, status: e.target.value };
                        setFacultyFilters(next);
                        loadFacultyList(facultyQuery, next);
                      }}
                    >
                      <option value="All">All Statuses</option>
                      <option value="Verified">Verified</option>
                      <option value="Provisional">Provisional</option>
                      <option value="Pending verification">Pending Survey</option>
                    </select>
                  </div>

                  <div className="pm-list-scroll" style={{ maxHeight: 360, overflowY: 'auto' }}>
                    {facultyList.map((f) => (
                      <button
                        key={f.facultyId}
                        type="button"
                        className={`pm-list-row ${cabinForm.facultyId === f.facultyId ? 'active' : ''}`}
                        style={{ width: '100%', textAlign: 'left', cursor: 'pointer', border: 'none', background: cabinForm.facultyId === f.facultyId ? '#e8f0fe' : 'transparent' }}
                        onClick={() =>
                          setCabinForm((prev) => ({
                            ...prev,
                            facultyId: f.facultyId,
                            facultyName: f.name,
                            buildingId: f.buildingId || prev.buildingId,
                            floorId: f.floorId || prev.floorId,
                            cabinNumber: f.cabinNumber || '',
                            department: f.department || f.school,
                            verificationStatus: f.verificationStatus === 'Verified' ? 'Verified' : 'Provisional'
                          }))
                        }
                      >
                        <div>
                          <strong>{f.name}</strong>
                          <div className="pm-sub-meta">
                            {f.school} •{' '}
                            {f.verificationStatus === 'Verified'
                              ? `Verified: ${f.cabinNumber}`
                              : f.verificationStatus === 'Provisional'
                                ? `PROVISIONAL: ${f.cabinNumber}`
                                : 'Cabin unverified'}
                          </div>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>

                <form className="pm-card-section pm-form-stack" onSubmit={handleVerifyFacultyCabin}>
                  <h4>2. Edit, Reassign, or Verify Cabin</h4>
                  <div className="pm-sub-meta">
                    Selected Faculty: <strong>{cabinForm.facultyName || 'None selected'}</strong>
                  </div>
                  <label className="pm-sub-meta">Building</label>
                  <select
                    value={cabinForm.buildingId}
                    onChange={(e) => {
                      const bId = e.target.value;
                      const bld = buildingsList.find((b) => b.buildingId === bId);
                      setCabinForm((prev) => ({
                        ...prev,
                        buildingId: bId,
                        floorId: bld?.floors?.[0]?.floorId || ''
                      }));
                    }}
                  >
                    {buildingsList.map((b) => (
                      <option key={b.buildingId} value={b.buildingId}>
                        {b.officialName}
                      </option>
                    ))}
                  </select>

                  <label className="pm-sub-meta">Floor</label>
                  <select
                    value={cabinForm.floorId}
                    onChange={(e) => setCabinForm({ ...cabinForm, floorId: e.target.value })}
                  >
                    {(buildingsList.find((b) => b.buildingId === cabinForm.buildingId)?.floors || []).map((fl) => (
                      <option key={fl.floorId} value={fl.floorId}>
                        {fl.floorName}
                      </option>
                    ))}
                  </select>

                  <label className="pm-sub-meta">Unique Cabin ID</label>
                  <input
                    type="text"
                    placeholder="Unique Cabin ID (e.g. SOM-104 or DEMO-SOM-F1-01)"
                    value={cabinForm.cabinNumber}
                    onChange={(e) => setCabinForm({ ...cabinForm, cabinNumber: e.target.value })}
                    required
                  />
                  <label className="pm-sub-meta">Department</label>
                  <input
                    type="text"
                    placeholder="Department"
                    value={cabinForm.department}
                    onChange={(e) => setCabinForm({ ...cabinForm, department: e.target.value })}
                  />
                  <label className="pm-sub-meta">Verification Status</label>
                  <select
                    value={cabinForm.verificationStatus}
                    onChange={(e) => setCabinForm({ ...cabinForm, verificationStatus: e.target.value })}
                  >
                    <option value="Verified">Verified (Official / Confirmed)</option>
                    <option value="Provisional">PROVISIONAL — NOT VERIFIED (Demo)</option>
                  </select>
                  <button type="submit" className="pm-btn-primary" disabled={!cabinForm.facultyId}>
                    Save &amp; Link Cabin to Indoor Graph
                  </button>
                </form>
              </div>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
