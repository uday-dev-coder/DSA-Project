/**
 * Time-Window & Campus Event Crowd Advisory + Relocation Engine.
 * Clearly distinguishes estimated campus schedule patterns (breaks, lunch, rush hours, events)
 * from live MongoDB pathway closures/congestion reports.
 */

export const CROWD_TIME_SLOTS = [
  {
    id: 'morning_rush',
    label: 'Morning Rush',
    windowText: '08:15 – 09:45 IST',
    description: 'High student arrival around Main Gate, Gate 2, Bus Point 2, and Parking bays.',
    hotspots: [
      {
        locationId: 'university_entrance',
        level: 'High',
        reason: 'Morning gate entry & ID check queue',
        relocationTip: 'Use Entry / Exit West Gate or Gate 2 sidewalk path.'
      },
      {
        locationId: 'bus_point_2',
        level: 'High',
        reason: 'College shuttle & bus disembarkation surge',
        relocationTip: 'Bypass via East Lawn East Wing or North Football Walk.'
      },
      {
        locationId: 'student_2w_parking',
        level: 'Moderate',
        reason: 'Two-wheeler arrival traffic before 9:00 AM classes',
        relocationTip: 'Walk south along Main Lawn SW perimeter.'
      },
      {
        locationId: 'main_student_parking',
        level: 'Moderate',
        reason: 'North gate vehicle crossing & pedestrian inflow',
        relocationTip: 'Use West Gate footpath toward Academic Blocks.'
      }
    ],
    edgePenalties: {
      edge_780259651_1: { level: 'High', factor: 2.5, reason: 'Morning Main Gate arrival bottleneck' },
      edge_780259642_0: { level: 'Moderate', factor: 1.7, reason: 'Gate 1–Gate 2 morning crossover' },
      edge_1318081324_0: { level: 'High', factor: 2.4, reason: 'Shuttle platform disembarkation crowd' },
      edge_1318081321_1: { level: 'High', factor: 2.3, reason: 'Main entrance approach queue' },
      edge_1318298029_1: { level: 'Moderate', factor: 1.6, reason: 'Two-wheeler parking exit flow' }
    }
  },
  {
    id: 'morning_break',
    label: 'Morning Break',
    windowText: '10:30 – 11:15 IST',
    description: 'Mid-morning class changeover crowd around CCD, Canteen, Central Plaza, and Academic corridor.',
    hotspots: [
      {
        locationId: 'cafe_coffee_day',
        level: 'High',
        reason: 'Heavy beverage queue during short break',
        relocationTip: 'Bypass CCD spine via HR Block -> West Loop North.'
      },
      {
        locationId: 'canteen',
        level: 'High',
        reason: 'Snack break gathering around Main Canteen courtyard',
        relocationTip: 'Take Small Lawn South or SOM North Walk bypass.'
      },
      {
        locationId: 'plaza',
        level: 'Moderate',
        reason: 'Central Plaza class changeover foot traffic',
        relocationTip: 'Route around Fountain West Loop instead of Plaza hub.'
      },
      {
        locationId: 'federal_bank_atm',
        level: 'Moderate',
        reason: 'Break-hour queue near ATM & Fee Counter walkway',
        relocationTip: 'Detour via DSA / COE rear walkway.'
      }
    ],
    edgePenalties: {
      edge_780259574_0: { level: 'High', factor: 2.6, reason: 'CCD to Canteen footway break rush' },
      edge_780259632_0: { level: 'High', factor: 2.3, reason: 'Central Plaza to CCD queue spill' },
      edge_780259639_2: { level: 'Moderate', factor: 1.7, reason: 'Plaza to Canteen north walkway busy' },
      edge_som_plaza_to_canteen: { level: 'Moderate', factor: 1.7, reason: 'SOM Plaza canteen crossing' },
      edge_ccd_to_fee: { level: 'Moderate', factor: 1.65, reason: 'CCD-Fee Counter break foot traffic' }
    }
  },
  {
    id: 'lunch_break',
    label: 'Lunch Break',
    windowText: '12:30 – 14:00 IST',
    description: 'Peak campus density across Main Canteen, CCD, Central Plaza, SOM Plaza, and F/K Block walkways.',
    hotspots: [
      {
        locationId: 'canteen',
        level: 'High',
        reason: 'Peak lunch dining queue & courtyard crowding',
        relocationTip: 'Relocate via Small Lawn South / East Wing to avoid Canteen core.'
      },
      {
        locationId: 'cafe_coffee_day',
        level: 'High',
        reason: 'Peak lunch overflow along CCD-Fee Counter strip',
        relocationTip: 'Bypass CCD strip via HR Block -> Fountain West Loop.'
      },
      {
        locationId: 'plaza',
        level: 'High',
        reason: 'Central Plaza student congregation during lunch',
        relocationTip: 'Walk along Main Lawn West / Engineering North Perimeter.'
      },
      {
        locationId: 'k_block',
        level: 'Moderate',
        reason: 'Engineering spine lunch dispersal between F, J, K, H blocks',
        relocationTip: 'Take outer West Academic Perimeter (D-E-F-L walk).'
      },
      {
        locationId: 'school_of_management',
        level: 'Moderate',
        reason: 'High noon footfall between SOM courtyard and Dining strip',
        relocationTip: 'Enter SOM from Library / East Plaza side.'
      }
    ],
    edgePenalties: {
      edge_canteen_courtyard: { level: 'High', factor: 2.8, reason: 'Canteen courtyard lunch jam' },
      edge_780259574_0: { level: 'High', factor: 2.7, reason: 'CCD-Canteen corridor peak lunch traffic' },
      edge_canteen_to_lib: { level: 'High', factor: 2.4, reason: 'Lunch crowd along Canteen-Library link' },
      edge_canteen_east_plaza: { level: 'High', factor: 2.4, reason: 'Canteen north to SOM east lunch rush' },
      edge_som_plaza_to_canteen: { level: 'High', factor: 2.5, reason: 'SOM Plaza dining crossover' },
      edge_plaza_to_som_plaza: { level: 'High', factor: 2.3, reason: 'Plaza to SOM Plaza lunch crowd' },
      edge_780259639_2: { level: 'High', factor: 2.4, reason: 'Central Plaza to Canteen approach busy' },
      edge_780259632_0: { level: 'High', factor: 2.3, reason: 'Plaza to CCD footway lunch congestion' },
      edge_jk_to_k: { level: 'Moderate', factor: 1.7, reason: 'J-K academic block lunch movement' }
    }
  },
  {
    id: 'afternoon_break',
    label: 'Afternoon Break',
    windowText: '15:15 – 15:45 IST',
    description: 'Afternoon refreshment break around CCD, Main Canteen, Central Plaza, and Central Fountain.',
    hotspots: [
      {
        locationId: 'cafe_coffee_day',
        level: 'High',
        reason: 'Afternoon tea/coffee break rush',
        relocationTip: 'Detour north via Central Fountain South -> HR Block.'
      },
      {
        locationId: 'canteen',
        level: 'Moderate',
        reason: 'Evening snacks & refreshment queue',
        relocationTip: 'Use SOM North Walk or Library rear footpath.'
      },
      {
        locationId: 'central_fountain',
        level: 'Moderate',
        reason: 'Afternoon break seating & social gathering',
        relocationTip: 'Skirt outer fountain west arc.'
      }
    ],
    edgePenalties: {
      edge_780259574_0: { level: 'High', factor: 2.3, reason: 'CCD-Canteen afternoon break foot traffic' },
      edge_780259632_0: { level: 'Moderate', factor: 1.75, reason: 'Plaza to CCD tea break flow' },
      edge_780259639_0: { level: 'Moderate', factor: 1.65, reason: 'Fountain-Plaza break crossover' }
    }
  },
  {
    id: 'evening_dispersal',
    label: 'Evening Dispersal',
    windowText: '16:15 – 17:45 IST',
    description: 'Heavy departure flow toward Bus Point 2, Main Gate, Gate 2, and Parking lots.',
    hotspots: [
      {
        locationId: 'bus_point_2',
        level: 'High',
        reason: 'Evening college bus boarding surge',
        relocationTip: 'Exit campus pedestrians via Entry / Exit West Gate.'
      },
      {
        locationId: 'university_entrance',
        level: 'High',
        reason: 'Peak evening gate departure stream',
        relocationTip: 'Use West Gate or Gate 2 for faster dispersal.'
      },
      {
        locationId: 'faculty_4w_parking',
        level: 'Moderate',
        reason: 'Evening car departure movement along East Wing road',
        relocationTip: 'Walk on Central Lawn inner footpath instead of East Wing road.'
      },
      {
        locationId: 'student_2w_parking',
        level: 'Moderate',
        reason: 'Evening two-wheeler exit congestion',
        relocationTip: 'Stay east of Main Lawn walkway.'
      }
    ],
    edgePenalties: {
      edge_1318081324_0: { level: 'High', factor: 2.6, reason: 'Evening bus boarding queue' },
      edge_780259651_1: { level: 'High', factor: 2.5, reason: 'Main Gate departure crowding' },
      edge_780259649_0: { level: 'High', factor: 2.2, reason: 'East Gate / Shuttle evening departure' },
      edge_780259649_3: { level: 'Moderate', factor: 1.7, reason: 'Faculty 4W parking exit traffic' },
      edge_1318298029_1: { level: 'Moderate', factor: 1.65, reason: 'West Gate two-wheeler dispersal' }
    }
  },
  {
    id: 'campus_event',
    label: 'Campus Event / Fest',
    windowText: 'Special Event Mode',
    description: 'High event crowd centered on University Auditorium, Main Lawn, F Block Seminar Halls, and Central Plaza.',
    hotspots: [
      {
        locationId: 'auditorium',
        level: 'High',
        reason: 'Auditorium entry/exit gathering for seminars & fests',
        relocationTip: 'Approach east blocks via Faculty Parking East Wing walk.'
      },
      {
        locationId: 'main_lawn',
        level: 'High',
        reason: 'Main Lawn cultural stage / fest crowd',
        relocationTip: 'Route around Football Court / West Loop North.'
      },
      {
        locationId: 'plaza',
        level: 'High',
        reason: 'Event stalls & crowd spillover across Central Plaza',
        relocationTip: 'Bypass Plaza via HR Block -> West Academic Loop.'
      },
      {
        locationId: 'f_block',
        level: 'Moderate',
        reason: 'Seminar Hall 1 & 2 attendee movement',
        relocationTip: 'Walk along outer L Block -> E Block west corridor.'
      }
    ],
    edgePenalties: {
      edge_lib_to_auditorium: { level: 'High', factor: 2.8, reason: 'Auditorium event entry crowd' },
      edge_main_lawn_mid: { level: 'High', factor: 2.7, reason: 'Main Lawn event stage bottleneck' },
      edge_780259650_1: { level: 'High', factor: 2.4, reason: 'Main Lawn South event spillover' },
      edge_780259651_0: { level: 'High', factor: 2.4, reason: 'Lawn-Bus Boarding event foot traffic' },
      edge_780259639_0: { level: 'High', factor: 2.3, reason: 'Fountain-Plaza fest gathering' },
      edge_som_plaza_to_lib: { level: 'Moderate', factor: 1.8, reason: 'Library-SOM event spillover' }
    }
  },
  {
    id: 'off_peak',
    label: 'Off-Peak / Class Hours',
    windowText: 'Low Scheduled Crowd',
    description: 'Regular lecture hours with light outdoor walkway traffic (live closures/reports still apply).',
    hotspots: [],
    edgePenalties: {}
  }
];

const SLOT_MAP = new Map(CROWD_TIME_SLOTS.map((s) => [s.id, s]));

/**
 * Resolve requested timeSlot ('auto' reads current Asia/Kolkata clock time) to a defined crowd profile.
 */
export function resolveCrowdProfile(timeSlot = 'auto', now = new Date()) {
  const requested = String(timeSlot || 'auto').trim().toLowerCase();
  if (requested !== 'auto' && SLOT_MAP.has(requested)) {
    const slot = SLOT_MAP.get(requested);
    return {
      ...slot,
      isAutoDetected: false,
      clockTimeIst: formatIstClock(now),
      provenanceNote:
        slot.id === 'off_peak'
          ? 'Off-Peak Baseline + Live DB Status'
          : 'Estimated Time-Schedule Pattern (not live crowd sensor)'
    };
  }

  // Compute current time in IST (UTC + 5h 30m) reliably across servers
  const utcMinutes = now.getUTCHours() * 60 + now.getUTCMinutes();
  const istMinutes = (utcMinutes + 330) % (24 * 60);

  let matchedId = 'off_peak';
  if (istMinutes >= 8 * 60 + 15 && istMinutes <= 9 * 60 + 45) {
    matchedId = 'morning_rush';
  } else if (istMinutes >= 10 * 60 + 30 && istMinutes <= 11 * 60 + 15) {
    matchedId = 'morning_break';
  } else if (istMinutes >= 12 * 60 + 30 && istMinutes <= 14 * 60) {
    matchedId = 'lunch_break';
  } else if (istMinutes >= 15 * 60 + 15 && istMinutes <= 15 * 60 + 45) {
    matchedId = 'afternoon_break';
  } else if (istMinutes >= 16 * 60 + 15 && istMinutes <= 17 * 60 + 45) {
    matchedId = 'evening_dispersal';
  }

  const slot = SLOT_MAP.get(matchedId);
  return {
    ...slot,
    isAutoDetected: true,
    clockTimeIst: formatIstClock(now),
    provenanceNote: 'Auto-detected from IST clock (Estimated Schedule Pattern + Live DB)'
  };
}

function formatIstClock(date) {
  const utcMinutes = date.getUTCHours() * 60 + date.getUTCMinutes();
  const istMinutes = (utcMinutes + 330) % (24 * 60);
  const hh = String(Math.floor(istMinutes / 60)).padStart(2, '0');
  const mm = String(istMinutes % 60).padStart(2, '0');
  return `${hh}:${mm} IST`;
}

/**
 * Combine schedule-based crowd zones + live MongoDB pathway congestion/closures
 * for route penalty computation and UI overlay rendering.
 */
export function buildCrowdAdvisory({ timeSlot = 'auto', pathways = [], locations = [], now = new Date() } = {}) {
  const profile = resolveCrowdProfile(timeSlot, now);
  const locMap = new Map(locations.map((l) => [l.locationId, l]));

  const penaltyMap = new Map();
  for (const [edgeId, info] of Object.entries(profile.edgePenalties || {})) {
    penaltyMap.set(edgeId, {
      edgeId,
      level: info.level,
      factor: info.factor,
      reason: info.reason,
      source: 'Schedule Pattern'
    });
  }

  // Merge live DB pathway congestion/status cleanly without overwriting schedule reasons
  const liveCongestedEdges = [];
  for (const pw of pathways) {
    if (pw.status === 'Open' && (pw.congestion === 'High' || pw.congestion === 'Moderate')) {
      const dbFactor = pw.congestion === 'High' ? 2.6 : 1.7;
      const existing = penaltyMap.get(pw.edgeId);
      penaltyMap.set(pw.edgeId, {
        edgeId: pw.edgeId,
        level: existing?.level === 'High' || pw.congestion === 'High' ? 'High' : 'Moderate',
        factor: Math.max(existing?.factor || 1, dbFactor),
        reason: existing
          ? `${existing.reason} + Live DB ${pw.congestion} congestion`
          : `Live reported ${pw.congestion} walkway congestion`,
        source: existing ? 'Schedule + Live DB' : 'Live DB'
      });
      liveCongestedEdges.push({
        edgeId: pw.edgeId,
        congestion: pw.congestion,
        status: pw.status
      });
    }
  }

  const crowdedAreas = (profile.hotspots || []).map((spot) => {
    const loc = locMap.get(spot.locationId);
    return {
      locationId: spot.locationId,
      officialName: loc?.officialName || spot.locationId,
      category: loc?.category || 'Campus Zone',
      latitude: loc?.latitude ?? null,
      longitude: loc?.longitude ?? null,
      level: spot.level,
      reason: spot.reason,
      relocationTip: spot.relocationTip,
      radiusMeters: spot.level === 'High' ? 42 : 30,
      source: 'Estimated Time Pattern'
    };
  });

  return {
    timeSlot: profile.id,
    label: profile.label,
    windowText: profile.windowText,
    description: profile.description,
    clockTimeIst: profile.clockTimeIst,
    isAutoDetected: profile.isAutoDetected,
    provenanceNote: profile.provenanceNote,
    crowdedAreas,
    crowdedEdgeCount: penaltyMap.size,
    crowdedEdges: Array.from(penaltyMap.values()),
    liveCongestedEdges,
    penaltyMap,
    availableSlots: CROWD_TIME_SLOTS.map((s) => ({
      id: s.id,
      label: s.label,
      windowText: s.windowText
    }))
  };
}
