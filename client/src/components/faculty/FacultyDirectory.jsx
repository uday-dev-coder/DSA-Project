import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  ExternalLink,
  Layers,
  MapPin,
  Navigation,
  Search,
  ShieldAlert,
  UserCheck,
  X
} from 'lucide-react';
import { api } from '../../services/api.js';

export default function FacultyDirectory({
  adminSession,
  focusedFaculty = null,
  onClearFocusedFaculty,
  onViewOnMap,
  onNavigateToFaculty,
  onInspectFloor,
  onOpenAdminCabinAssign
}) {
  const [query, setQuery] = useState('');
  const [school, setSchool] = useState('All');
  const [department, setDepartment] = useState('All');
  const [buildingId, setBuildingId] = useState('All');
  const [floorId, setFloorId] = useState('All');
  const [statusFilter, setStatusFilter] = useState('All');

  const [schools, setSchools] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [buildings, setBuildings] = useState([]);
  const [floors, setFloors] = useState([]);

  const [faculty, setFaculty] = useState([]);
  const [total, setTotal] = useState(0);
  const [verifiedTotal, setVerifiedTotal] = useState(0);
  const [provisionalTotal, setProvisionalTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    const timer = setTimeout(async () => {
      setLoading(true);
      setError('');
      try {
        const res = await api.getFaculty({
          q: query,
          school,
          department,
          buildingId,
          floorId,
          status: statusFilter,
          page,
          limit: 25
        });
        if (!active) return;
        setFaculty(res.faculty || []);
        setTotal(res.total || 0);
        setVerifiedTotal(res.verifiedTotal || 0);
        setProvisionalTotal(res.provisionalTotal || 0);
        if (res.schools?.length) setSchools(res.schools);
        if (res.departments) setDepartments(res.departments);
        if (res.buildings) setBuildings(res.buildings);
        if (res.floors) setFloors(res.floors);
      } catch (err) {
        if (active) setError(err.message);
      } finally {
        if (active) setLoading(false);
      }
    }, 180);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [query, school, department, buildingId, floorId, statusFilter, page]);

  const displayedList = focusedFaculty
    ? [focusedFaculty, ...faculty.filter((f) => f.facultyId !== focusedFaculty.facultyId)]
    : faculty;

  const renderCard = (member, isFocused = false) => {
    const isVerified = member.verificationStatus === 'Verified' && member.cabinNumber;
    const isProvisional =
      (member.verificationStatus === 'Provisional' || member.isProvisional) && member.cabinNumber;
    const canRoute =
      (isVerified || isProvisional) &&
      (member.hasRoutableGraphNode !== false && member.floorId && (member.graphNodeId || member.roomId));

    return (
      <div key={`${isFocused ? 'focus-' : ''}${member.facultyId}`} className={`pm-faculty-card ${isFocused ? 'focused' : ''}`}>
        {isFocused && (
          <div className="pm-focused-header">
            <span>Selected Faculty Result</span>
            <button type="button" onClick={onClearFocusedFaculty} title="Dismiss selection">
              <X size={14} />
            </button>
          </div>
        )}

        <div className="pm-faculty-card-top">
          <div className="pm-faculty-avatar">
            {member.photoUrl ? (
              <img src={member.photoUrl} alt={member.name} loading="lazy" />
            ) : (
              <span>{member.name.slice(0, 2).toUpperCase()}</span>
            )}
          </div>
          <div className="pm-faculty-info">
            <div className="pm-faculty-name-row">
              <strong>{member.name}</strong>
              {member.profileUrl && (
                <a
                  href={member.profileUrl}
                  target="_blank"
                  rel="noreferrer"
                  title="Official Presidency University Profile"
                >
                  <ExternalLink size={13} />
                </a>
              )}
            </div>
            <div className="pm-faculty-designation">{member.designation || 'Faculty Member'}</div>
            <div className="pm-faculty-school">{member.school}</div>
            {member.department && member.department !== member.school && (
              <div className="pm-faculty-dept">Dept: {member.department}</div>
            )}
          </div>
        </div>

        <div className="pm-faculty-meta-grid">
          <div>
            <small>Building / Zone</small>
            <span>
              <Building2 size={12} /> {member.building?.officialName || member.buildingId || 'Pending assignment'}
            </span>
          </div>
          <div>
            <small>Floor</small>
            <span>{member.floor?.floorName || member.floorId || 'Pending'}</span>
          </div>
          <div>
            <small>Cabin ID</small>
            <code>{member.cabinNumber || 'Unassigned'}</code>
          </div>
          <div>
            <small>Department</small>
            <span>{member.department || member.school}</span>
          </div>
        </div>

        {member.demoZoneName && isProvisional && (
          <div className="pm-demo-zone-tag">{member.demoZoneName}</div>
        )}

        <div
          className={`pm-faculty-cabin-status ${
            isVerified ? 'verified' : isProvisional ? 'provisional' : 'pending'
          }`}
        >
          {isVerified ? (
            <>
              <CheckCircle2 size={14} />
              <span>VERIFIED CABIN • {member.cabinNumber}</span>
            </>
          ) : isProvisional ? (
            <>
              <AlertTriangle size={14} />
              <span>PROVISIONAL — NOT VERIFIED ({member.cabinNumber})</span>
            </>
          ) : (
            <>
              <ShieldAlert size={14} />
              <span>Cabin location not yet verified.</span>
            </>
          )}
        </div>

        <div className="pm-faculty-actions">
          {member.buildingId && (
            <button
              type="button"
              className="pm-btn-secondary pm-btn-sm"
              onClick={() => onViewOnMap?.(member)}
            >
              <MapPin size={13} /> View on Map
            </button>
          )}
          {member.buildingId && member.floorId && (
            <button
              type="button"
              className="pm-btn-secondary pm-btn-sm"
              onClick={() => onInspectFloor?.(member.buildingId, member.floorId, member.roomId)}
            >
              <Layers size={13} /> Floor Plan
            </button>
          )}
          <button
            type="button"
            className="pm-btn-primary pm-btn-sm"
            disabled={!canRoute}
            title={
              !canRoute
                ? 'Cannot draw route: no valid floor plan and connected Dijkstra graph node'
                : isProvisional
                  ? 'Demo Dijkstra navigation (provisional location)'
                  : 'Navigate via Dijkstra'
            }
            onClick={() => onNavigateToFaculty?.(member)}
          >
            <Navigation size={13} /> Directions
          </button>
          {adminSession && (
            <button
              type="button"
              className="pm-btn-secondary pm-btn-sm"
              onClick={() => onOpenAdminCabinAssign?.(member)}
            >
              <UserCheck size={13} /> Edit Cabin
            </button>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="pm-faculty-panel">
      <div className="pm-faculty-filters">
        <div className="pm-search-inline">
          <Search size={15} />
          <input
            type="text"
            placeholder="Search faculty name, school, department, or cabin ID..."
            value={query}
            onChange={(e) => {
              setPage(1);
              setQuery(e.target.value);
            }}
          />
          {query && (
            <button type="button" className="pm-icon-ghost" onClick={() => setQuery('')}>
              <X size={14} />
            </button>
          )}
        </div>

        <div className="pm-faculty-controls-grid">
          <select
            value={school}
            onChange={(e) => {
              setPage(1);
              setSchool(e.target.value);
              setDepartment('All');
            }}
            aria-label="Filter by School"
          >
            <option value="All">All Schools ({schools.length})</option>
            {schools.map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>

          <select
            value={department}
            onChange={(e) => {
              setPage(1);
              setDepartment(e.target.value);
            }}
            aria-label="Filter by Department"
          >
            <option value="All">All Departments ({departments.length})</option>
            {departments.map((d) => (
              <option key={d} value={d}>{d}</option>
            ))}
          </select>

          <select
            value={buildingId}
            onChange={(e) => {
              setPage(1);
              setBuildingId(e.target.value);
              setFloorId('All');
            }}
            aria-label="Filter by Building"
          >
            <option value="All">All Buildings</option>
            {buildings.map((b) => (
              <option key={b.buildingId} value={b.buildingId}>{b.officialName}</option>
            ))}
          </select>

          <select
            value={floorId}
            onChange={(e) => {
              setPage(1);
              setFloorId(e.target.value);
            }}
            aria-label="Filter by Floor"
          >
            <option value="All">All Floors</option>
            {floors.map((f) => (
              <option key={f.floorId} value={f.floorId}>
                {f.floorName} ({f.buildingId})
              </option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(e) => {
              setPage(1);
              setStatusFilter(e.target.value);
            }}
            aria-label="Filter by Verification Status"
          >
            <option value="All">All Statuses</option>
            <option value="Verified">Verified ({verifiedTotal})</option>
            <option value="Provisional">Provisional Demo ({provisionalTotal})</option>
            <option value="Pending verification">Pending Survey</option>
          </select>
        </div>

        <div className="pm-faculty-summary">
          Showing {faculty.length} of {total} • Verified: {verifiedTotal} • Provisional: {provisionalTotal}
        </div>
      </div>

      {error && <div className="pm-error-banner">{error}</div>}
      {loading && <div className="pm-empty-state">Searching official faculty directory...</div>}

      {!loading && displayedList.length === 0 && (
        <div className="pm-empty-state">No faculty records match these filters.</div>
      )}

      <div className="pm-faculty-list">
        {displayedList.map((member, idx) => renderCard(member, Boolean(focusedFaculty && idx === 0)))}
      </div>

      {total > 25 && (
        <div className="pm-pagination-row">
          <button type="button" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
            Prev
          </button>
          <span>Page {page} of {Math.ceil(total / 25)}</span>
          <button type="button" disabled={page * 25 >= total} onClick={() => setPage((p) => p + 1)}>
            Next
          </button>
        </div>
      )}
    </div>
  );
}
