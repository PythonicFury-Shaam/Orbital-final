/* ORBITAL — Explore & Understand: Centralised Scientific Content Library & Guided Missions
 * Pure ES module (no DOM dependencies, no AI/network dependencies).
 * Distinguishes Observed, Derived, Synthetic, Illustrative, and Established Science concepts.
 */

export const EXPLAIN_LEVELS = [
  { level: 1, key: 'simple', label: 'Simple', description: 'Plain language with no prior background required' },
  { level: 2, key: 'understand', label: 'Understand', description: 'Underlying scientific idea in accessible detail' },
  { level: 3, key: 'technical', label: 'Technical', description: 'Formal definition, equations, assumptions, and limits' }
];

export const CONCEPT_CATEGORIES = [
  { id: 'basics', label: 'Orbital Basics', short: 'Basics' },
  { id: 'data', label: 'Orbital Data', short: 'Data' },
  { id: 'traffic', label: 'Traffic Analysis', short: 'Traffic' },
  { id: 'trajectory', label: 'Trajectory Lab', short: 'Trajectory' },
  { id: 'sustainability', label: 'Sustainability', short: 'Sustainability' },
  { id: 'observatory', label: 'Data Observatory', short: 'Observatory' },
  { id: 'ai', label: 'AI Analyst', short: 'AI Analyst' }
];

const c = (id, def) => ({ id, ...def });

export const CONCEPTS = Object.freeze({
  // ======================== ORBITAL BASICS (12+) ========================
  orbit: c('orbit', {
    title: 'Orbit',
    category: 'basics',
    evidenceTag: 'Established Science',
    what: 'The curved path an object follows around Earth under gravity.',
    levels: {
      simple: 'A satellite in orbit is falling toward Earth because of gravity, while also moving sideways so fast that Earth’s curved surface drops away beneath it at the same rate. It keeps falling around the planet instead of hitting the ground.',
      understand: 'An orbit is a balance between forward motion (inertia) and Earth’s inward gravitational pull. Without enough sideways speed, an object falls back to Earth; with the right sideways speed at a given altitude, gravity bends its straight path into a closed ellipse or circle.',
      technical: 'In the idealised two-body problem (r̈ = −μr / |r|³, μ = 398,600.4418 km³/s²), bound trajectories around Earth are conic sections (ellipses with eccentricity 0 ≤ e < 1) with Earth’s centre of mass at one focus. Real Earth orbits are perturbed by J2 oblateness, atmospheric drag, solar radiation pressure, and third-body gravity.'
    },
    whyItMatters: 'Knowing an object’s orbit tells us where it will travel, how often it passes overhead, and whether its path nears other spacecraft.',
    source: 'Established Newtonian orbital mechanics; visualised in ORBITAL using SGP4/SDP4 propagation for catalogued objects and Keplerian equations in Trajectory Lab.',
    limitations: 'A drawn orbital line is a simplified path preview, not a guarantee that the spacecraft stays fixed on that track without perturbations or manoeuvres.',
    related: ['artificial-satellite', 'altitude', 'orbital-period', 'orbital-velocity'],
    nextModule: { label: 'Explore orbits in 3D Visualiser', href: '/visualiser' }
  }),
  'artificial-satellite': c('artificial-satellite', {
    title: 'Artificial Satellite',
    category: 'basics',
    evidenceTag: 'Observed',
    what: 'A human-made spacecraft placed into orbit around Earth for a mission such as communications, Earth observation, navigation, or science.',
    levels: {
      simple: 'Any machine built by people that intentionally circles Earth—like the International Space Station, weather satellites, or internet constellations—is an artificial satellite (also called a payload).',
      understand: 'Catalogues label spacecraft built to perform a mission as payloads. Not every payload is still working: some remain operational and able to manoeuvre, while others are inactive, retired, or have unknown status.',
      technical: 'Public space catalogues (Space-Track / KeepTrack V4) typically classify functional or formerly functional spacecraft under objectType = PAYLOAD. Operational status (Operational, Inactive, Defunct, Spare, Unknown) is a separate provider-reported attribute; missing status must never be assumed to mean active or inactive.'
    },
    whyItMatters: 'Separating working spacecraft from derelict hardware and debris shows who can actively avoid collisions and how crowded usable orbits are.',
    source: 'Provider-reported objectType and status fields in KeepTrack API V4 or CelesTrak GP feeds.',
    limitations: 'A PAYLOAD label does not confirm whether a spacecraft currently has working propulsion, power, or communications.',
    related: ['space-debris', 'catalogue-object', 'leo'],
    nextModule: { label: 'Filter payloads in Visualiser', href: '/visualiser' }
  }),
  'space-debris': c('space-debris', {
    title: 'Space Debris',
    category: 'basics',
    evidenceTag: 'Observed',
    what: 'Non-functional human-made objects in orbit, such as fragmentation pieces, discarded components, and spent rocket stages.',
    levels: {
      simple: 'Space debris is “space junk”—broken pieces from old collisions or explosions, lost tools, and dead rocket parts still speeding around Earth. Even a tiny piece can cause serious damage because orbital speeds are so fast.',
      understand: 'In public catalogues, non-mission objects are mainly grouped into debris (fragments and mission-related items) and rocket bodies (upper stages left behind after launch). Only objects large enough to be reliably tracked by radar or telescopes appear in the catalogue.',
      technical: 'Catalogues distinguish DEBRIS and ROCKET BODY records from PAYLOAD records. Trackability depends strongly on altitude, radar cross-section, and sensor geometry; generally objects smaller than ~10 cm in LEO (and larger in MEO/GEO) are mostly untracked and represented only statistically outside public element sets.'
    },
    whyItMatters: 'Debris cannot steer out of the way. At orbital speeds of several kilometres per second, collisions can shatter spacecraft and create thousands of new fragments.',
    source: 'Provider-reported catalogue classifications (DEBRIS and ROCKET BODY).',
    limitations: 'Public catalogues omit the vast majority of smaller debris fragments (millimetre to centimetre scale). Shown debris counts are only tracked objects.',
    related: ['orbital-congestion', 'kessler-syndrome', 'reentry', 'catalogue-coverage'],
    nextModule: { label: 'Inspect debris burden in Sustainability', href: '/sustainability-observatory' }
  }),
  leo: c('leo', {
    title: 'Low Earth Orbit (LEO)',
    category: 'basics',
    evidenceTag: 'Observed',
    what: 'The orbital region closest to Earth, typically from about 160 km up to 2,000 km above the surface.',
    levels: {
      simple: 'LEO is Earth’s busiest orbital neighbourhood—just a few hundred to 2,000 km up. The International Space Station, Hubble, weather satellites, and internet constellations like Starlink all fly here.',
      understand: 'Because LEO is close to Earth, satellites get sharp photos and low signal delay, and take only ~90–120 minutes to circle the globe. However, LEO holds the majority of tracked satellites and debris, making certain altitude shells very congested.',
      technical: 'Conventionally defined as mean altitude h = a − Rₑ < 2,000 km (or orbital period T < ~128 min). Residual upper-atmosphere drag accelerates orbital decay below ~600 km depending on solar flux and ballistic coefficient, whereas objects above ~800 km can remain in orbit for decades to centuries.'
    },
    whyItMatters: 'Most active satellites and legacy fragmentation debris share LEO, concentrating close-approach alerts and mitigation efforts here.',
    source: 'Derived from each object’s mean orbital elements (semi-major axis minus Earth equatorial radius Rₑ = 6,378.137 km).',
    limitations: 'Mean altitude bins do not capture full perigee–apogee variation for eccentric orbits.',
    related: ['meo', 'geo', 'altitude', 'orbital-congestion'],
    nextModule: { label: 'View LEO altitude bins in Traffic Analysis', href: '/traffic-analysis' }
  }),
  meo: c('meo', {
    title: 'Medium Earth Orbit (MEO)',
    category: 'basics',
    evidenceTag: 'Observed',
    what: 'The broad orbital zone between Low Earth Orbit and Geostationary Orbit, roughly 2,000 km to 35,786 km altitude.',
    levels: {
      simple: 'MEO sits between the busy low orbits and the high stationary ring. It is especially famous as the home of navigation satellites like GPS, Galileo, GLONASS, and BeiDou.',
      understand: 'At MEO altitudes, a satellite sees a much larger patch of Earth than in LEO and orbits every few hours to roughly 12 hours. Less atmospheric drag means objects stay aloft for extremely long timescales.',
      technical: 'Commonly classified in ORBITAL between 2,000 km and 35,586 km mean altitude (or below the GEO shell). Semi-synchronous navigation orbits near ~20,200 km (T ≈ 11 h 58 min) pass over similar ground tracks daily. Radiation belts (Van Allen belts) constrain electronics shielding and mission design.'
    },
    whyItMatters: 'Global timing and navigation depend on MEO constellations, and atmospheric drag cannot naturally clear derelict MEO hardware.',
    source: 'Derived from catalogued mean orbital elements.',
    limitations: 'Highly elliptical transfer or Molniya orbits can cross both LEO and MEO/GEO regimes during a single revolution.',
    related: ['leo', 'geo', 'eccentricity'],
    nextModule: { label: 'Toggle LEO / MEO / GEO shells in Visualiser', href: '/visualiser' }
  }),
  geo: c('geo', {
    title: 'Geostationary Orbit (GEO)',
    category: 'basics',
    evidenceTag: 'Observed',
    what: 'A high circular ring about 35,786 km above Earth’s equator where satellites match Earth’s rotation speed.',
    levels: {
      simple: 'A satellite in GEO orbits once every 24 hours above the equator, so it appears to hang over the exact same spot on Earth. TV dishes and many weather satellites point straight at this ring.',
      understand: 'Only one specific altitude (~35,786 km) and near-zero inclination keep a satellite fixed over one longitude. Because Earth cannot pull GEO objects down quickly with drag, retired satellites are usually boosted slightly higher into a “graveyard orbit.”',
      technical: 'A geosynchronous orbit has period matching one sidereal day (≈ 86,164.09 s), yielding semi-major axis a ≈ 42,164 km (altitude ≈ 35,786 km above Rₑ = 6,378.137 km). A geostationary orbit additionally requires i ≈ 0° and e ≈ 0°. Without north–south station-keeping, lunisolar perturbations oscillate inclination over ~53 years.'
    },
    whyItMatters: 'GEO is a finite, valuable orbital resource shared worldwide for broadcast, telecom, and continuous hemisphere weather monitoring.',
    source: 'Derived from catalogued mean orbital elements and regime classification.',
    limitations: 'ORBITAL’s GEO shell label reflects approximate altitude/period criteria and does not prove active station-keeping.',
    related: ['leo', 'meo', 'orbital-period', 'inclination'],
    nextModule: { label: 'Inspect GEO ring in 3D Visualiser', href: '/visualiser' }
  }),
  altitude: c('altitude', {
    title: 'Orbital Altitude',
    category: 'basics',
    evidenceTag: 'Derived',
    what: 'How high an object is above Earth’s surface, measured in kilometres.',
    levels: {
      simple: 'Altitude is the height straight down from the satellite to Earth’s surface. The Space Station usually flies around 400–420 km up—far higher than passenger jets (~10 km), yet much closer than the Moon (~384,400 km).',
      understand: 'Unless an orbit is a perfect circle, its altitude constantly changes between its lowest point (perigee) and highest point (apogee). ORBITAL clearly labels whether a figure is current propagated altitude, apoapsis/periapsis, or mean altitude from semi-major axis.',
      technical: 'Instantaneous geodetic altitude accounts for the WGS-84 oblate ellipsoid; simplified mean altitude uses h_mean = a − Rₑ (Rₑ = 6,378.137 km). For eccentric orbits (e > 0), h_mean is not equal to the time-averaged radial altitude: perigee is a(1 − e) − Rₑ and apogee is a(1 + e) − Rₑ.'
    },
    whyItMatters: 'Altitude shapes what a satellite can see, how fast it travels, how quickly drag pulls it down, and which congested shell it occupies.',
    source: 'Derived locally from SGP4/SDP4 propagation (visualiser) or semi-major axis minus Earth radius (histograms and Trajectory Lab).',
    limitations: 'Does not equal distance from Earth’s centre (radius = altitude + Earth radius). Public mean elements omit short-term manoeuvres.',
    related: ['semi-major-axis', 'eccentricity', 'orbital-velocity', 'orbital-decay'],
    nextModule: { label: 'Compare altitude shells in Traffic Analysis', href: '/traffic-analysis' }
  }),
  inclination: c('inclination', {
    title: 'Orbital Inclination',
    category: 'basics',
    evidenceTag: 'Derived',
    what: 'The tilt angle of an object’s orbital plane compared with Earth’s equator, from 0° to 180°.',
    levels: {
      simple: 'Inclination is how tilted a satellite’s loop is around Earth. At 0° it circles right over the equator; at 90° it passes straight over the North and South Poles like a vertical ribbon.',
      understand: 'An orbit’s inclination sets the highest latitude it flies over—for example, a 51.6° orbit reaches up to 51.6° North and South. Inclinations above 90° are retrograde, meaning the object moves opposite to Earth’s spin.',
      technical: 'Inclination i ∈ [0°, 180°] is the angle between the orbital angular momentum vector h = r × v and Earth’s north polar axis (+Z in TEME/ECI). Note: a Sun-synchronous orbit depends on both altitude and eccentricity as well as inclination because nodal precession dΩ/dt ∝ −J2 cos(i) / (a^(7/2)(1−e²)²); inclination alone (such as 97–98°) does not confirm Sun-synchrony.'
    },
    whyItMatters: 'Objects with similar altitudes but different inclinations cross paths at sharp angles and very high relative speeds.',
    source: 'Mean orbital element reported in TLE/OMM sets (SGP4/SDP4 TEME frame) or set directly in Trajectory Lab.',
    limitations: 'Inclination alone cannot determine whether an orbit is Sun-synchronous or whether two satellites will collide.',
    related: ['raan', 'normal-antinormal', 'relative-velocity', 'geo'],
    nextModule: { label: 'Test inclination changes in Trajectory Lab', href: '/trajectory-lab' }
  }),
  eccentricity: c('eccentricity', {
    title: 'Eccentricity (e)',
    category: 'basics',
    evidenceTag: 'Derived',
    what: 'A number describing how circular or stretched (oval) an orbit is.',
    levels: {
      simple: 'Eccentricity measures how round an orbit is. Zero means a perfect circle; numbers closer to 1 mean a long, stretched oval where the satellite swings close to Earth on one side and far away on the other.',
      understand: 'Most operational LEO and GEO satellites aim for small eccentricities so their altitude stays nearly steady. Transfer orbits and some debris sit on eccentric paths that sweep across several altitude shells.',
      technical: 'For closed Keplerian ellipses, 0 ≤ e < 1, with r_p = a(1 − e) and r_a = a(1 + e). At e = 0 the orbit is circular; at e = 1 the trajectory is parabolic (escape); for e > 1 it is hyperbolic. Mean eccentricity in TLEs differs slightly from osculating instantaneous eccentricity due to short-period perturbations.'
    },
    whyItMatters: 'Eccentric objects dip into lower atmospheric drag near perigee and cross multiple populated altitude bands on every orbit.',
    source: 'Mean element from TLE/OMM catalogue or user-configured element in Trajectory Lab.',
    limitations: 'If an orbit’s perigee dips below ~120–150 km in a real atmosphere, drag dominates—Trajectory Lab’s idealised two-body model does not simulate atmospheric drag.',
    related: ['altitude', 'semi-major-axis', 'orbital-velocity'],
    nextModule: { label: 'Adjust eccentricity in Trajectory Lab', href: '/trajectory-lab' }
  }),
  'orbital-period': c('orbital-period', {
    title: 'Orbital Period (T)',
    category: 'basics',
    evidenceTag: 'Derived',
    what: 'The time it takes a satellite to complete one full trip around Earth.',
    levels: {
      simple: 'Orbital period is the length of one “lap” around Earth. The Space Station completes a lap roughly every 92 minutes—about 15 to 16 times every day—while a GPS satellite takes nearly 12 hours.',
      understand: 'Higher orbits have longer paths AND slower speeds, so period grows quickly with altitude. A satellite at 35,786 km takes a full sidereal day (~23 h 56 min), matching Earth’s rotation.',
      technical: 'By Kepler’s third law in two-body motion, T = 2π √(a³ / μ), where a is the semi-major axis (km) and μ = 398,600.4418 km³/s². Equivalently from mean motion n (rev/day), T_min = 1440 / n.'
    },
    whyItMatters: 'Period determines how frequently a satellite revisits a region and defines the boundary between LEO, MEO, and geosynchronous orbits.',
    source: 'Derived locally from semi-major axis or mean motion in catalogue elements.',
    limitations: 'Computed from mean elements assuming unperturbed period between epochs; manoeuvres and drag alter the actual period over time.',
    related: ['semi-major-axis', 'mean-motion', 'geo', 'orbital-velocity'],
    nextModule: { label: 'Inspect a satellite period in Visualiser', href: '/visualiser' }
  }),
  'orbital-velocity': c('orbital-velocity', {
    title: 'Orbital Velocity',
    category: 'basics',
    evidenceTag: 'Derived',
    what: 'How fast a satellite travels along its path around Earth.',
    levels: {
      simple: 'Satellites move astonishingly fast—around 7.7 km per second in Low Earth Orbit, or roughly 27,700 km/h (about 17,200 mph). That is roughly 30 times faster than a commercial airliner.',
      understand: 'Counterintuitively, higher orbits are slower than lower orbits because Earth’s gravity is weaker farther out. On an oval (eccentric) orbit, a satellite speeds up near its closest point (perigee) and slows down near its farthest point (apogee).',
      technical: 'From the vis-viva equation, v = √(μ(2/r − 1/a)), where r is instantaneous radial distance from Earth’s centre and a is semi-major axis. For a circular orbit (r = a), v_c = √(μ/r). At 550 km altitude, v_c ≈ 7.59 km/s; at GEO (~35,786 km), v_c ≈ 3.07 km/s.'
    },
    whyItMatters: 'Extreme speeds mean even centimetre-sized debris carries enormous kinetic energy (E_k = ½mv²) and leaves very little reaction time during close approaches.',
    source: 'Computed locally from SGP4/SDP4 velocity vectors or two-body vis-viva equations.',
    limitations: 'Velocity in the inertial frame (TEME) differs from speed relative to Earth’s rotating surface or another satellite.',
    related: ['orbit', 'relative-velocity', 'delta-v', 'orbital-period'],
    nextModule: { label: 'Experiment with velocity change in Trajectory Lab', href: '/trajectory-lab' }
  }),
  'orbital-decay': c('orbital-decay', {
    title: 'Orbital Decay',
    category: 'basics',
    evidenceTag: 'Established Science',
    what: 'The gradual loss of altitude caused mainly by friction with Earth’s very thin upper atmosphere.',
    levels: {
      simple: 'Even hundreds of kilometres up, wispy traces of air gently slow satellites down. Over months, years, or centuries, that tiny drag lowers the orbit until the object drops deeper into the atmosphere and usually burns up.',
      understand: 'Decay speed depends heavily on altitude, solar weather (which puffs up the upper atmosphere), the shape of the orbit, and the object’s area-to-mass ratio. It is not governed by one fixed altitude cutoff.',
      technical: 'Atmospheric drag applies an acceleration a_d = −½ ρ (C_D A / m) v_rel² v̂_rel opposing motion relative to the co-rotating atmosphere. Because energy loss decreases a, orbital speed actually increases as altitude drops (the “drag paradox”). Above ~1,000 km, atmospheric density ρ is negligible and lifetimes span centuries to millennia.'
    },
    whyItMatters: 'Natural decay eventually clears some low-altitude debris, while high-LEO, MEO, and GEO objects accumulate unless actively removed or moved.',
    source: 'Established atmospheric-drag physics; NOT simulated in Trajectory Lab’s idealised two-body model.',
    limitations: 'ORBITAL does NOT forecast exact re-entry dates or decay lifetimes because solar flux, attitude, and mass-to-area properties are unavailable.',
    related: ['orbital-lifetime', 'reentry', 'leo', 'debris-mitigation'],
    nextModule: { label: 'Review mitigation limits in Sustainability', href: '/sustainability-observatory' }
  }),
  'semi-major-axis': c('semi-major-axis', {
    title: 'Semi-Major Axis (a)',
    category: 'basics',
    evidenceTag: 'Derived',
    what: 'Half the longest diameter of an elliptical orbit—a measure of its overall size and energy.',
    levels: {
      simple: 'Think of the semi-major axis as the average radius of a satellite’s loop measured from the centre of Earth (not the surface). Bigger value means a bigger orbit.',
      understand: 'Subtracting Earth’s radius (6,378.1 km) gives the mean altitude. In two-body physics, semi-major axis alone determines both the orbit’s specific energy and its orbital period.',
      technical: 'Related to apsides by a = (r_p + r_a) / 2, specific mechanical energy ε = −μ / (2a), and period T = 2π√(a³/μ). In histograms, ORBITAL computes h = a − Rₑ explicitly rather than time-averaged altitude.'
    },
    whyItMatters: 'Changing a satellite’s forward speed directly changes its semi-major axis and therefore its orbital period.',
    source: 'Derived from mean motion (a = (μ / n²)^(1/3)) or state vectors.',
    limitations: 'Measured from Earth’s centre, not sea level; subtract Rₑ to read altitude.',
    related: ['altitude', 'eccentricity', 'orbital-period'],
    nextModule: { label: 'Compare semi-major axis deltas in Trajectory Lab', href: '/trajectory-lab' }
  }),
  raan: c('raan', {
    title: 'RAAN (Ω) — Right Ascension of Ascending Node',
    category: 'basics',
    evidenceTag: 'Derived',
    what: 'The compass-like angle around Earth’s equator where the orbit crosses northward.',
    levels: {
      simple: 'If you tilt a hula hoop around Earth at a fixed angle (inclination), you can still spin the hoop around the North–South axis. RAAN measures which direction the hoop is facing.',
      understand: 'Two satellites at the same altitude and inclination can still pass Earth at completely different times and places if their RAAN values differ. Constellations spread satellites across multiple RAAN planes to cover the whole planet.',
      technical: 'Ω is the angle measured eastward in the equatorial plane from the reference vernal-equinox axis (+X in TEME) to the ascending node vector n = k × h. Earth’s J2 oblateness causes secular nodal precession dΩ/dt ≈ −(3/2) J2 (Rₑ/p)² n cos(i).'
    },
    whyItMatters: 'RAAN spacing keeps constellation planes separated and explains why orbital planes slowly drift around Earth over weeks and months.',
    source: 'Mean orbital element in TLE/OMM sets or editable in Trajectory Lab.',
    limitations: 'Undefined (or arbitrary) for perfectly equatorial orbits (i = 0°).',
    related: ['inclination', 'orbital-elements', 'arg-perigee']
  }),
  'arg-perigee': c('arg-perigee', {
    title: 'Argument of Perigee (ω)',
    category: 'basics',
    evidenceTag: 'Derived',
    what: 'The angle inside the orbital plane showing where the lowest point (perigee) lies.',
    levels: {
      simple: 'On an oval orbit, one end dips closest to Earth. Argument of perigee tells you where along the loop that lowest point sits relative to the equator.',
      understand: 'Together with inclination and RAAN, ω completes the 3D orientation of an elliptical orbit in space. For nearly circular orbits, perigee is barely distinct so ω is less physically significant.',
      technical: 'ω is the angle measured in the orbital plane in the direction of motion from the ascending node vector n to the eccentricity (perigee) vector e.'
    },
    whyItMatters: 'Determines over which hemisphere an eccentric satellite dips lowest (and moves fastest) or lingers highest (and stays in view longest).',
    source: 'Mean orbital element from TLE/OMM sets.',
    limitations: 'Becomes numerically sensitive / ill-defined as eccentricity approaches zero.',
    related: ['eccentricity', 'raan', 'mean-anomaly']
  }),
  'mean-anomaly': c('mean-anomaly', {
    title: 'Mean Anomaly (M)',
    category: 'basics',
    evidenceTag: 'Derived',
    what: 'An angle from 0° to 360° indicating where a satellite is along its orbit at the element epoch time.',
    levels: {
      simple: 'If a satellite’s loop is a clock face, mean anomaly tells you what “position around the loop” the object was at when the measurement was stamped.',
      understand: 'Mean anomaly increases at a steady rate over time (even if the orbit is oval), making it convenient for tracking progress around the orbit between updates.',
      technical: 'M = M₀ + n(t − t₀) = E − e sin(E), where E is the eccentric anomaly solving Kepler’s equation and n is mean motion.'
    },
    whyItMatters: 'Without an anomaly (position along the loop), the other five orbital elements only describe the shape and tilt of the path—not where the object actually is.',
    source: 'Mean orbital element from TLE/OMM sets.',
    limitations: 'Only valid at its stated epoch timestamp; must be propagated forward in time to estimate current position.',
    related: ['orbital-elements', 'tle', 'mean-motion']
  }),
  'mean-motion': c('mean-motion', {
    title: 'Mean Motion (n)',
    category: 'basics',
    evidenceTag: 'Derived',
    what: 'How many full orbits a satellite completes per day.',
    levels: {
      simple: 'Mean motion counts laps per day. Around 15.5 means a low-Earth satellite circles Earth over fifteen times every 24 hours; about 1.0 means once per day (geosynchronous).',
      understand: 'Mean motion is inversely tied to orbital period and directly linked to altitude through Kepler’s third law. A higher mean motion always means a lower, faster orbit.',
      technical: 'Expressed in revolutions per solar day (rev/day) in TLEs, with rad/s conversion n_rad = n_rev · 2π / 86400 and semi-major axis relation a = (μ / n_rad²)^(1/3). In SGP4, Kozai/Brouwer mean motion conventions differ subtly from osculating motion.'
    },
    whyItMatters: 'Lets analysts instantly tell LEO (~12–16 rev/day), MEO (~2–8 rev/day), and GEO (~1.0027 rev/day) apart.',
    source: 'Reported in TLE line 2 / OMM MEAN_MOTION field.',
    limitations: 'Represents mean unperturbed revolutions per day at epoch, not instantaneous ground-track repeats.',
    related: ['orbital-period', 'semi-major-axis', 'tle']
  }),

  // ======================== ORBITAL DATA (8) ========================
  tle: c('tle', {
    title: 'TLE (Two-Line Element Set)',
    category: 'data',
    evidenceTag: 'Observed',
    what: 'A compact, standardised two-line text format that encodes an Earth-orbiting object’s mean orbital elements and drag term.',
    levels: {
      simple: 'A TLE is like a short postal code describing a satellite’s orbit at a specific moment in time. Computers plug those two lines of numbers into a mathematical model to estimate where the object goes next.',
      understand: 'TLEs are generated by fitting observations (radar, optical) into a simplified mean-element format meant specifically to be read by SGP4/SDP4 software. They include a timestamp (epoch) showing when the fit applies.',
      technical: 'Each NORAD Two-Line Element set contains identifier, epoch, ballistic drag term (B*), mean motion derivatives, inclination, RAAN, eccentricity, argument of perigee, mean anomaly, and mean motion in the TEME frame. TLEs carry NO covariance matrix and typically achieve ~1 km-class accuracy near epoch in LEO, degrading over days.'
    },
    whyItMatters: 'TLEs (and their modern XML/JSON sibling, OMM) make public orbital tracking possible worldwide.',
    source: 'KeepTrack API V4 and CelesTrak GP feeds (derived upstream from Space-Track observations).',
    limitations: 'TLEs are mean elements without uncertainty bounds (covariance). Mixing TLE elements with plain Keplerian formulas introduces error; use SGP4/SDP4.',
    related: ['sgp4', 'orbital-elements', 'data-freshness', 'observed-data'],
    nextModule: { label: 'Inspect catalogue element ages in Data Observatory', href: '/data-observatory' }
  }),
  'orbital-elements': c('orbital-elements', {
    title: 'Orbital Elements',
    category: 'data',
    evidenceTag: 'Derived',
    what: 'A set of six numbers (plus a timestamp) that uniquely describe an orbit’s size, shape, tilt, orientation, and object position.',
    levels: {
      simple: 'Instead of listing millions of GPS dots for a satellite’s path, scientists use six numbers that describe the shape and tilt of the loop—plus one number telling you where the satellite is on that loop at a given time.',
      understand: 'The six classical Keplerian elements are semi-major axis (size), eccentricity (roundness), inclination (tilt), RAAN (twist around the equator), argument of perigee (direction of lowest point), and anomaly (position along the loop).',
      technical: 'Classical elements (a, e, i, Ω, ω, M₀ at epoch t₀) map bijectively to 3D position and velocity (r, v) in the two-body problem. In SGP4/TLE catalogues, “mean” elements average out short-period perturbations and must be interpreted with the SGP4/SDP4 propagator.'
    },
    whyItMatters: 'Orbital elements turn complex 3D motion into compact, comparable measurements.',
    source: 'Reported as TLE/OMM mean elements (observed catalogue) or computed analytically from user sliders (Trajectory Lab).',
    limitations: 'Element sets are snapshots tied to an epoch; unmodelled manoeuvres or solar-storm drag cause reality to drift away from them.',
    related: ['tle', 'semi-major-axis', 'eccentricity', 'inclination', 'raan', 'arg-perigee', 'mean-anomaly']
  }),
  sgp4: c('sgp4', {
    title: 'SGP4 / SDP4 Propagator',
    category: 'data',
    evidenceTag: 'Derived',
    what: 'The standard mathematical software model that turns a TLE/OMM record into an estimated position and velocity at any chosen time.',
    levels: {
      simple: 'A TLE is like a snapshot of a runner’s lane and pace. SGP4 is the calculator that predicts roughly where that runner will be a few hours or days later.',
      understand: 'SGP4 handles near-Earth orbits (period under 225 minutes) and includes simplified Earth-bulge and atmospheric-drag effects; SDP4 extends it to higher orbits by adding rough lunar and solar gravity. ORBITAL runs this directly inside your browser.',
      technical: 'Simplified General Perturbations 4 (SGP4/SDP4, Vallado et al. revisitation) propagates Brouwer/Kozai mean elements in the True Equator, Mean Equinox (TEME) frame, incorporating zonal harmonics (J2, J3, J4), simplified power-law drag (via B*), and deep-space resonance/lunisolar terms. Analogy limit: unlike a GPS fix, SGP4 output is an estimate with unquantified error growth.'
    },
    whyItMatters: 'Lets ORBITAL animate tens of thousands of objects in real time without needing live telemetry from each spacecraft.',
    source: 'Local browser computation using vendored satellite.js on active catalogue mean elements.',
    limitations: 'Outputs are estimated ephemerides in TEME/GMST/UTC—not live physical telemetry, not osculating precision orbits, and without covariance.',
    related: ['tle', 'derived-data', 'data-freshness', 'screening-vs-pc'],
    nextModule: { label: 'Check propagation stats in Visualiser', href: '/visualiser' }
  }),
  'catalogue-object': c('catalogue-object', {
    title: 'Catalogue Object',
    category: 'data',
    evidenceTag: 'Observed',
    what: 'Any tracked satellite, rocket body, or piece of space debris that has been assigned an identifier and orbital record.',
    levels: {
      simple: 'A catalogue object is one item on Earth’s official “tracking list” of things orbiting the planet—each gets a unique ID number (called a NORAD ID) so everyone knows which object is being discussed.',
      understand: 'ORBITAL filters out malformed or incomplete entries (records missing IDs or valid orbital elements) and tracks exact counts from raw API response to usable propagated objects.',
      technical: 'Public objects carry a 5-digit (or expanded) NORAD catalogue ID, optional COSPAR international designator, name, objectType, status, and TLE/OMM record. Unnumbered analyst objects or unparseable records are explicitly excluded and counted in ingestion accounting.'
    },
    whyItMatters: 'Clear identifiers let different observatories, operators, and screening tools refer to the exact same object.',
    source: 'KeepTrack API V4 (/v4/sats/brief) or CelesTrak GP stations fallback subset.',
    limitations: 'Being in the catalogue does not mean an object’s physical size, mass, owner control, or live health is known.',
    related: ['catalogue-coverage', 'artificial-satellite', 'space-debris', 'missing-value'],
    nextModule: { label: 'Inspect ingestion accounting in Data Observatory', href: '/data-observatory' }
  }),
  'observed-data': c('observed-data', {
    title: 'Observed / Provider-Reported Data',
    category: 'data',
    evidenceTag: 'Observed',
    what: 'Data read directly from an external space-tracking feed rather than invented or simulated by ORBITAL.',
    levels: {
      simple: 'Observed data comes from real tracking feeds—like the list of satellites, their names, their official IDs, and reported proximity alerts. ORBITAL does not make these records up.',
      understand: 'Even observed data has limits: feeds can be cached, delayed, incomplete, or updated hours to days ago. ORBITAL labels provider-reported facts separately from local calculations and hypothetical simulations.',
      technical: 'In ORBITAL’s epistemic model, “Observed / Provider-Reported” denotes raw counts, classifications, identifiers, epochs, and SOCRATES alert fields read from KeepTrack API V4 or CelesTrak GP endpoints. Upstream records themselves are fitted estimates derived from radar/optical measurements.'
    },
    whyItMatters: 'Distinguishing real reported records from local math and sandbox models prevents misleading conclusions.',
    source: 'KeepTrack API V4 (/v4/sats/brief, /v4/socrates/latest) or CelesTrak GP fallback.',
    limitations: 'Provider metadata (such as country code, operational status, or source timestamp) can still be incomplete or stale.',
    related: ['derived-data', 'synthetic-scenario', 'data-source', 'live-status']
  }),
  'derived-data': c('derived-data', {
    title: 'Derived / Locally Calculated Data',
    category: 'data',
    evidenceTag: 'Derived',
    what: 'Numbers calculated inside ORBITAL from observed catalogue records using physics or statistics.',
    levels: {
      simple: 'When ORBITAL takes a satellite’s official orbit file and calculates where it is right now, how high it is, or how close two paths come, that result is derived data—computed, not directly measured by a sensor.',
      understand: 'Examples include SGP4 propagated positions, altitude and inclination histograms, element age, stale counts, and closest-approach distances between two selected satellites.',
      technical: 'Derived quantities inherit every uncertainty of their input mean elements plus model assumptions (e.g., SGP4 approximations, spherical Earth radius Rₑ = 6,378.137 km in histograms, finite-step + golden-section search in geometric screening).'
    },
    whyItMatters: 'Knowing a number is derived reminds you to check both the freshness of the input data and the assumptions of the calculation.',
    source: 'Computed locally in browser JavaScript or server-side aggregation modules.',
    limitations: 'Derived estimates cannot be more accurate than the underlying mean elements and omit unmodelled forces or manoeuvres.',
    related: ['observed-data', 'synthetic-scenario', 'sgp4', 'geometric-screening']
  }),
  'synthetic-scenario': c('synthetic-scenario', {
    title: 'Synthetic Scenario / Illustrative Model',
    category: 'data',
    evidenceTag: 'Synthetic',
    what: 'A hypothetical “what-if” simulation built for learning—not a live observation of real satellites.',
    levels: {
      simple: 'In the Trajectory Lab or Sustainability sliders, you can try “what if a satellite fires its thruster?” or “what if launches double?” Those experiments are synthetic learning models, not real events happening in space right now.',
      understand: 'Synthetic models deliberately strip away messy real-world complications so cause and effect are easy to see. For example, Trajectory Lab shows pure two-body physics without air drag, and Sustainability shows qualitative directional pressure—not debris forecasts.',
      technical: 'ORBITAL isolates synthetic environments (Keplerian RSW/RTN impulsive burns, deterministic Fibonacci-seeded fragmentation clouds, dimensionless 8–98 policy pressure indices) from observed catalogue environments so hypothetical parameters are never mixed with tracked statistics.'
    },
    whyItMatters: 'Lets beginners safely explore cause and effect without ever mistaking a classroom model for real operational prediction.',
    source: 'Client-side analytical physics and transparent deterministic weighting formulas.',
    limitations: 'Omits operational perturbations, real propulsion profiles, atmospheric density, empirical breakup mass distributions, and calibrated risk.',
    related: ['observed-data', 'derived-data', 'sustainability-limitations'],
    nextModule: { label: 'Experiment in Trajectory Lab', href: '/trajectory-lab' }
  }),
  'data-freshness': c('data-freshness', {
    title: 'Data Freshness & Element Age',
    category: 'data',
    evidenceTag: 'Derived',
    what: 'How recently the upstream orbital data was updated and how old each satellite’s orbit snapshot (epoch) is.',
    levels: {
      simple: 'Just like a weather forecast gets less reliable as it gets older, a satellite’s orbit snapshot loses accuracy over days. Fresh data means closer estimates; old data means bigger uncertainty.',
      understand: 'Notice the difference between “when ORBITAL downloaded the file” (retrieval time) and “when the tracking provider updated the orbits” (source update time). Downloading an old file five seconds ago does NOT make the orbits fresh!',
      technical: 'ORBITAL evaluates three independent clocks via classifyDataFreshness(): (1) retrievalFreshness (fetchedAt), (2) sourceFreshness (sourceUpdatedAt, LIVE ≤ 6 h, RECENT ≤ 24 h, STALE > 24 h), and (3) elementFreshness (medianTleAgeHours and >14d stale share; LIVE requires median ≤ 72 h and stale share < 25% with both metrics present). Overall state is conservatively the worst applicable tier.'
    },
    whyItMatters: 'A satellite may have fired its thruster or experienced solar-storm drag since an old epoch, shifting its true location significantly.',
    source: 'Derived from server timestamps and element epochs; displayed consistently across Visualiser, Traffic, Sustainability, and Data Observatory.',
    limitations: 'Even freshly updated TLEs have unquantified ~1 km-scale uncertainty and no covariance matrix.',
    related: ['live-status', 'tle', 'data-source', 'missing-value'],
    nextModule: { label: 'Inspect freshness clocks in Data Observatory', href: '/data-observatory' }
  }),

  // ======================== TRAFFIC ANALYSIS (7) ========================
  conjunction: c('conjunction', {
    title: 'Conjunction',
    category: 'traffic',
    evidenceTag: 'Observed',
    what: 'An event where two orbiting objects are predicted to pass relatively close to one another.',
    levels: {
      simple: 'A conjunction is a “near pass” in space—two objects crossing nearby neighbourhoods at about the same time. It does NOT automatically mean they will hit each other.',
      understand: 'Thousands of routine conjunctions occur every day in Earth orbit. Operators screen them to decide which rare passes need closer tracking, better covariance data, or a precautionary avoidance manoeuvre.',
      technical: 'A conjunction refers to a predicted local minimum in separation distance |r_A(t) − r_B(t)| below a screening volume/threshold. Operational conjunction assessment uses high-accuracy owner-operator ephemerides and Conjunction Data Messages (CDMs) with 3D position/velocity covariances—not public TLEs alone.'
    },
    whyItMatters: 'Close passes help operators detect potential collision hazards early and coordinate safe avoidance when warranted.',
    source: 'Provider-reported SOCRATES alerts (/api/socrates) and local pairwise SGP4 geometric screening.',
    limitations: 'A conjunction alert is a screening notice, never a confirmed collision or guaranteed impact.',
    related: ['close-approach', 'tca', 'screening-vs-pc', 'miss-distance'],
    nextModule: { label: 'Inspect conjunctions in Traffic Analysis', href: '/traffic-analysis' }
  }),
  'close-approach': c('close-approach', {
    title: 'Close Approach',
    category: 'traffic',
    evidenceTag: 'Derived',
    what: 'The moment and minimum predicted distance when two selected objects pass nearest to each other inside a chosen time window.',
    levels: {
      simple: 'If two satellites travel along crossing loops, the close approach is the point where they come closest together during the next few hours you check.',
      understand: 'How close is “close”? Space is vast, so screening tools often highlight passes under 10 km—still far apart by everyday standards, yet close enough to investigate because orbit uncertainty can span kilometres.',
      technical: 'Found by sampling |r_A(t) − r_B(t)| over [t₀, t₀ + ΔT] and refining local minima via golden-section search on SGP4/SDP4 propagated TEME state vectors.'
    },
    whyItMatters: 'Shows both timing and geometry so analysts can distinguish harmless high-altitude flybys from noteworthy orbital intersections.',
    source: 'Computed locally in Traffic Analysis or reported via SOCRATES screening feed.',
    limitations: 'Depends strongly on the search window length, sampling resolution, and element epoch ages.',
    related: ['conjunction', 'tca', 'miss-distance', 'geometric-screening']
  }),
  tca: c('tca', {
    title: 'Time of Closest Approach (TCA)',
    category: 'traffic',
    evidenceTag: 'Derived',
    what: 'The exact timestamp when two objects are predicted to reach their minimum separation distance.',
    levels: {
      simple: 'TCA is the clock time when the two objects are closest to each other during a pass—like knowing the exact minute two planes will cross the same intersection at different heights.',
      understand: 'ORBITAL compares each SOCRATES event’s TCA against the current wall-clock time to separate Upcoming alerts from Historical (already passed) events and Invalid timestamps.',
      technical: 't_TCA = argmin_t |r_A(t) − r_B(t)| within the screening window, expressed in UTC (with optional local-time display). Past TCA events remain useful for retrospective comparison but are NOT active future risks.'
    },
    whyItMatters: 'Knowing whether a pass is upcoming or already historical prevents outdated alerts from being mistaken for live warnings.',
    source: 'Provider-reported TOCA/TCA field (SOCRATES) or refined minimum timestamp from local SGP4 screening.',
    limitations: 'If either object manoeuvres or has a stale epoch, true TCA can shift by seconds or more.',
    related: ['conjunction', 'miss-distance', 'data-freshness']
  }),
  'relative-velocity': c('relative-velocity', {
    title: 'Relative Velocity',
    category: 'traffic',
    evidenceTag: 'Derived',
    what: 'How fast one object is moving compared with another at the moment of closest approach.',
    levels: {
      simple: 'If two cars drive in the same direction at 100 km/h, their relative speed is tiny. If they meet head-on, their relative speed is 200 km/h. In orbit, crossing paths regularly meet at 10 to 15 km per second—tens of times faster than a rifle bullet.',
      understand: 'Crossing angle (driven largely by inclination difference) controls relative speed. Parallel satellites in the same plane pass relatively slowly; opposite-direction polar orbits pass nearly head-on.',
      technical: 'v_rel = |v_A(t_TCA) − v_B(t_TCA)| computed in the common inertial frame (TEME) at TCA. In LEO, typical non-coplanar conjunctions reach ~7–15 km/s, yielding enormous specific kinetic energy in impact events.'
    },
    whyItMatters: 'High relative speeds leave little reaction time and determine the destructive energy of a hypothetical collision.',
    source: 'Provider-reported SOCRATES REL_SPEED or local SGP4 velocity difference at TCA.',
    limitations: 'High relative velocity alone does NOT indicate high collision likelihood; miss distance and covariance matter critically.',
    related: ['orbital-velocity', 'inclination', 'miss-distance']
  }),
  'miss-distance': c('miss-distance', {
    title: 'Miss Distance (Minimum Range)',
    category: 'traffic',
    evidenceTag: 'Derived',
    what: 'The shortest straight-line distance predicted between the centres of two objects at TCA.',
    levels: {
      simple: 'Miss distance is simply how far apart the two objects are predicted to be at their closest moment—for example, 4.2 km apart.',
      understand: 'Without knowing how accurate each orbit prediction is, a small miss distance cannot tell you the actual chance of a hit. Two objects predicted 2 km apart with huge uncertainty might actually pass 10 km apart—or much closer.',
      technical: 'd_min = min_t |r_A(t) − r_B(t)| (reported in km as MIN_RNG in SOCRATES or computed geometrically in Traffic Analysis). Does NOT include radial/in-track/cross-track uncertainty ellipsoids (covariance) or combined hard-body radius.'
    },
    whyItMatters: 'Miss distance is the primary quick geometric filter used to shortlist passes for deeper analysis.',
    source: 'SOCRATES MIN_RNG field or local SGP4 geometric screening.',
    limitations: 'Miss distance without covariance is NOT a collision probability.',
    related: ['screening-vs-pc', 'tca', 'close-approach']
  }),
  'geometric-screening': c('geometric-screening', {
    title: 'Geometric Screening',
    category: 'traffic',
    evidenceTag: 'Derived',
    what: 'Checking where two estimated orbital paths pass closest using only position and velocity—without uncertainty ellipses.',
    levels: {
      simple: 'Geometric screening asks: “Based on our best single guess of each orbit, how close do these two points get?” It is like checking where two train timetables come nearest without knowing if either train is running late.',
      understand: 'ORBITAL’s local Close Approach calculator steps through time using SGP4 and refines the nearest point. It lets you explore orbital geometry and compare results with provider SOCRATES reports.',
      technical: 'Evaluates deterministic point-state separation d(t) = |r_A(t) − r_B(t)| using mean-element SGP4 propagation in TEME, coarse sampling, and golden-section refinement. Omits full 6×6 state covariance matrices, manoeuvre plans, and hard-body radius integration.'
    },
    whyItMatters: 'Educational screening helps reveal crossing geometries and compare how provider screening differs from local SGP4 calculations.',
    source: 'Local browser computation in Traffic Analysis.',
    limitations: 'Cannot output certified collision probability (Pc) or replace operational spaceflight-safety screening.',
    related: ['screening-vs-pc', 'miss-distance', 'sgp4']
  }),
  'screening-vs-pc': c('screening-vs-pc', {
    title: 'Why Geometric Screening ≠ Operational Collision Probability (Pc)',
    category: 'traffic',
    evidenceTag: 'System Limit',
    what: 'The critical scientific difference between a close-pass alert and a real probability of collision.',
    levels: {
      simple: 'Saying “two buses are scheduled to pass 3 metres apart” is very different from knowing the exact chance they will actually touch. Real collision probability needs to know how fuzzy each object’s predicted location is—and public catalogues do not include that fuzziness.',
      understand: 'Public feeds (including SOCRATES MAX_PROB values, especially when shown with DILUTION_THRESHOLD = 0 or capped at 1) are uncalibrated screening flags, NOT operational risk probabilities. Operators rely on private Conjunction Data Messages (CDMs) with full uncertainty ellipsoids and object sizes.',
      technical: 'Operational Pc integrates the joint relative-position probability density (derived from 3D/6D covariance matrices C_A + C_B projected onto the B-plane orthogonal to v_rel) over the combined hard-body radius R_H. Because public TLEs omit covariance and hard-body dimensions, ORBITAL cannot compute operational Pc and explicitly treats SOCRATES MAX_PROB as a unitless, non-Pc screening metric.'
    },
    whyItMatters: 'Mistaking a screening number for a real probability can cause false alarm or unjustified confidence.',
    source: 'Established spaceflight-safety standard (CCSDS CDM / Alfano-Foster 2D Pc formulation) vs public TLE limits.',
    limitations: 'No operational Pc, CDM, or manoeuvre-recommendation data is available anywhere in ORBITAL.',
    related: ['conjunction', 'geometric-screening', 'miss-distance', 'observed-data']
  }),

  // ======================== TRAJECTORY LAB (7) ========================
  trajectory: c('trajectory', {
    title: 'Trajectory',
    category: 'trajectory',
    evidenceTag: 'Synthetic',
    what: 'The continuous path an object follows through space over time under the forces acting on it.',
    levels: {
      simple: 'A trajectory is the route a spacecraft traces through space from one moment to the next—like drawing a glowing trail behind a paper aeroplane.',
      understand: 'In Trajectory Lab, you see two trajectories side by side: the dashed baseline orbit before a burn and the solid cyan modified orbit after applying an idealised speed change.',
      technical: 'In two-body Keplerian mechanics, r(t) satisfies r̈ = −μr/|r|³ and traces a fixed conic section in inertial space. Real trajectories deviate from fixed ellipses due to non-spherical gravity (J2+), drag, SRP, and third-body attractions.'
    },
    whyItMatters: 'Visualising before-and-after trajectories makes abstract velocity equations immediately intuitive.',
    source: 'Idealised two-body analytical propagation in Trajectory Lab.',
    limitations: 'Sandbox trajectories are hypothetical educational curves, not operational flight predictions.',
    related: ['orbit', 'delta-v', 'orbital-maneuver'],
    nextModule: { label: 'Run a trajectory test in Trajectory Lab', href: '/trajectory-lab' }
  }),
  'delta-v': c('delta-v', {
    title: 'Velocity Change (Δv)',
    category: 'trajectory',
    evidenceTag: 'Synthetic',
    what: '“Delta-v” means a change in speed or direction—the fundamental currency of moving in space.',
    levels: {
      simple: 'On Earth, fuel cost depends on distance driven. In space, there is no road friction—what matters is how much you can change your velocity (measured in metres per second, or m/s). That change is called Δv.',
      understand: 'Firing a rocket engine adds a Δv push in a chosen direction. Even a modest 50–100 m/s push in LEO noticeably reshapes an orbit’s height, while tilting an orbital plane requires much larger Δv.',
      technical: 'Δv = |Δv⃗| (m/s or km/s) represents the integrated propulsive acceleration ∫|T/m|dt. Trajectory Lab applies an instantaneous (impulsive) approximation v⁺ = v⁻ + Δv⃗ in the local RSW/RTN frame (radial, along-track, cross-track). Finite-burn losses are omitted.'
    },
    whyItMatters: 'Every spacecraft carries limited propellant, so its total Δv budget dictates how high it can climb, what planes it can reach, and whether it can de-orbit at end of life.',
    source: 'User-configured slider inside Trajectory Lab (synthetic two-body model).',
    limitations: 'Instantaneous impulse assumes zero burn duration and omits mass change (Tsiolkovsky rocket equation) and perturbations.',
    related: ['orbital-maneuver', 'prograde-burn', 'retrograde-burn', 'normal-antinormal', 'velocity-changes-orbit'],
    nextModule: { label: 'Adjust Δv slider in Trajectory Lab', href: '/trajectory-lab' }
  }),
  'orbital-maneuver': c('orbital-maneuver', {
    title: 'Orbital Manoeuvre',
    category: 'trajectory',
    evidenceTag: 'Synthetic',
    what: 'A planned thruster firing that changes a spacecraft’s speed or direction to shift its orbit.',
    levels: {
      simple: 'An orbital manoeuvre is how a spacecraft steers—raising its orbit, lowering it toward re-entry, dodging a tracked close pass, or changing its tilt.',
      understand: 'Real burns happen over seconds to minutes (or hours for electric thrusters), guided by flight-dynamics teams. Trajectory Lab compresses a burn into a single instant so you can immediately see the physics.',
      technical: 'A two-body impulsive manoeuvre transforms the state vector (r, v⁻) → (r, v⁻ + Δv⃗), yielding a new osculating element set (a, e, i, Ω, ω, ν) passing through the same burn point r.'
    },
    whyItMatters: 'Manoeuvres enable station-keeping, collision avoidance, orbit raising, and post-mission disposal.',
    source: 'Synthetic RSW/RTN calculation in Trajectory Lab.',
    limitations: 'Idealised sandbox model—NEVER use Trajectory Lab outputs as operational spacecraft manoeuvre commands.',
    related: ['delta-v', 'prograde-burn', 'retrograde-burn', 'normal-antinormal']
  }),
  'prograde-burn': c('prograde-burn', {
    title: 'Prograde Burn',
    category: 'trajectory',
    evidenceTag: 'Synthetic',
    what: 'Firing forward along the direction the spacecraft is already travelling.',
    levels: {
      simple: 'A prograde burn speeds the spacecraft up in the direction it is moving. Surprisingly, this lifts the FAR side of the orbit higher instead of immediately shooting the spacecraft straight up.',
      understand: 'Because an orbit is a closed loop that must pass back through the burn point, adding forward energy stretches the opposite point (apoapsis) outward while leaving the burn point altitude unchanged.',
      technical: 'Δv⃗ = +Δv · T̂ (positive along-track unit vector). Increases specific orbital energy ε = v²/2 − μ/r, raising semi-major axis a and typically apoapsis r_a (if burned at periapsis, periapsis remains r_p while r_a increases).'
    },
    whyItMatters: 'Prograde burns are the most fuel-efficient way to raise an orbit or begin climbing toward higher altitudes.',
    source: 'Trajectory Lab RSW/RTN burn model.',
    limitations: 'Omits finite burn duration and atmospheric drag.',
    related: ['retrograde-burn', 'delta-v', 'velocity-changes-orbit']
  }),
  'retrograde-burn': c('retrograde-burn', {
    title: 'Retrograde Burn',
    category: 'trajectory',
    evidenceTag: 'Synthetic',
    what: 'Firing backward against the spacecraft’s direction of motion to slow it down.',
    levels: {
      simple: 'A retrograde burn taps the brakes. Slowing down causes the spacecraft to drop closer to Earth on the opposite side of its loop—lowering its lowest point (perigee).',
      understand: 'Spacecraft lower their orbits with retrograde burns to bring retired hardware toward denser air for disposal or begin re-entry.',
      technical: 'Δv⃗ = −Δv · T̂ (negative along-track). Reduces specific energy ε, shrinking semi-major axis a and lowering the opposite apsis. Trajectory Lab shows the new perigee altitude but does NOT simulate atmospheric braking or actual re-entry heating.'
    },
    whyItMatters: 'Core technique for de-orbiting, collision avoidance phasing, and post-mission disposal.',
    source: 'Trajectory Lab RSW/RTN burn model.',
    limitations: 'Does NOT simulate atmospheric entry, burn-up, or re-entry lifetime.',
    related: ['prograde-burn', 'reentry', 'debris-mitigation']
  }),
  'normal-antinormal': c('normal-antinormal', {
    title: 'Normal & Anti-Normal Directions',
    category: 'trajectory',
    evidenceTag: 'Synthetic',
    what: 'Pushing sideways perpendicular to the orbital plane to tilt the orbit (change inclination).',
    levels: {
      simple: 'Imagine running around a flat track and shoving yourself sideways off the plane of the track. Normal and anti-normal burns twist the tilt of your orbital loop left or right without meaning to change its height.',
      understand: 'Normal pushes in the direction of the orbit’s angular-momentum axis (tilting one way); anti-normal pushes the opposite way. Plane changes are notoriously “expensive” in fuel at low Earth speeds.',
      technical: 'Δv⃗ = ±Δv · Ŵ, where Ŵ = (r × v)/|r × v|. Rotates the orbital plane about the position vector r. For a pure inclination change Δi on a circular orbit of speed v, Δv = 2v sin(Δi / 2)—very large in LEO (v ≈ 7.6 km/s), which is why operators combine plane changes with high apoapsis whenever possible.'
    },
    whyItMatters: 'Explains why launching directly into the desired inclination matters so much in space mission design.',
    source: 'Trajectory Lab RSW/RTN burn model.',
    limitations: 'At large Δv, a straight impulsive burn perpendicular to initial v also slightly raises orbital energy (total speed √(v² + Δv²)).',
    related: ['inclination', 'delta-v', 'orbital-maneuver']
  }),
  'velocity-changes-orbit': c('velocity-changes-orbit', {
    title: 'How Changing Velocity Changes an Orbit',
    category: 'trajectory',
    evidenceTag: 'Established Science',
    what: 'Why firing a thruster changes the shape and size of the ENTIRE loop—and always leaves the burn point on the new path.',
    levels: {
      simple: 'A thruster burn cannot teleport a spacecraft to a new height. Instead, it leaves the spacecraft at the same spot with a new speed or direction—so the new loop passes through that spot and swings higher, lower, or tilted elsewhere.',
      understand: 'Speed forward/backward changes orbit energy (height & period). Pushing sideways tilts the plane. Pushing straight in or out (radial) rotates the oval without adding much energy compared to prograde/retrograde.',
      technical: 'Every impulsive manoeuvre satisfies r⁺ = r⁻ and v⁺ = v⁻ + Δv⃗, altering specific energy ε = v²/2 − μ/r (via v · Δv + ½Δv²) and specific angular momentum h = r × v. Analogy limit: real continuous low-thrust electric engines spiral smoothly instead of snapping between two ellipses.'
    },
    whyItMatters: 'This single rule explains Hohmann transfers, rendezvous phasing, avoidance burns, and why spaceflight navigation feels so different from driving or flying.',
    source: 'Classical two-body astrodynamics demonstrated interactively in Trajectory Lab.',
    limitations: 'Idealised single-impulse model omits continuous thrust, J2 drift, drag, and mass loss.',
    related: ['delta-v', 'prograde-burn', 'retrograde-burn', 'normal-antinormal']
  }),
  'fragmentation-cloud': c('fragmentation-cloud', {
    title: 'Synthetic Fragmentation Cloud',
    category: 'trajectory',
    evidenceTag: 'Synthetic',
    what: 'An illustrative visual spread of simulated particles launched outward from one point to demonstrate how breakups scatter debris.',
    levels: {
      simple: 'When an object breaks apart in orbit, pieces fly outward in many directions and immediately enter slightly different loops. Over time they spread into a shell around Earth.',
      understand: 'In Trajectory Lab, a deterministic seeded pattern launches virtual fragments evenly in all directions so you can watch them separate cleanly without pretending it models a real explosion.',
      technical: 'Generated via deterministic seeded Fibonacci-jittered isotropic unit-sphere Δv vectors propagated under idealised two-body Keplerian motion. Explicitly omits NASA EVOLVE/Standard Breakup Model mass, area-to-mass ratio, velocity-distribution statistics, and atmospheric drag.'
    },
    whyItMatters: 'Demonstrates visually why one breakup can affect a wide altitude band rather than staying at one point.',
    source: 'Deterministic synthetic visualisation in Trajectory Lab.',
    limitations: 'Not a forensic breakup model or debris-risk simulation.',
    related: ['space-debris', 'kessler-syndrome', 'synthetic-scenario']
  }),

  // ======================== SUSTAINABILITY (6) ========================
  'orbital-congestion': c('orbital-congestion', {
    title: 'Orbital Congestion',
    category: 'sustainability',
    evidenceTag: 'Observed',
    what: 'The crowding of active satellites, spent rocket stages, and debris inside popular altitude shells.',
    levels: {
      simple: 'Just like rush-hour traffic jams happen on a few popular highways even when open countryside exists nearby, most satellites and debris crowd into a handful of useful altitude bands in Low Earth Orbit.',
      understand: 'Because useful shells (such as 500–600 km or 750–950 km) offer balanced imaging resolution, signal delay, and launch cost, traffic concentrates there—increasing close-approach screening workload and long-term risk if objects break up.',
      technical: 'Spatial density varies by orders of magnitude with altitude and inclination. Public snapshot counts reveal shell occupancy of tracked objects only; untracked debris and unannounced manoeuvres are excluded.'
    },
    whyItMatters: 'Crowding raises coordination demands on operators and shapes post-mission disposal and debris-removal policies.',
    source: 'Observed catalogue distributions in Traffic Analysis and Sustainability Observatory.',
    limitations: 'Object count alone is not collision probability; geometry, manoeuvrability, and tracking quality also matter.',
    related: ['leo', 'space-debris', 'debris-mitigation', 'kessler-syndrome'],
    nextModule: { label: 'View shell composition in Sustainability', href: '/sustainability-observatory' }
  }),
  'debris-mitigation': c('debris-mitigation', {
    title: 'Orbital Debris Mitigation',
    category: 'sustainability',
    evidenceTag: 'Established Science',
    what: 'Practical design and operating practices that prevent new space debris from being created and shorten how long dead hardware stays in orbit.',
    levels: {
      simple: 'Mitigation means cleaning up after yourself in space—passivating old fuel tanks so they do not explode, dropping fewer loose parts, steering carefully, and retiring satellites out of busy lanes when their mission ends.',
      understand: 'Major levers include post-mission disposal (PMD), collision-avoidance coordination, reducing launch-related debris, and active debris removal (ADR) for large derelict bodies. Rules vary by country and agency.',
      technical: 'Common frameworks (IADC guidelines, national licensing regimes such as the FCC 5-year LEO disposal rule in the US) are policy standards rather than a single universal global law. ORBITAL’s Sustainability Observatory compares policy levers qualitatively using transparent illustrative weights.'
    },
    whyItMatters: 'Keeping busy orbital shells usable over future decades depends primarily on limiting new debris generation and derelict residence times.',
    source: 'Established space-sustainability principles; interactive comparison uses illustrative weights.',
    limitations: 'Policy timelines differ across jurisdictions; qualitative indices do not predict compliance rates or debris counts.',
    related: ['post-mission-disposal', 'active-debris-removal', 'sustainability-limitations']
  }),
  'post-mission-disposal': c('post-mission-disposal', {
    title: 'Post-Mission Disposal (PMD)',
    category: 'sustainability',
    evidenceTag: 'Illustrative',
    what: 'Moving a satellite out of busy orbital lanes at the end of its working life.',
    levels: {
      simple: 'When a satellite finishes its job, operators either lower it so the atmosphere clears it within years, or (for very high orbits like GEO) park it slightly higher in a quiet graveyard ring.',
      understand: 'Historically many guidelines cited 25 years for LEO disposal; newer policies in several jurisdictions target 5 years. Shorter disposal windows reduce how long dead spacecraft linger in crowded shells.',
      technical: 'Executed via de-orbit retrograde burns in LEO or re-orbiting above GEO (+235 km plus area-to-mass allowance). Disposal rules vary by licensing authority and are not a single universal treaty requirement.'
    },
    whyItMatters: 'Faster disposal reduces the backlog of non-manoeuvrable derelicts competing for space.',
    source: 'General international guidelines; scenario control in Sustainability Observatory.',
    limitations: 'Disposal reliability requires working propulsion and power at end of life; failed satellites cannot always execute PMD.',
    related: ['debris-mitigation', 'orbital-lifetime', 'reentry']
  }),
  'active-debris-removal': c('active-debris-removal', {
    title: 'Active Debris Removal (ADR)',
    category: 'sustainability',
    evidenceTag: 'Illustrative',
    what: 'Sending a dedicated servicing spacecraft to capture and remove a large derelict object such as a spent rocket body or dead satellite.',
    levels: {
      simple: 'Because dead satellites cannot steer themselves down, ADR works like a space tow truck that grabs big risky derelicts and pulls them safely lower so they decay.',
      understand: 'ADR focuses on a small number of large, massive derelicts in crowded shells—removing them reduces the potential mass available for huge future breakups. Capturing tiny scattered fragments remains an unsolved operational challenge.',
      technical: 'Requires rendezvous and proximity operations with uncooperative, potentially tumbling targets. Policy comparisons treat ADR as a complement to—not replacement for—high PMD compliance and fragmentation prevention.'
    },
    whyItMatters: 'In high-altitude legacy shells where drag takes centuries, ADR is the primary way to reduce existing large-body mass.',
    source: 'Established engineering literature; illustrative policy slider in Sustainability Observatory.',
    limitations: 'Current ADR technology is still early-stage, costly, and legally/technically complex (state ownership of objects).',
    related: ['debris-mitigation', 'orbital-congestion', 'kessler-syndrome']
  }),
  'orbital-lifetime': c('orbital-lifetime', {
    title: 'Orbital Lifetime',
    category: 'sustainability',
    evidenceTag: 'Established Science',
    what: 'How long an object remains in orbit before atmospheric drag brings it back down to Earth.',
    levels: {
      simple: 'A very low satellite might fall back in weeks or months; one at 550 km might stay up for a few years; one at 1,000 km can stay for centuries.',
      understand: 'Lifetime depends on altitude, eccentricity (how low it dips), area-to-mass ratio (light bulky objects fall faster), and the Sun’s ~11-year activity cycle—never one fixed number for an altitude.',
      technical: 'Estimated operationally via numerical propagation with thermospheric density models (e.g., NRLMSISE-00, JB2008), ballistic coefficient B = C_D A / m, and solar/geomagnetic flux forecasts (F10.7, Ap). ORBITAL does NOT compute certified lifetimes.'
    },
    whyItMatters: 'Long orbital lifetimes mean debris created today can stay hazardous for generations.',
    source: 'Established astrodynamics concept.',
    limitations: 'ORBITAL provides qualitative context only—no certified decay-time estimates or re-entry windows.',
    related: ['orbital-decay', 'reentry', 'post-mission-disposal']
  }),
  reentry: c('reentry', {
    title: 'Atmospheric Re-entry',
    category: 'sustainability',
    evidenceTag: 'Established Science',
    what: 'When an orbiting object drops deeply enough into Earth’s atmosphere that intense air friction rapidly slows, heats, and usually breaks it apart.',
    levels: {
      simple: 'As a falling satellite hits thicker air, extreme friction heats the air in front of it into a glowing plasma. Most small objects burn up completely high overhead; larger dense parts can sometimes reach the ground.',
      understand: 'Controlled re-entries steer spacecraft into remote ocean regions; uncontrolled re-entries happen naturally as orbits decay, with wide uncertainty about the exact landing corridor until the final hours.',
      technical: 'Aero-thermodynamic deceleration peaks well below ~100–120 km altitude as dynamic pressure ½ρv² climbs sharply. Trajectory Lab’s idealised two-body model excludes atmosphere and cannot predict re-entry heating, break-up, or casualty risk.'
    },
    whyItMatters: 'Understanding re-entry distinguishes safe end-of-life disposal from uncontrolled ground hazards.',
    source: 'Established aerospace physics.',
    limitations: 'ORBITAL does NOT predict re-entry ground tracks, survive-to-ground mass, or impact locations.',
    related: ['orbital-decay', 'orbital-lifetime', 'retrograde-burn']
  }),
  'kessler-syndrome': c('kessler-syndrome', {
    title: 'Kessler Syndrome',
    category: 'sustainability',
    evidenceTag: 'Established Science',
    what: 'A potential self-sustaining chain reaction where collisions in orbit generate debris that triggers further collisions.',
    levels: {
      simple: 'In a very crowded orbital lane, one crash can scatter thousands of fast pieces. If those pieces cause more crashes faster than natural drag clears them, debris could snowball over decades.',
      understand: 'First analysed by Donald Kessler and Burton Cour-Palais (1978), Kessler-style cascading is a conditional, long-term feedback process—not a sudden overnight wall of junk and not inevitable if mitigation works.',
      technical: 'Depends on local spatial density, target cross-section, breakup fragment distributions, natural atmospheric sink rate, and launch/PMD/ADR rates. Analogy limit: it is NOT like a movie chain of instant explosions across the whole sky; orbital cascading unfolds unevenly over decades within specific shells.'
    },
    whyItMatters: 'Motivates international debris-mitigation standards, collision avoidance, and active removal of large derelict bodies.',
    source: 'Established orbital-debris research literature (conceptual context only inside ORBITAL).',
    limitations: 'ORBITAL does NOT model or forecast Kessler thresholds or multi-decade debris counts.',
    related: ['space-debris', 'orbital-congestion', 'debris-mitigation', 'sustainability-limitations']
  }),
  'sustainability-limitations': c('sustainability-limitations', {
    title: 'Limitations of Sustainability Indicators',
    category: 'sustainability',
    evidenceTag: 'Illustrative',
    what: 'Why ORBITAL’s policy pressure bars are directional learning comparisons—never certified predictions of future debris.',
    levels: {
      simple: 'The sliders in Sustainability Observatory show which choices generally push crowding pressure up or down. They are like a simple balance scale for understanding trade-offs—not a crystal ball predicting exact numbers of debris in 2050.',
      understand: 'Real multi-decade forecasts require complex Monte Carlo evolutionary simulations, historical launch records, solar-flux scenarios, and calibrated breakup models—none of which are supplied by a single live catalogue snapshot.',
      technical: 'Sustainability Observatory indices use deterministic, uncalibrated additive weights clamped to [8, 98] on a dimensionless 0–100 display scale. They carry zero empirical calibration, zero historical time-series reconstruction, and zero collision-probability equivalence.'
    },
    whyItMatters: 'Prevents educational comparisons from being mistaken for validated scientific forecasts or policy mandates.',
    source: 'Transparent methodology table inside Sustainability Observatory.',
    limitations: 'Dimensionless relative index only—cannot predict physical object counts, collision risk, or legal compliance.',
    related: ['synthetic-scenario', 'debris-mitigation', 'kessler-syndrome'],
    nextModule: { label: 'Read methodology in Sustainability', href: '/sustainability-observatory' }
  }),

  // ======================== DATA OBSERVATORY (5) ========================
  'data-source': c('data-source', {
    title: 'Data Source',
    category: 'observatory',
    evidenceTag: 'Observed',
    what: 'The external tracking feed supplying the orbital records currently shown in ORBITAL.',
    levels: {
      simple: 'The data source tells you where ORBITAL got its satellite list—normally the full KeepTrack API V4 catalogue, or a small CelesTrak backup list of space stations if the main feed is unreachable.',
      understand: 'Knowing the active source matters enormously: the full catalogue holds tens of thousands of tracked objects, whereas the backup stations subset holds only a tiny fraction and is NEVER the full orbital population.',
      technical: 'Primary source: KeepTrack API V4 (/v4/sats/brief, enriched with /v4/sats/debris, /v4/sats/geo, and /v4/metrics/debris/count; CC BY-NC 4.0). Fallback source: CelesTrak GP stations feed (GROUP=stations). Offline fallback: clearly flagged synthetic demo orbits.'
    },
    whyItMatters: 'You cannot trust a chart total or debris count without knowing whether it came from the full catalogue or a tiny backup subset.',
    source: 'Server status headers and /api/catalogue/status.',
    limitations: 'Upstream availability, rate limits, and third-party classification conventions are outside ORBITAL’s control.',
    related: ['catalogue-coverage', 'live-status', 'observed-data'],
    nextModule: { label: 'Inspect active provider in Data Observatory', href: '/data-observatory' }
  }),
  'catalogue-coverage': c('catalogue-coverage', {
    title: 'Catalogue Coverage',
    category: 'observatory',
    evidenceTag: 'Observed',
    what: 'How much of the real orbital population is actually included in the displayed dataset.',
    levels: {
      simple: 'Think of the catalogue as a map of all ships large enough for harbour radar to spot. It shows tens of thousands of tracked objects—but misses vast numbers of tiny unspotted debris fragments.',
      understand: 'Coverage shrinks further during ingestion when raw records lack IDs or valid orbital numbers, or when a backup feed replaces the full dataset.',
      technical: 'Ingestion accounting separates rawReturned, duplicatesRemoved, missingIdCount, missingElementsCount, invalidElementsCount, and usableElements. Tracked catalogues cover mainly objects ≥ ~10 cm in LEO and larger in higher regimes; statistical small-debris populations are outside public TLE/OMM catalogues.'
    },
    whyItMatters: 'Explains why “total objects shown” is NOT “every piece of debris in space.”',
    source: 'Catalogue ingestion accounting in Data Observatory and Visualiser.',
    limitations: 'Small untracked debris, classified objects, and unnumbered analyst entries are absent or incomplete.',
    related: ['space-debris', 'catalogue-object', 'missing-value'],
    nextModule: { label: 'View ingestion funnel in Data Observatory', href: '/data-observatory' }
  }),
  'data-freshness-obs': c('data-freshness-obs', {
    title: 'Source Updated vs Retrieved Time',
    category: 'observatory',
    evidenceTag: 'Derived',
    what: 'Why ORBITAL displays two separate timestamps instead of one.',
    levels: {
      simple: '“Retrieved” is when ORBITAL picked up the newspaper; “Source Updated” is when the newspaper was actually printed. Picking up last week’s paper today does not make it today’s news.',
      understand: 'If an upstream provider’s update timestamp is missing or old, ORBITAL never substitutes its own download clock to pretend the data is new.',
      technical: 'sourceUpdatedAt comes strictly from upstream metadata (/v4/sats/brief/last-update or HTTP Last-Modified). fetchedAt/retrievedAt records server fetch time; revalidatedAt records HTTP 304 confirmations without overwriting retrieval or source timestamps.'
    },
    whyItMatters: 'Prevents stale orbital snapshots from being mistaken for freshly observed data.',
    source: 'Server metadata tracked in server/keeptrack.js and evaluated by observatory-status.js.',
    limitations: 'When upstream metadata omits sourceUpdatedAt, ORBITAL truthfully reports it as unavailable.',
    related: ['data-freshness', 'live-status', 'missing-value']
  }),
  'live-status': c('live-status', {
    title: 'What Does “LIVE” Actually Mean?',
    category: 'observatory',
    evidenceTag: 'Derived',
    what: 'A strict freshness label confirming that the full catalogue source and orbital-element ages are verified as current.',
    levels: {
      simple: 'LIVE does NOT mean a live webcam or millisecond GPS signal from every satellite. It means ORBITAL checked the real tracking catalogue, confirmed the provider updated it recently, and checked that the orbit snapshots themselves are fresh.',
      understand: 'If the source timestamp is missing, the label becomes UNVERIFIED rather than LIVE. If elements are old, it shows STALE. If served from cache, it shows CACHED. If on backup feeds, it shows FALLBACK.',
      technical: 'LIVE requires ALL of: source === "keeptrack", !cacheHit, sourceUpdatedAt age ≤ 6 h, BOTH medianTleAgeHours and staleShare present, medianTleAgeHours ≤ 72 h, and staleShare (<14d inverse) < 25%. Failing any check degrades the badge conservatively via classifyDataFreshness().'
    },
    whyItMatters: 'Stops misleading “green LIVE” labels when data is actually cached, stale, missing timestamps, or only a small backup feed.',
    source: 'Shared classifyDataFreshness() logic in observatory-status.js.',
    limitations: 'Even LIVE status still reflects mean SGP4/SDP4 elements—never live physical telemetry or covariance.',
    related: ['data-freshness', 'data-freshness-obs', 'data-source']
  }),
  'missing-value': c('missing-value', {
    title: 'Missing or Unavailable Values',
    category: 'observatory',
    evidenceTag: 'System Limit',
    what: 'Why ORBITAL intentionally shows “Unavailable” or “Unknown” instead of guessing a number or showing zero.',
    levels: {
      simple: 'If a satellite’s status or update time is not provided by the tracking feed, writing “0” or “Inactive” would be misleading. Saying “Unavailable” tells you honestly what we do not know.',
      understand: 'Missing operational status does not mean a rocket body is harmless, and missing covariance does not mean collision risk is zero. Scientific honesty separates genuine zero from missing information.',
      technical: 'Strict numeric parsers reject null, undefined, booleans, empty strings, NaN, and non-finite values rather than coercing them to 0. Status classification returns "Unknown" when provider status is missing (never fabricating "Inactive" from objectType).'
    },
    whyItMatters: 'Protects analysis accuracy by preventing invented defaults from distorting statistics.',
    source: 'Data Observatory validation rules and server/classify.js.',
    limitations: 'Some provider fields remain permanently absent from public feeds (e.g., covariance, live manoeuvres, exact mass).',
    related: ['catalogue-coverage', 'data-freshness-obs', 'observed-data']
  }),
  'observed-vs-estimated-vs-unknown': c('observed-vs-estimated-vs-unknown', {
    title: 'Known, Estimated & Unknown',
    category: 'observatory',
    evidenceTag: 'Established Science',
    what: 'ORBITAL’s three-pillar framework for keeping facts, calculations, and data gaps unmistakably separate.',
    levels: {
      simple: 'Every space dataset mixes three things: facts directly reported (Known), numbers computed from those facts (Estimated), and things nobody can see in the public file (Unknown).',
      understand: 'Keeping these three pillars side by side helps you judge how much trust to place in any chart, alert, or explanation across the whole platform.',
      technical: 'Maps directly onto ORBITAL’s provenance model: KNOWN = provider-reported records and counts; ESTIMATED = SGP4/SDP4 ephemerides, derived freshness, and histogram bins; UNKNOWN = untracked small debris, state covariance matrices, live operational manoeuvres, and certified decay forecasts.'
    },
    whyItMatters: 'Prevents over-interpreting public orbital tracking tools as omniscient operational radars.',
    source: 'Data Observatory three-pillar matrix.',
    limitations: 'Even KNOWN provider records contain measurement fitting noise upstream.',
    related: ['observed-data', 'derived-data', 'missing-value'],
    nextModule: { label: 'Open Data Observatory matrix', href: '/data-observatory' }
  }),

  // ======================== AI ANALYST (6) ========================
  'ai-capabilities': c('ai-capabilities', {
    title: 'What Can the AI Analyst Do?',
    category: 'ai',
    evidenceTag: 'System Limit',
    what: 'An optional question-and-answer assistant that helps summarise and interpret the currently loaded ORBITAL context.',
    levels: {
      simple: 'The AI Analyst is like a study partner that reads the numbers on your screen and explains them in readable English. Explore & Understand works completely without it—so you never have to wait for AI to learn the science.',
      understand: 'It can highlight patterns, summarise data quality warnings, compare a selected object’s elements with general orbital mechanics, and structure replies into Conclusion, Evidence, Data Source & Epoch, and Assumptions & Limitations.',
      technical: 'Uses server-side Gemini Interactions API proxy routes (/api/ai/stream and /api/ai/analyze) with strict system grounding instructions and no client-side API keys. Fundamental curated explanations inside Explore & Understand are entirely static/local and independent of AI availability.'
    },
    whyItMatters: 'Optional natural-language synthesis complements—never replaces—verified science and real data inspection.',
    source: 'Optional server-side AI Analyst panel.',
    limitations: 'Cannot run live radar tracking, compute covariance Pc, guarantee uptime, or replace authoritative references.',
    related: ['ai-inputs', 'ai-limitations', 'ai-verification']
  }),
  'ai-inputs': c('ai-inputs', {
    title: 'What Information Does the AI Analyst Receive?',
    category: 'ai',
    evidenceTag: 'System Limit',
    what: 'A sanitised snapshot of your current ORBITAL view, selected objects, and question—never your private files or full raw catalogue.',
    levels: {
      simple: 'When you ask a question, ORBITAL sends the AI a short summary of what you are looking at (like the selected satellite, chart totals, or your sandbox maneuver) plus your typed question.',
      understand: 'Unknown fields, oversized payloads, and control characters are stripped on the server before calling the AI model. Requests are bounded and logged without printing secrets or full user prompts.',
      technical: 'sanitizeContext() whitelists allowed keys, limits nesting depth (3), string lengths, and array sizes, and verifies requested NORAD IDs against the active server catalogue cache. Payload limit is 64 KB.'
    },
    whyItMatters: 'Grounding the model in a compact verified snapshot reduces hallucinations and keeps requests private and safe.',
    source: 'server/ai.js context sanitisation pipeline.',
    limitations: 'The AI cannot see anything outside the supplied snapshot (no hidden sensor feeds or live external web browsing).',
    related: ['ai-context', 'ai-limitations', 'ai-capabilities']
  }),
  'ai-context': c('ai-context', {
    title: 'How the AI Uses Catalogue Context',
    category: 'ai',
    evidenceTag: 'System Limit',
    what: 'The AI is instructed to trust server-verified catalogue records and freshness flags over unverified text.',
    levels: {
      simple: 'If a screen says a satellite’s data is old or missing, ORBITAL passes a warning flag so the AI reminds you instead of pretending the numbers are brand new.',
      understand: 'Server-side provenance flags check whether the active source is live, cached, stale, unverified, or fallback, and flag past TOCA timestamps, stale >14-day epochs, and missing NORAD IDs.',
      technical: 'buildProvenanceFlags() attaches resolveAiDataState(), verified server catalogue lookups (selectedObject, objectA/B, activePairScreening.objectA/B, reportedConjunction.sat1/2), stale epoch IDs, and missing-covariance notices into the model prompt.'
    },
    whyItMatters: 'Prevents confident AI summaries built on stale, missing, or fallback catalogue data.',
    source: 'buildProvenanceFlags() and buildScopedSummary() in server/ai.js.',
    limitations: 'Even with provenance flags, language models can occasionally misread or over-generalise a figure—always cross-check.',
    related: ['ai-inputs', 'ai-verification', 'data-freshness']
  }),
  'ai-limitations': c('ai-limitations', {
    title: 'AI Analyst Limitations',
    category: 'ai',
    evidenceTag: 'System Limit',
    what: 'Why AI-generated text is helpful for orientation but never an authoritative scientific or operational source.',
    levels: {
      simple: 'An AI language model writes plausible-sounding sentences by predicting words. It does not actually run orbital radar or guarantee every detail is right—so treat it as a helper, not a final referee.',
      understand: 'It can miss nuances, reflect stale catalogue inputs, miscalculate mental arithmetic, or fail during busy upstream periods. That is why ORBITAL’s core learning guide uses curated, human-verified explanations.',
      technical: 'Large language models lack deterministic numerical verification, real-time telemetry, and certified flight-dynamics qualification. Output is explicitly educational and non-operational.'
    },
    whyItMatters: 'Clear expectations keep learners from relying on probabilistic text when precision matters.',
    source: 'ORBITAL scientific responsibility policy.',
    limitations: 'Never rely on AI answers for engineering decisions, collision risk assessments, or legal compliance.',
    related: ['ai-verification', 'ai-failures', 'ai-capabilities']
  }),
  'ai-failures': c('ai-failures', {
    title: 'Why Might an AI Response Fail?',
    category: 'ai',
    evidenceTag: 'System Limit',
    what: 'Common reasons an optional AI request may time out, return busy, or stop early.',
    levels: {
      simple: 'Because the AI runs on remote cloud servers, it can occasionally take too long, hit traffic limits, or lose connection. Your Explore & Understand guide keeps working normally even when that happens.',
      understand: 'Explicit errors include timeouts (exceeding server time limits), temporary service unavailability (HTTP 503), rate limits (HTTP 429), empty/incomplete streams, or cancelled requests.',
      technical: 'ORBITAL bounds stream calls (48 s) and non-stream calls (28 s), disables automatic SDK retries to avoid silent latency/cost spikes, applies an app-level rate limit (20 req / 10 min / IP) with X-Request-Id tracking, and returns structured sanitised error codes (TIMEOUT, RATE_LIMIT, EMPTY_RESPONSE, SERVICE_UNAVAILABLE).'
    },
    whyItMatters: 'Knowing failures are expected remote-service conditions helps you keep learning smoothly using curated explanations.',
    source: 'server/ai.js and server.js observability/error handling.',
    limitations: 'Temporary cloud latency or quota limits cannot always be resolved from the browser.',
    related: ['ai-limitations', 'ai-capabilities', 'ai-verification']
  }),
  'ai-verification': c('ai-verification', {
    title: 'Why AI Answers Should Be Independently Checked',
    category: 'ai',
    evidenceTag: 'System Limit',
    what: 'Good scientific habit: compare any AI summary directly against the real numbers, timestamps, and charts on screen.',
    levels: {
      simple: 'Before trusting a number or claim from the AI, glance back at the panel on screen (like Altitude, Epoch Age, or Source) to double-check it matches.',
      understand: 'Independent verification is fundamental to science—checking primary data, provenance labels, and textbook definitions catches subtle rounding errors, stale inputs, or overly strong wording.',
      technical: 'Cross-check NORAD IDs, units (km vs m, rev/day vs min), coordinate frames (TEME/GMST/UTC vs two-body), epoch timestamps, and disclaimers against ORBITAL’s primary panels, Data Observatory, and primary documentation (Space-Track, CelesTrak, CCSDS).'
    },
    whyItMatters: 'Builds genuine scientific literacy instead of passive acceptance of generated text.',
    source: 'Core scientific method and ORBITAL provenance design.',
    limitations: 'Public datasets themselves have upstream measurement limits documented in Data Observatory.',
    related: ['observed-vs-estimated-vs-unknown', 'ai-limitations', 'data-freshness-obs']
  }),

  // ======================== BONUS HELPER CONCEPTS ========================
  'socrates-feed': c('socrates-feed', {
    title: 'SOCRATES Screening Feed',
    category: 'traffic',
    evidenceTag: 'Observed',
    what: 'A public provider-reported list of noteworthy close-approach screening alerts derived from tracked catalogues.',
    levels: {
      simple: 'SOCRATES is a public watchlist of pairs of tracked objects that appear to pass relatively close together. It is a starting point to look closer—not proof of a crash.',
      understand: 'ORBITAL compares each alert’s TCA against the current clock to distinguish Upcoming alerts from Historical passes, and lets you load any pair into the local SGP4 comparison panel.',
      technical: 'Mirrored from KeepTrack V4 (/v4/socrates/latest). Entries carry MIN_RNG, REL_SPEED, TOCA/TCA, and unitless screening MAX_PROB / DILUTION_THRESHOLD flags—distinct from operational covariance-backed CDMs.'
    },
    whyItMatters: 'Highlights real screening activity while letting learners see the gap between alerts and verified collision probability.',
    source: 'KeepTrack API V4 /v4/socrates/latest via /api/socrates.',
    limitations: 'Public catalogue screening without covariance; past/historical rows must not be read as active future warnings.',
    related: ['conjunction', 'tca', 'screening-vs-pc'],
    nextModule: { label: 'Inspect SOCRATES alerts in Traffic Analysis', href: '/traffic-analysis' }
  })
});

// ======================== GUIDED EXPLORATIONS (4 REAL MISSIONS) ========================
export const MISSIONS = Object.freeze([
  {
    id: 'mission-01',
    code: 'MISSION 01',
    title: "Meet Earth's Orbital Environment",
    objective: 'Understand what is orbiting Earth and how regions, satellites, debris, and orbital paths differ.',
    intro: 'Take a guided tour inside the real 3D Visualiser. You will turn reference regions on and off, compare satellites with space debris, and see the difference between an object and its orbital path.',
    module: 'visualiser',
    startHref: '/visualiser',
    techLink: { label: 'Explore full 3D Visualiser', href: '/visualiser' },
    estimatedMinutes: 3,
    steps: [
      {
        id: 'm1-earth',
        module: 'visualiser',
        title: 'Meet Earth & the orbital crowd',
        body: 'Drag the 3D view around Earth. Every dot represents a real tracked object—not just working satellites, but also spent rocket stages and debris. Notice how crowded the shell closest to Earth looks.',
        conceptId: 'orbit',
        targetSelector: '#canvasHost',
        actionEvent: 'canvas-interacted',
        actionHint: 'Drag or click inside the 3D view to look around Earth.'
      },
      {
        id: 'm1-shells',
        module: 'visualiser',
        title: 'Reveal the orbital regions (LEO / MEO / GEO)',
        body: 'Space isn’t all one lane. Toggle the “LEO / MEO / GEO” reference rings in the left panel to see the low busy shell (LEO), navigation zone (MEO), and high stationary ring (GEO).',
        conceptId: 'leo',
        targetSelector: '#toggleShells',
        actionEvent: 'shells-toggled',
        actionHint: 'Toggle “LEO / MEO / GEO” in Markers & Orbits.'
      },
      {
        id: 'm1-categories',
        module: 'visualiser',
        title: 'Separate working satellites from debris',
        body: 'Not everything in orbit is active! Use the category toggles (or click All / None) to compare active payloads with debris and rocket bodies.',
        conceptId: 'artificial-satellite',
        targetSelector: '#categoryToggles',
        actionEvent: 'category-toggled',
        actionHint: 'Click any category toggle in the Categories panel.'
      },
      {
        id: 'm1-debris',
        module: 'visualiser',
        title: 'Spot the difference: object vs orbit',
        body: 'A dot is where an object is right now; a line is the path it follows over a full lap. Switch Trajectory Mode to “Category” or “Overview” to reveal orbital paths around the planet.',
        conceptId: 'space-debris',
        targetSelector: '#orbitModeGroup',
        actionEvent: 'orbit-mode-changed',
        actionHint: 'Click “Category” or “Overview” under Trajectory Mode.'
      },
      {
        id: 'm1-wrap',
        module: 'visualiser',
        title: 'Check data honesty',
        body: 'Notice the status badge in the top bar. LIVE only appears when source and element freshness are verified—not when data is cached, stale, or on a limited backup subset.',
        conceptId: 'live-status',
        targetSelector: '#statusPill',
        actionEvent: 'explain-opened',
        actionHint: 'Click “Explain this” on the concept or status badge to finish.'
      }
    ]
  },
  {
    id: 'mission-02',
    code: 'MISSION 02',
    title: 'Discover an Orbit',
    objective: 'Select a real catalogued object and read its altitude, inclination, period, and orbital path.',
    intro: 'Pick any tracked object in the 3D Visualiser (try searching “ISS” or “STARLINK”) and learn how just a few numbers describe its entire journey around Earth.',
    module: 'visualiser',
    startHref: '/visualiser',
    techLink: { label: 'Inspect catalogue in 3D Visualiser', href: '/visualiser' },
    estimatedMinutes: 4,
    steps: [
      {
        id: 'm2-select',
        module: 'visualiser',
        title: 'Select a tracked object',
        body: 'Search for an object (like “ISS” or “HST”) in Search Catalogue—or click any dot in the 3D scene—to load its real orbital parameters on the right panel.',
        conceptId: 'catalogue-object',
        targetSelector: '#searchInput',
        actionEvent: 'object-selected',
        actionHint: 'Search and pick any object, or click a dot in 3D.'
      },
      {
        id: 'm2-alt',
        module: 'visualiser',
        title: 'Read its altitude',
        body: 'Look at “Current Alt.” and “Perigee / Apogee” in Object Info. Remember: altitude is height above Earth’s surface, and oval orbits swing between a lowest and highest point.',
        conceptId: 'altitude',
        targetSelector: '#objAlt',
        actionEvent: 'explain-opened',
        actionHint: 'Open “Explain” on Altitude or continue once you inspect it.'
      },
      {
        id: 'm2-inc',
        module: 'visualiser',
        title: 'Understand its tilt (Inclination)',
        body: 'Check “Inclination”. At 0° it loops over the equator; at ~51.6° (like the ISS) it sweeps over populated continents; near 90° it passes over both poles.',
        conceptId: 'inclination',
        targetSelector: '#objInc',
        actionEvent: 'explain-opened',
        actionHint: 'Inspect Inclination in Object Info or open its explanation.'
      },
      {
        id: 'm2-period',
        module: 'visualiser',
        title: 'See how long one lap takes',
        body: 'Find “Period”. Low-Earth satellites finish a lap in about 90–100 minutes; GPS satellites take ~12 hours; geostationary satellites take almost 24 hours.',
        conceptId: 'orbital-period',
        targetSelector: '#objPeriod',
        actionEvent: 'explain-opened',
        actionHint: 'Inspect Period in Object Info or open its explanation.'
      },
      {
        id: 'm2-focus',
        module: 'visualiser',
        title: 'Inspect its path in close-up 3D',
        body: 'Click “Inspect 3D” in Object Info (or press F) to ride alongside the spacecraft and see its representative silhouette and orbital plane. Press R anytime to return to Earth view.',
        conceptId: 'sgp4',
        targetSelector: '#focusObjBtn',
        actionEvent: 'inspect-3d',
        actionHint: 'Click “Inspect 3D” on your selected object.'
      }
    ]
  },
  {
    id: 'mission-03',
    code: 'MISSION 03',
    title: 'Why Space Debris Matters',
    objective: 'Connect orbital population crowding, close-approach alerts, and long-term sustainability levers.',
    intro: 'Start in Traffic Analysis to examine real crowding and close approaches, then jump to Sustainability Observatory to explore how policy choices affect orbital pressure.',
    module: 'traffic',
    startHref: '/traffic-analysis',
    techLink: { label: 'Open Sustainability Observatory', href: '/sustainability-observatory' },
    estimatedMinutes: 4,
    steps: [
      {
        id: 'm3-pop',
        module: 'traffic',
        title: 'Read the population snapshot',
        body: 'Check Key Metrics on Traffic Analysis: total tracked objects, confirmed operational payloads, and the combined share of debris and spent rocket bodies.',
        conceptId: 'orbital-congestion',
        targetSelector: '.ta-metrics-card',
        actionEvent: 'explain-opened',
        actionHint: 'Inspect Key Metrics or tap Explain on any metric.'
      },
      {
        id: 'm3-charts',
        module: 'traffic',
        title: 'Spot the crowded altitude shells',
        body: 'Toggle between “LEO” and “All Orbits” on the Altitude Distribution chart to see where tracked hardware piles up most densely.',
        conceptId: 'leo',
        targetSelector: '.ta-hist-card',
        actionEvent: 'alt-mode-toggled',
        actionHint: 'Switch between “LEO” and “All Orbits” on Altitude Distribution.'
      },
      {
        id: 'm3-socrates',
        module: 'traffic',
        title: 'Inspect a reported close approach',
        body: 'Open “View All →” (or “Compare”) in SOCRATES Proximity Alerts. Notice Upcoming vs Historical tags—and remember a proximity alert is NOT a confirmed collision or covariance Pc.',
        conceptId: 'screening-vs-pc',
        targetSelector: '#socViewAllBtn',
        actionEvent: 'socrates-opened',
        actionHint: 'Click “View All →” or “Compare” on a SOCRATES event.'
      },
      {
        id: 'm3-screen',
        module: 'traffic',
        title: 'Run a local geometric screening',
        body: 'Click “Compute” in Closest Approach Analysis to measure minimum separation and relative velocity between two orbits using local SGP4 propagation.',
        conceptId: 'geometric-screening',
        targetSelector: '#computeCaBtn',
        actionEvent: 'ca-computed',
        actionHint: 'Click “Compute” to screen the selected pair.'
      },
      {
        id: 'm3-sustain',
        module: 'sustainability',
        title: 'Explore mitigation levers',
        body: 'In Sustainability Observatory, adjust the Post-Mission Disposal rule or Active Debris Removal slider. These bars are illustrative qualitative pressure indices—never forecasts of future debris counts.',
        conceptId: 'debris-mitigation',
        targetSelector: '#susPmdRule',
        actionEvent: 'scenario-adjusted',
        actionHint: 'Go to Sustainability Observatory and adjust a policy control.',
        optionalNavHref: '/sustainability-observatory'
      }
    ]
  },
  {
    id: 'mission-04',
    code: 'MISSION 04',
    title: 'Change an Orbit',
    objective: 'Apply an idealised velocity change (Δv) and observe how speed reshapes an orbital path—plus what the sandbox leaves out.',
    intro: 'Head into Trajectory Lab to run a safe, hypothetical two-body experiment. You will see the original orbit (dashed) beside the modified orbit (solid cyan) and inspect exact deltas.',
    module: 'trajectory',
    startHref: '/trajectory-lab',
    techLink: { label: 'Open Trajectory Lab', href: '/trajectory-lab' },
    estimatedMinutes: 3,
    steps: [
      {
        id: 'm4-baseline',
        module: 'trajectory',
        title: 'Understand the starting orbit',
        body: 'Trajectory Lab starts with a hypothetical 550 km circular orbit. This is a synthetic two-body sandbox—not a live tracked spacecraft.',
        conceptId: 'synthetic-scenario',
        targetSelector: '.lab-heading-block',
        actionEvent: 'explain-opened',
        actionHint: 'Inspect the Trajectory Lab header badge or open Explain.'
      },
      {
        id: 'm4-dv',
        module: 'trajectory',
        title: 'Choose a velocity change (Δv)',
        body: 'Move the “Δv Magnitude” slider to pick how strong a push you want to apply (in metres per second). In space, Δv is the currency of steering.',
        conceptId: 'delta-v',
        targetSelector: '#dvRange',
        actionEvent: 'dv-changed',
        actionHint: 'Drag the Δv Magnitude slider.'
      },
      {
        id: 'm4-dir',
        module: 'trajectory',
        title: 'Pick a burn direction',
        body: 'Change the “Direction” menu—try Prograde (speed up), Retrograde (slow down), or Normal (tilt the plane)—and notice how each pushes the orbit differently.',
        conceptId: 'prograde-burn',
        targetSelector: '#dvDir',
        actionEvent: 'dir-changed',
        actionHint: 'Select a direction in the Direction menu.'
      },
      {
        id: 'm4-run',
        module: 'trajectory',
        title: 'Run the simulation & watch the result',
        body: 'Click “Run Simulation” to compare the dashed baseline orbit with the solid cyan modified orbit in 3D.',
        conceptId: 'velocity-changes-orbit',
        targetSelector: '#runManeuverBtn',
        actionEvent: 'maneuver-run',
        actionHint: 'Click “Run Simulation”.'
      },
      {
        id: 'm4-limits',
        module: 'trajectory',
        title: 'Read the deltas & simulation limits',
        body: 'Scroll to “Baseline vs Modified Comparison” to see exact element deltas. Remember: this idealised model omits air drag, Earth oblateness (J2), solar pressure, and real burn duration—never treat it as an operational flight plan.',
        conceptId: 'orbital-maneuver',
        targetSelector: '#labDeltaTableBody',
        actionEvent: 'explain-opened',
        actionHint: 'Inspect the delta table or open Explain to complete.'
      }
    ]
  }
]);

export function getConcept(id) {
  if (!id || typeof id !== 'string') return null;
  return Object.prototype.hasOwnProperty.call(CONCEPTS, id) ? CONCEPTS[id] : null;
}

export function getAllConcepts() {
  return Object.values(CONCEPTS);
}

export function getConceptsByCategory(categoryId) {
  return Object.values(CONCEPTS).filter((item) => item.category === categoryId);
}

export function searchConcepts(query) {
  const q = String(query || '').trim().toLowerCase();
  const all = Object.values(CONCEPTS);
  if (!q) return all;
  return all.filter((item) => {
    const haystack = [
      item.id,
      item.title,
      item.category,
      item.what,
      item.levels.simple,
      item.levels.understand,
      item.whyItMatters
    ].join(' ').toLowerCase();
    return haystack.includes(q);
  });
}

export function getMission(id) {
  return MISSIONS.find((m) => m.id === id) || null;
}

export function getAllMissions() {
  return MISSIONS;
}

export function evaluateMissionProgress(missionId, completedStepIds = []) {
  const mission = getMission(missionId);
  if (!mission) return { done: 0, total: 0, pct: 0, isComplete: false };
  const doneSet = new Set(Array.isArray(completedStepIds) ? completedStepIds : []);
  const validDone = mission.steps.filter((s) => doneSet.has(s.id)).length;
  const total = mission.steps.length;
  return {
    done: validDone,
    total,
    pct: total > 0 ? Math.round((validDone / total) * 100) : 0,
    isComplete: total > 0 && validDone >= total
  };
}

function fmtLive(val, suffix = '') {
  if (val === null || val === undefined || val === '') return null;
  if (typeof val === 'number') return Number.isFinite(val) ? `${val.toLocaleString()}${suffix}` : null;
  const s = String(val).trim();
  return s && s !== '—' ? `${s}${suffix}` : null;
}

/**
 * Generates an honest, concise contextual guidance summary from real page data.
 * Never fabricates missing numbers; explicitly discloses unavailable values.
 */
export function buildContextualInsight({ module = 'visualiser', data = {} } = {}) {
  const safe = data && typeof data === 'object' ? data : {};
  if (module === 'visualiser') {
    const sel = safe.selectedObject;
    if (sel && sel.name) {
      const alt = fmtLive(sel.altKm, ' km');
      const inc = fmtLive(sel.incDeg, '°');
      const period = fmtLive(sel.periodMin, ' min');
      const parts = [
        alt ? `around ${alt} above Earth` : 'altitude unavailable',
        inc ? `tilted at ${inc}` : 'inclination unavailable',
        period ? `one lap every ~${period}` : 'period unavailable'
      ];
      return {
        heading: `Selected: ${sel.name}${sel.id ? ` (${sel.id})` : ''}`,
        summary: `${sel.objectType || 'Tracked object'}${sel.regime ? ` in ${sel.regime}` : ''} — ${parts.join(', ')}. Status: ${sel.status || 'Unknown'}. Positions are SGP4/SDP4 estimates, not live telemetry.`,
        suggestedConcepts: ['artificial-satellite', 'altitude', 'inclination', 'orbital-period', 'sgp4']
      };
    }
    const loaded = fmtLive(safe.totalLoaded);
    const status = fmtLive(safe.statusLabel) || 'Checking';
    return {
      heading: loaded ? `Viewing ${loaded} tracked objects (${status})` : 'Explore Earth’s Orbital Environment',
      summary: loaded
        ? 'Select any dot or search a satellite (like “ISS”) to read its altitude, tilt, and lap time in plain English.'
        : 'Catalogue data is still loading or unavailable. You can still browse concepts and missions offline anytime.',
      suggestedConcepts: ['orbit', 'leo', 'space-debris', 'live-status']
    };
  }

  if (module === 'traffic') {
    if (safe.activePair && (safe.activePair.nameA || safe.activePair.nameB)) {
      const dist = fmtLive(safe.activePair.minDistKm, ' km');
      const rel = fmtLive(safe.activePair.relSpeedKmS, ' km/s');
      return {
        heading: `Screening: ${safe.activePair.nameA || 'Object A'} ↔ ${safe.activePair.nameB || 'Object B'}`,
        summary: dist
          ? `Geometric closest approach is ${dist}${rel ? ` at ${rel} relative speed` : ''}. This is SGP4 screening geometry—not operational covariance collision probability (Pc).`
          : 'Press Compute to measure the closest geometric pass between these two objects over the chosen time window.',
        suggestedConcepts: ['close-approach', 'miss-distance', 'relative-velocity', 'screening-vs-pc']
      };
    }
    const total = fmtLive(safe.totalObjects);
    return {
      heading: total ? `Traffic Overview (${total} objects)` : 'Traffic Analysis Guide',
      summary: 'Charts show where tracked satellites and debris crowd together. Remember: public proximity alerts are screening notices, not confirmed collisions.',
      suggestedConcepts: ['orbital-congestion', 'socrates-feed', 'screening-vs-pc', 'geometric-screening']
    };
  }

  if (module === 'trajectory') {
    const dv = fmtLive(safe.dvMs, ' m/s');
    const dir = fmtLive(safe.directionLabel || safe.direction);
    return {
      heading: dv ? `Sandbox Burn: ${dv}${dir ? ` (${dir})` : ''}` : 'Trajectory Lab (Synthetic Sandbox)',
      summary: 'Adjust Δv and direction, then run the simulation to compare the dashed baseline orbit against the solid cyan result. Idealised two-body model only—omits drag, J2, and burn duration.',
      suggestedConcepts: ['delta-v', 'prograde-burn', 'retrograde-burn', 'normal-antinormal', 'velocity-changes-orbit']
    };
  }

  if (module === 'observatory') {
    const fresh = fmtLive(safe.freshnessState) || 'UNKNOWN';
    const src = fmtLive(safe.source) || 'Unavailable';
    return {
      heading: `Catalogue Freshness: ${fresh} (${src})`,
      summary: 'Data Observatory separates Known (provider-reported), Estimated (locally derived), and Unknown (missing covariance, small debris, live manoeuvres). Unavailable never means zero.',
      suggestedConcepts: ['observed-vs-estimated-vs-unknown', 'live-status', 'data-freshness-obs', 'catalogue-coverage', 'missing-value']
    };
  }

  if (module === 'sustainability') {
    const pmd = fmtLive(safe.pmdLabel) || 'Selected policy';
    return {
      heading: `Scenario Policy: ${pmd}`,
      summary: 'Observed counts reflect the current tracked snapshot only. Policy sliders compute illustrative qualitative pressure indices (8–98)—not forecasts of future debris counts.',
      suggestedConcepts: ['debris-mitigation', 'post-mission-disposal', 'active-debris-removal', 'kessler-syndrome', 'sustainability-limitations']
    };
  }

  return {
    heading: 'Explore & Understand',
    summary: 'Click any “Explain” button to read plain-language, intermediate, or technical explanations backed by verified orbital science.',
    suggestedConcepts: ['orbit', 'tle', 'data-freshness']
  };
}
