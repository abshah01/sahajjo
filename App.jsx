import React, { useMemo, useState } from 'react';
import { MapContainer, TileLayer, Marker, Polyline, Popup, useMap } from 'react-leaflet';
import L from 'leaflet';
import { ArrowDownUp, Bus, TrainFront, MapPin, Search, SlidersHorizontal, Navigation, GraduationCap, Languages, Route as RouteIcon, Clock3, Wallet, AlertTriangle, ExternalLink, ChevronDown, Footprints, Ship, RefreshCw, Info, ArrowRight, Menu, X } from 'lucide-react';
import data from './data/dhaka.json';
import { calculateCngFare, getStopById, planJourneys } from './lib/router.js';

const stopById = Object.fromEntries(data.stops.map((s) => [s.id, s]));
const fmt = (n) => `৳${Math.round(n).toLocaleString('en-BD')}`;
const bilingual = (s, lang) => s ? (lang === 'bn' ? `${s.bn} · ${s.en}` : s.en) : '';
const pin = (color) => L.divIcon({ className: 'custom-pin', html: `<span style="background:${color}"></span>`, iconSize: [18, 18], iconAnchor: [9, 9] });

function FitBounds({ points }) {
  const map = useMap();
  React.useEffect(() => {
    if (points.length) map.fitBounds(points.map((p) => [p.lat, p.lng]), { padding: [36, 36], maxZoom: 13 });
  }, [points, map]);
  return null;
}

function StopPicker({ value, onChange, placeholder, lang }) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const chosen = stopById[value];
  const options = data.stops.filter((s) => `${s.en} ${s.bn}`.toLowerCase().includes(query.toLowerCase())).slice(0, 10);
  return <div className="select-wrap">
    <button className="select-button" onClick={() => setOpen((v) => !v)}><span className="select-icon"><MapPin size={17}/></span><span className={chosen ? '' : 'muted'}>{chosen ? bilingual(chosen, lang) : placeholder}</span><ChevronDown className="select-chevron" size={17}/></button>
    {open && <div className="select-pop"><div className="searchline"><Search size={16}/><input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search English or বাংলা"/></div>{options.map((s) => <button key={s.id} className="option" onClick={() => { onChange(s.id); setOpen(false); setQuery(''); }}><span>{bilingual(s, lang)}</span><small>{s.officialEvidence?.length ? 'BRTA fare-chart stoppage · map location pending' : s.type.includes('metro') ? 'Metro + bus access' : 'Prototype bus stop'}</small></button>)}{!options.length && <p className="no-options">No matching stop in this dataset.</p>}</div>}
  </div>;
}

function MapPanel({ points, origin, destination, lang }) {
  return <div className="map-shell"><MapContainer center={[23.7806, 90.4070]} zoom={11} scrollWheelZoom className="map"><TileLayer attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"/><FitBounds points={points}/>{points.length > 1 && <Polyline positions={points.map((p) => [p.lat, p.lng])} pathOptions={{ color: '#0f766e', weight: 5, opacity: .85, dashArray: '9 7' }} />}{points.map((p) => <Marker key={p.id} position={[p.lat, p.lng]} icon={pin(p.id === origin ? '#16a34a' : p.id === destination ? '#dc2626' : '#0f766e')}><Popup>{bilingual(p, lang)}</Popup></Marker>)}</MapContainer><div className="map-legend"><span><i className="dot green"/> Origin</span><span><i className="dot red"/> Destination</span><span><i className="dot teal"/> Journey stops</span></div></div>;
}

function ModeIcon({ mode }) {
  if (mode === 'metro') return <TrainFront size={17}/>;
  if (mode === 'walk') return <Footprints size={17}/>;
  return <Bus size={17}/>;
}

function JourneyCard({ journey, index, selected, onSelect, student }) {
  const modes = journey.modes.map((m) => m === 'bus' ? 'Bus' : m === 'metro' ? 'Metro' : 'Walk');
  return <article className={`journey-card ${selected ? 'journey-selected' : ''}`}>
    <div className="journey-top"><div><span className={`journey-label ${journey.id}`}>{journey.label}</span><h3>{journey.legs.map((l) => l.mode === 'bus' ? 'Bus' : 'Metro').join(' + ') || 'Walking'}</h3><p>{journey.description}</p></div><div className="journey-price"><strong>{fmt(journey.totalFare)}</strong><small>{student ? 'Student estimate' : 'Estimated fare'}</small><div className="fare-mini"><span>Regular {fmt(journey.regularFare)}</span><span>Student {fmt(journey.legs.reduce((sum, leg) => sum + (leg.mode === 'bus' ? Math.ceil(leg.regularFare * 0.5) : leg.fare), 0))}</span></div>{journey.legs.some((leg) => leg.mode === 'metro') && <span className="pass-mini">With MRT Pass {fmt(journey.passFare)}</span>}</div></div>
    <div className="journey-stats"><span><Clock3 size={14}/>{Math.round(journey.minutes)} min modelled</span><span><Navigation size={14}/>{journey.totalKm.toFixed(1)} km</span><span><RefreshCw size={14}/>{journey.transfers} transfer{journey.transfers === 1 ? '' : 's'}</span></div>
    <div className="journey-legs">{journey.edges.map((leg, i) => <React.Fragment key={`${journey.id}-${i}`}><div className={`journey-leg ${leg.mode}`}><span className="leg-icon"><ModeIcon mode={leg.mode}/></span><div className="leg-copy"><b>{leg.mode === 'bus' ? leg.routeName : leg.mode === 'metro' ? 'MRT Line-6' : 'Walk / transfer'}</b><small>{leg.mode === 'bus' ? (leg.operators || []).join(', ') : leg.mode === 'metro' ? 'Station-to-station fare' : 'Nearby stop connection'}</small></div><strong>{leg.mode === 'walk' ? 'Free' : fmt(leg.fare)}</strong></div>{i < journey.edges.length - 1 && <div className="leg-connector"/>}</React.Fragment>)}</div>
    <div className="journey-bottom"><span>{modes.join(' → ')} · {journey.legs.length} transit leg{journey.legs.length === 1 ? '' : 's'}</span><button onClick={onSelect}>{selected ? 'Showing on map' : 'Show on map'} <ArrowRight size={14}/></button></div>
    {journey.legs.some((l) => l.mode === 'metro') && <div className="pass-breakdown"><TrainFront size={14}/> Estimated combined fare with MRT/Rapid Pass: {fmt(journey.passFare)}. The 10% discount applies only to the metro segment; bus fares are unchanged.</div>}
    {journey.confidence === 'mixed_seed_data' && <div className="route-warning"><AlertTriangle size={14}/> Uses prototype bus-route records. Verify service and stoppages before travelling.</div>}{journey.confidence === 'official_chart_sequence' && <div className="route-warning"><Info size={14}/> Stop sequence appears in an official BRTA route-wise fare chart. Current permit, operator and live operation are not confirmed.</div>}
  </article>;
}

export default function App() {
  const [origin, setOrigin] = useState('mirpur-10');
  const [destination, setDestination] = useState('motijheel');
  const [student, setStudent] = useState(false);
  const [lang, setLang] = useState('en');
  const [tab, setTab] = useState('planner');
  const [filter, setFilter] = useState('');
  const [operatorFilter, setOperatorFilter] = useState('');
  const [selectedJourney, setSelectedJourney] = useState('cheapest');
  const [menu, setMenu] = useState(false);
  const originStop = stopById[origin], destinationStop = stopById[destination];
  const journeys = useMemo(() => planJourneys(origin, destination, { student }), [origin, destination, student]);
  const activeJourney = journeys.find((j) => j.id === selectedJourney) || journeys[0];
  const mapPoints = (activeJourney?.stopIds || [origin, destination]).map(getStopById).filter((p) => p && Number.isFinite(p.lat) && Number.isFinite(p.lng)).filter((p, i, arr) => arr.findIndex((x) => x.id === p.id) === i);
  const cngKm = activeJourney?.totalKm || 0;
  const cngFare = calculateCngFare(cngKm);
  const filteredRoutes = data.busRoutes.filter((r) => `${r.name} ${r.nameBn} ${r.corridor} ${r.operators.join(' ')} ${r.stopIds.map((id) => stopById[id]?.en || '').join(' ')}`.toLowerCase().includes(filter.toLowerCase()) && (!operatorFilter || r.operators.some((o) => o.toLowerCase().includes(operatorFilter.toLowerCase()))));
  const filteredFranchise = data.networkUpdates.franchisePilot.filter((r) => `${r.name} ${r.nameBn} ${r.origin} ${r.destination}`.toLowerCase().includes(filter.toLowerCase()));
  const swap = () => { setOrigin(destination); setDestination(origin); setSelectedJourney('cheapest'); };
  const chooseExample = (a, b) => { setOrigin(a); setDestination(b); setSelectedJourney('cheapest'); setTab('planner'); };

  return <div className="app">
    <header className="topbar"><a className="brand" href="#top"><span className="brand-mark"><RouteIcon size={22}/></span><span><b>Dhaka Transit</b><small>Navigator · v0.3</small></span></a><nav className="desktop-nav"><button className={tab === 'planner' ? 'active' : ''} onClick={() => setTab('planner')}>Journey planner</button><button className={tab === 'directory' ? 'active' : ''} onClick={() => setTab('directory')}>Route directory</button><button className={tab === 'about' ? 'active' : ''} onClick={() => setTab('about')}>Data & fares</button></nav><div className="header-actions"><button className="lang-btn" onClick={() => setLang(lang === 'en' ? 'bn' : 'en')}><Languages size={16}/>{lang === 'en' ? 'বাংলা' : 'English'}</button><button className="menu-btn" onClick={() => setMenu(!menu)}>{menu ? <X/> : <Menu/>}</button></div></header>
    {menu && <div className="mobile-menu"><button onClick={() => { setTab('planner'); setMenu(false); }}>Journey planner</button><button onClick={() => { setTab('directory'); setMenu(false); }}>Route directory</button><button onClick={() => { setTab('about'); setMenu(false); }}>Data & fares</button></div>}
    <main id="top">
      <section className="hero"><div className="hero-copy"><div className="eyebrow"><span className="pulse"/> DHAKA, BANGLADESH <span className="eyebrow-line"/> PUBLIC TRANSPORT</div><h1>One city.<br/><em>More ways to move.</em></h1><p>Compare buses, MRT Line-6 and walk transfers. Find a journey that balances fare, time and simplicity.</p><div className="hero-points"><span><Bus size={15}/> City buses</span><span><TrainFront size={15}/> MRT Line-6</span><span><Wallet size={15}/> Fare comparison</span></div></div><div className="hero-art"><div className="art-circle c1"/><div className="art-circle c2"/><div className="mini-route"><span className="mini-stop s1"/><span className="mini-stop s2"/><span className="mini-stop s3"/><span className="mini-stop s4"/><div className="mini-line"/><div className="mini-bus"><Bus size={34}/></div></div><div className="art-label">DHAKA · 2026</div></div></section>

      {tab === 'planner' && <>
        <section className="planner-card"><div className="section-heading"><div><div className="eyebrow dark">PLAN YOUR JOURNEY</div><h2>Where are you going?</h2><p>Search a stop or metro station. The planner considers direct and transfer journeys.</p></div><label className={`student-switch ${student ? 'on' : ''}`}><input type="checkbox" checked={student} onChange={(e) => { setStudent(e.target.checked); setSelectedJourney('cheapest'); }}/><span className="switch-track"/><span className="switch-copy"><GraduationCap size={18}/><b>I'm a student</b><small>Show eligible bus half-fare estimate</small></span></label></div>
          <div className="route-form"><div className="field"><label>FROM / ORIGIN</label><StopPicker value={origin} onChange={(v) => { setOrigin(v); setSelectedJourney('cheapest'); }} placeholder="Choose starting point" lang={lang}/></div><button className="swap-btn" onClick={swap} aria-label="Swap origin and destination"><ArrowDownUp size={18}/></button><div className="field"><label>TO / DESTINATION</label><StopPicker value={destination} onChange={(v) => { setDestination(v); setSelectedJourney('cheapest'); }} placeholder="Choose destination" lang={lang}/></div><button className="find-btn" onClick={() => setSelectedJourney('cheapest')}><Search size={17}/> Find journeys</button></div>
          <div className="quick-picks"><span>Try:</span><button onClick={() => chooseExample('mirpur-10', 'motijheel')}>Mirpur 10 → Motijheel</button><button onClick={() => chooseExample('uttara-north', 'farmgate')}>Uttara → Farmgate</button><button onClick={() => chooseExample('mohammadpur', 'shahbagh')}>Mohammadpur → Shahbagh</button><button onClick={() => chooseExample('badda', 'karwan-bazar')}>Badda → Karwan Bazar</button></div>
        </section>
        <section className="results-section"><div className="results-head"><div><div className="eyebrow dark">JOURNEY COMPARISON</div><h2>{originStop?.en} <span className="arrow-text">→</span> {destinationStop?.en}</h2><p>{journeys.length} suggested option{journeys.length === 1 ? '' : 's'} · fare and travel time are estimates, not live service data.</p></div><div className="sort-pill"><SlidersHorizontal size={15}/> Optimised by different priorities</div></div>
          <div className="comparison-grid journey-grid">{journeys.map((journey, i) => <JourneyCard key={journey.id} journey={journey} index={i} selected={activeJourney?.id === journey.id} student={student} onSelect={() => setSelectedJourney(journey.id)}/>)}</div>
          {!journeys.length && origin !== destination && <div className="empty"><Bus size={30}/><h3>No connected journey found in this dataset</h3><p>Try another nearby stop. The route graph only knows the current prototype's bus routes and MRT stations.</p></div>}
          {origin === destination && <div className="empty"><MapPin size={28}/><h3>Choose two different stops</h3><p>Your origin and destination are currently the same.</p></div>}
          <div className="cng-compare"><div className="cng-left"><span className="cng-icon"><Navigation size={18}/></span><div><b>CNG auto-rickshaw · meter reference</b><small>{cngKm.toFixed(1)} km modelled route distance · excludes traffic uncertainty</small></div></div><div className="cng-right"><small>REFERENCE METER FARE</small><strong>{fmt(cngFare)}</strong><small>+ ৳2/min waiting</small></div></div>
          <div className="notice"><AlertTriangle size={17}/><span>Bus results depend on unverified prototype route records. Estimated journey times do not use live traffic, bus schedules or real-time vehicle positions.</span></div>
        </section>
        <section className="map-section"><div className="map-heading"><div><div className="eyebrow dark">GEOGRAPHIC VIEW</div><h2>{activeJourney ? `${activeJourney.label} journey map` : 'Journey map'}</h2><p>Approximate stop coordinates · dashed line is a schematic connection, not a road-snapped bus trajectory.</p></div><span className="osm-pill">© OpenStreetMap</span></div><MapPanel points={mapPoints} origin={origin} destination={destination} lang={lang}/><p className="map-disclaimer">Only stops with coordinates are plotted. Some official fare-chart stoppages are searchable but still await coordinate verification. Actual bus paths require route GPS traces or validated GTFS/road geometry. The dashed connection must not be treated as turn-by-turn directions.</p></section>
      </>}

      {tab === 'directory' && <section className="directory-section"><div className="section-heading"><div><div className="eyebrow dark">EXPLORE DHAKA</div><h2>Transport route directory</h2><p>33 route records, including three complete sequences transcribed from official BRTA route-wise fare charts; remaining legacy records are unverified.</p></div><div className="directory-count"><b>{data.busRoutes.length + data.networkUpdates.franchisePilot.length}</b><small>records / leads</small></div></div>
        <div className="directory-filters"><div className="directory-search"><Search size={18}/><input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Search route, corridor or stoppage…"/></div><div className="directory-search operator-search"><Bus size={17}/><input value={operatorFilter} onChange={(e) => setOperatorFilter(e.target.value)} placeholder="Filter by operator…"/></div></div>
        <h3 className="subsection-title">Bus route records ({filteredRoutes.length})</h3><div className="directory-table-wrap"><table className="directory-table"><thead><tr><th>ROUTE / CORRIDOR</th><th>OPERATORS</th><th>STOPS</th><th>DISTANCE</th><th>DATA STATUS</th></tr></thead><tbody>{filteredRoutes.map((r) => <tr key={r.id}><td><b>{r.name}</b><small>{r.nameBn}</small></td><td>{r.operators.length ? r.operators.join(', ') : 'Not listed in fare chart'}</td><td>{r.stopIds.map((id) => stopById[id]?.en).filter(Boolean).join(' → ')}</td><td>{r.distanceKm.toFixed(1)} km</td><td>{r.confidence === 'official_fare_chart_stop_sequence' ? <span className="source-badge verified">Official fare-chart sequence · operation unverified</span> : <span className="status-seed">Seed · unverified</span>}</td></tr>)}</tbody></table>{!filteredRoutes.length && <div className="empty small-empty">No route matched your search.</div>}</div>
        <h3 className="subsection-title announced-title">Reported franchise / circular corridors ({filteredFranchise.length})</h3><div className="franchise-grid">{filteredFranchise.map((r) => <article key={r.id} className="franchise-card"><div className="franchise-icon"><Bus size={17}/></div><div><b>{r.name}</b><small>{r.nameBn}</small><p>{r.origin} → {r.destination}{r.via?.length ? ` · via ${r.via.join(', ')}` : ''}</p><span className="status-reported">Reported pilot · stops not verified</span></div></article>)}</div>
        <div className="directory-note"><AlertTriangle size={16}/><span>These are not 37 independently verified routes. The 30 bus routes are legacy prototype seeds; the 7 additional records are corridor announcements with incomplete stop-level data. No route has been promoted to verified status without source documents or field checks.</span></div>
      </section>}

      {tab === 'about' && <section className="about-section"><div className="eyebrow dark">TRANSPARENT BY DESIGN</div><h2>Fare rules, routing assumptions & data confidence</h2><p className="about-intro">The route engine compares three objectives using a graph of bus, metro and short walking-transfer edges. Three complete bus stop sequences are transcribed from official BRTA route-wise fare charts; A-40 chart stop names are retained separately because the printed table does not reach the stated route terminal. This is not a complete official physical-stop register or a live permit list.</p><div className="rule-grid"><article><div className="rule-icon"><Bus/></div><h3>Diesel bus</h3><strong>৳2.70 / km</strong><p>Large bus, Dhaka metropolitan diesel services. Minimum ৳10.</p><span className="source-badge verified">Gazette · 22 Sep 2026</span></article><article><div className="rule-icon"><Bus/></div><h3>Diesel minibus</h3><strong>৳2.60 / km</strong><p>Dhaka metropolitan diesel minibus. Minimum ৳8. Gas-powered rate is not inferred.</p><span className="source-badge verified">Gazette · 22 Sep 2026</span></article><article><div className="rule-icon"><GraduationCap/></div><h3>Student half fare</h3><strong>50% estimate</strong><p>Uses reported 6 AM–midnight, seven-day policy with valid ID/uniform. Verify latest enforceable rule.</p><span className="source-badge caution">Policy confirmation required</span></article><article><div className="rule-icon"><TrainFront/></div><h3>MRT Pass / Rapid Pass</h3><strong>10% discount</strong><p>Pass discount is shown separately for metro segments. No student half-fare is assumed for MRT.</p><span className="source-badge verified">DMTCL reference</span></article><article><div className="rule-icon"><Navigation/></div><h3>CNG meter</h3><strong>৳40 + ৳12/km</strong><p>Initial 2 km ৳40, then ৳12/km, waiting ৳2/min. Current tariff needs official recheck.</p><span className="source-badge caution">Reference assumption</span></article><article><div className="rule-icon"><RouteIcon/></div><h3>Transfer graph</h3><strong>3 objectives</strong><p>Cheapest, fastest estimate and fewest transfers. Bus speed, metro wait and walk speed are modelling assumptions.</p><span className="source-badge caution">Not live routing</span></article></div>
        <div className="assumption-panel"><h3><Info size={17}/> How the journey engine works</h3><ul><li>Bus links connect any two listed stops on the same route; segment distance is allocated from route distance using stop-coordinate spacing.</li><li>Metro links use the 16-station fare matrix; journey time is modelled from station count plus an assumed wait.</li><li>Walking links connect stops within 650 metres using approximate coordinates.</li><li>Cheapest, fastest and fewest-transfer results use different graph weights. Travel time does not include current traffic or a published timetable.</li><li>Student half-fare is applied to calculated bus fares only. It is an estimate pending confirmation of current minimum-fare interpretation and eligibility rules.</li></ul></div>
        <div className="source-list"><h3>Research references</h3>{data.meta.sources.map((s) => <a key={s.id} href={s.url} target="_blank" rel="noreferrer"><span>{s.title}</span><ExternalLink size={15}/></a>)}</div>
      </section>}
    </main>
    <footer><div className="footer-brand"><span className="brand-mark"><RouteIcon size={20}/></span><b>Dhaka Transit Navigator</b></div><p>Prototype · Not an official BRTA, DTCA or DMTCL service.</p><span>© 2026 · Version 0.3</span></footer>
  </div>;
}
