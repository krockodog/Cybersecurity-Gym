// @ts-nocheck
import { useState, useEffect, useMemo, useCallback } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft, ArrowRight, CheckCircle2, XCircle, RotateCcw, Filter,
  Shield, MessageSquare, ChevronDown, ChevronUp, Lightbulb, Trophy, Search,
} from 'lucide-react';

const DOMAINS = [
  'General Security Concepts',
  'Threats, Vulnerabilities, and Attacks',
  'Security Architecture',
  'Security Operations',
  'Security Program Management and Oversight',
];

const TYPE_LABELS = {
  EVIDENCE: 'Evidence / Log Analysis',
  DDM: 'Dropdown / Firewall Rules',
  DND: 'Drag & Drop / Zuordnung',
  ARTIFACT_INSPECTOR: 'Artifact Inspector',
  SEQUENCING: 'Sequencing / Reihenfolge',
  IMAGE_HOTSPOT: 'Image Hotspot',
  IMAGE_POPUP_SELECT: 'Diagram / Popup Lab',
  CALCULATION_ENTRY: 'Berechnung (ALE/RTO/etc.)',
};

const PROGRESS_KEY = 'trygit_pbq801_progress';

function loadProgress() {
  try { return JSON.parse(localStorage.getItem(PROGRESS_KEY) || '{}'); } catch { return {}; }
}

function setsEqual(a, b) {
  if (a.size !== b.size) return false;
  for (const x of a) if (!b.has(x)) return false;
  return true;
}

export default function PBQ801() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [db, setDb] = useState(null);
  const [loading, setLoading] = useState(true);

  const [typeFilter, setTypeFilter] = useState(searchParams.get('type') || '');
  const [domainFilter, setDomainFilter] = useState(searchParams.get('domain') || '');
  const [search, setSearch] = useState('');
  const [onlyOpen, setOnlyOpen] = useState(false);

  const [currentIdx, setCurrentIdx] = useState(0);
  const [progress, setProgress] = useState(loadProgress);

  // per-question answer state
  const [evSel, setEvSel] = useState({});          // {stepIdx: number[]}
  const [ddmVals, setDdmVals] = useState({});      // {rowIdx: {label: val}}
  const [dndSel, setDndSel] = useState({});        // {areaIdx: string[]}
  const [artSel, setArtSel] = useState([]);        // [line_id]
  const [seqOrder, setSeqOrder] = useState([]);    // [original index...]
  const [hsSel, setHsSel] = useState({});          // {hotspotIdx: label}
  const [calcVals, setCalcVals] = useState({});    // {fieldIdx: string}

  const [submitted, setSubmitted] = useState(false);
  const [isCorrect, setIsCorrect] = useState(false);
  const [selfRevealed, setSelfRevealed] = useState(false);
  const [openPopups, setOpenPopups] = useState({});
  const [showList, setShowList] = useState(false);

  useEffect(() => {
    fetch('/security_plus_801_pbqs.json')
      .then((r) => r.json())
      .then((data) => { setDb(data); setLoading(false); })
      .catch(() => setLoading(false));
  }, []);

  useEffect(() => {
    const t = searchParams.get('type');
    if (t !== null && t !== typeFilter) setTypeFilter(t);
    const d = searchParams.get('domain');
    if (d !== null && d !== domainFilter) setDomainFilter(d);
  }, [searchParams]);

  const allQuestions = db?.questions || [];

  const filtered = useMemo(() => {
    return allQuestions.filter((q) => {
      if (typeFilter && q.type !== typeFilter.toUpperCase()) return false;
      if (domainFilter) {
        const df = domainFilter.toLowerCase();
        const matchesNum = String(q.domain) === df;
        const matchesName = q.domain_name.toLowerCase().includes(df) || df === q.domain_name.toLowerCase();
        if (!matchesNum && !matchesName) return false;
      }
      if (onlyOpen && progress[q.id]) return false;
      if (search) {
        const s = search.toLowerCase();
        if (!(q.title_en.toLowerCase().includes(s) || q.prompt_en.toLowerCase().includes(s) || String(q.number).includes(s))) return false;
      }
      return true;
    });
  }, [allQuestions, typeFilter, domainFilter, onlyOpen, search, progress]);

  const current = filtered[Math.min(currentIdx, Math.max(0, filtered.length - 1))];

  const resetQuestionState = useCallback((q) => {
    setEvSel({}); setDdmVals({}); setDndSel({}); setArtSel([]);
    setHsSel({}); setCalcVals({});
    setSubmitted(false); setIsCorrect(false); setSelfRevealed(false);
    setOpenPopups({});
    if (q && q.type === 'SEQUENCING') {
      const n = q.data.steps.length;
      const base = Array.from({ length: n }, (_, i) => i);
      // deterministic non-trivial starting order
      const rotated = base.slice(1).concat(base[0]);
      setSeqOrder(n > 1 ? rotated : base);
    } else {
      setSeqOrder([]);
    }
  }, []);

  useEffect(() => {
    resetQuestionState(current);
  }, [current?.id]);

  const updateFilter = (key, val) => {
    setCurrentIdx(0);
    const next = {};
    if (key === 'type') { setTypeFilter(val); if (val) next.type = val; } else if (typeFilter) next.type = typeFilter;
    if (key === 'domain') { setDomainFilter(val); if (val) next.domain = val; } else if (domainFilter) next.domain = domainFilter;
    setSearchParams(next, { replace: true });
  };

  const markProgress = (ok) => {
    if (!current) return;
    const next = { ...progress, [current.id]: ok };
    setProgress(next);
    localStorage.setItem(PROGRESS_KEY, JSON.stringify(next));
  };

  const grade = () => {
    if (!current || submitted) return;
    const d = current.data;
    let ok = false;
    if (current.type === 'EVIDENCE') {
      ok = d.steps.every((st, si) => {
        const want = new Set(st.options.map((o, oi) => (o.correct ? oi : -1)).filter((x) => x >= 0));
        const got = new Set(evSel[si] || []);
        return setsEqual(want, got);
      });
    } else if (current.type === 'DDM') {
      ok = d.rows.every((r, ri) => d.dropdowns.every((dd) => {
        const want = (r.answers[dd.label] || '').trim().toLowerCase();
        const got = ((ddmVals[ri] || {})[dd.label] || '').trim().toLowerCase();
        return want === got && want !== '';
      }));
    } else if (current.type === 'DND') {
      ok = d.areas.every((a, ai) => setsEqual(new Set(a.items), new Set(dndSel[ai] || [])));
    } else if (current.type === 'ARTIFACT_INSPECTOR') {
      const want = new Set(d.artifact_lines.filter((l) => l.flagged).map((l) => l.line_id));
      ok = setsEqual(want, new Set(artSel));
    } else if (current.type === 'SEQUENCING') {
      ok = seqOrder.every((origIdx, pos) => origIdx === pos);
    } else if (current.type === 'IMAGE_HOTSPOT') {
      ok = d.hotspots.every((h, hi) => hsSel[hi] === h.label);
    } else if (current.type === 'CALCULATION_ENTRY') {
      ok = d.fields.every((f, fi) => {
        const raw = (calcVals[fi] || '').replace(',', '.').trim();
        if (!raw) return false;
        const v = Number(raw);
        if (Number.isNaN(v)) return false;
        const tol = f.tolerance_type === 'percent' || f.tolerance_type === '%'
          ? Math.abs(f.value) * (f.tolerance / 100) : f.tolerance;
        return Math.abs(v - f.value) <= tol + 1e-9;
      });
    } else {
      ok = true;
    }
    setIsCorrect(ok);
    setSubmitted(true);
    markProgress(ok);
  };

  const goTo = (idx) => {
    if (idx < 0 || idx >= filtered.length) return;
    setCurrentIdx(idx);
  };

  const toggleMulti = (arr, val) => (arr.includes(val) ? arr.filter((x) => x !== val) : [...arr, val]);

  const masteredCount = Object.values(progress).filter(Boolean).length;

  if (loading) {
    return <div className="min-h-screen bg-[#0a0e17] flex items-center justify-center text-[#38bdf8] font-display">Lade SY0-801 PBQ Labs…</div>;
  }

  const renderInput = (q) => {
    const d = q.data;
    switch (q.type) {
      case 'EVIDENCE':
        return (
          <div className="space-y-6">
            {d.steps.map((st, si) => {
              const corrCount = st.options.filter((o) => o.correct).length;
              const isMulti = corrCount !== 1;
              return (
                <div key={si} className="bg-[#0d1526] border border-[#1a2d45] rounded-xl p-4">
                  <div className="font-semibold text-[#e0f2fe] mb-3 text-sm flex flex-wrap items-center gap-2">
                    <span className="text-[#38bdf8] font-mono">Step {si + 1}</span> {st.prompt}
                    {isMulti && corrCount > 1 && <span className="text-xs text-[#2dd4bf]">(Mehrfachauswahl)</span>}
                    {submitted && (
                      <span className={`ml-auto text-xs ${setsEqual(new Set(st.options.map((o, oi) => (o.correct ? oi : -1)).filter((x) => x >= 0)), new Set(evSel[si] || [])) ? 'text-[#00ff41]' : 'text-[#ff3366]'}`}>
                        {setsEqual(new Set(st.options.map((o, oi) => (o.correct ? oi : -1)).filter((x) => x >= 0)), new Set(evSel[si] || [])) ? 'Korrekt' : 'Prüfen'}
                      </span>
                    )}
                  </div>
                  <div className="space-y-2">
                    {st.options.map((o, oi) => {
                      const sel = (evSel[si] || []).includes(oi);
                      let cls = sel ? 'border-[#38bdf8] bg-[rgba(56,189,248,0.1)]' : 'border-[#1a2d45] bg-[#111d2e]';
                      if (submitted && o.correct) cls = 'border-[#00ff41] bg-[rgba(0,255,65,0.08)]';
                      else if (submitted && sel && !o.correct) cls = 'border-[#ff3366] bg-[rgba(255,51,102,0.08)]';
                      return (
                        <label key={oi} className={`flex items-start gap-3 p-3 rounded-lg border cursor-pointer text-xs font-mono text-[#d1e3f8] break-all ${cls}`}>
                          <input
                            type={isMulti ? 'checkbox' : 'radio'}
                            name={`ev-step-${si}`}
                            checked={sel}
                            disabled={submitted}
                            onChange={() => setEvSel({ ...evSel, [si]: isMulti ? toggleMulti(evSel[si] || [], oi) : [oi] })}
                            className="mt-0.5 accent-[#38bdf8]"
                          />
                          <span>{o.text}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        );

      case 'DDM':
        return (
          <div className="space-y-4">
            <div className="text-xs text-[#7da0c4]">Wähle für jede Regel / Zeile die richtigen Dropdown-Werte (Felder ohne Auswahlliste als Zahl bzw. „ANY“ eingeben).</div>
            {d.rows.map((r, ri) => {
              const rowOk = d.dropdowns.every((dd) => ((ddmVals[ri] || {})[dd.label] || '').trim().toLowerCase() === (r.answers[dd.label] || '').trim().toLowerCase());
              return (
                <div key={ri} className={`bg-[#0d1526] border rounded-xl p-4 ${submitted ? (rowOk ? 'border-[#00ff41]/50' : 'border-[#ff3366]/50') : 'border-[#1a2d45]'}`}>
                  <div className="text-xs text-[#7da0c4] mb-3 font-body leading-relaxed">{r.event}</div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    {d.dropdowns.map((dd) => {
                      const val = (ddmVals[ri] || {})[dd.label] || '';
                      const setVal = (v) => setDdmVals({ ...ddmVals, [ri]: { ...(ddmVals[ri] || {}), [dd.label]: v } });
                      return (
                        <div key={dd.label}>
                          <label className="block text-xs text-[#38bdf8] font-medium mb-1">{dd.label}</label>
                          {dd.free_text || dd.options.length === 0 ? (
                            <input
                              type="text" value={val} disabled={submitted} onChange={(e) => setVal(e.target.value)}
                              placeholder="Port (z. B. 443 / ANY)"
                              className="w-full px-3 py-2 rounded-lg bg-[#111d2e] border border-[#1a2d45] text-white text-sm focus:border-[#38bdf8] outline-none"
                            />
                          ) : (
                            <select
                              value={val} disabled={submitted} onChange={(e) => setVal(e.target.value)}
                              className="w-full px-3 py-2 rounded-lg bg-[#111d2e] border border-[#1a2d45] text-white text-sm focus:border-[#38bdf8] outline-none"
                            >
                              <option value="">— wählen —</option>
                              {dd.options.map((opt, oi) => <option key={oi} value={opt}>{opt}</option>)}
                            </select>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        );

      case 'DND': {
        const pool = d.selection_list.length ? d.selection_list : Array.from(new Set(d.areas.flatMap((a) => a.items)));
        return (
          <div className="space-y-5">
            <div className="text-xs text-[#7da0c4]">Ordne jedes Element der passenden Area zu (nicht passende Distraktoren bleiben unausgewählt).</div>
            {d.areas.map((a, ai) => {
              const okArea = setsEqual(new Set(a.items), new Set(dndSel[ai] || []));
              return (
                <div key={ai} className={`bg-[#0d1526] border rounded-xl p-4 ${submitted ? (okArea ? 'border-[#00ff41]/50' : 'border-[#ff3366]/50') : 'border-[#1a2d45]'}`}>
                  <div className="font-semibold text-[#e0f2fe] text-sm mb-3 flex items-center gap-2">
                    <span className="w-6 h-6 rounded bg-[#38bdf8]/15 text-[#38bdf8] flex items-center justify-center text-xs font-mono">{ai + 1}</span>
                    Area: {a.name}
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                    {pool.map((item, ii) => {
                      const checked = (dndSel[ai] || []).includes(item);
                      return (
                        <label key={ii} className={`flex items-start gap-2 p-2.5 rounded-lg border text-xs cursor-pointer ${checked ? 'border-[#2dd4bf] bg-[rgba(45,212,191,0.1)] text-white' : 'border-[#1a2d45] bg-[#111d2e] text-[#9bb8d3]'}`}>
                          <input
                            type="checkbox" checked={checked} disabled={submitted}
                            onChange={() => setDndSel({ ...dndSel, [ai]: toggleMulti(dndSel[ai] || [], item) })}
                            className="mt-0.5 accent-[#2dd4bf]"
                          />
                          <span>{item}</span>
                        </label>
                      );
                    })}
                  </div>
                  {submitted && !okArea && (
                    <div className="mt-3 text-xs text-[#00ff41] font-mono">Richtig für diese Area: {a.items.join(' · ') || '— keine —'}</div>
                  )}
                </div>
              );
            })}
          </div>
        );
      }

      case 'ARTIFACT_INSPECTOR':
        return (
          <div className="space-y-4">
            <div className="text-sm text-[#e0f2fe] font-semibold">{d.artifact_title}</div>
            <div className="text-xs text-[#7da0c4]">Markiere alle verdächtigen / relevanten Zeilen im Artefakt.</div>
            <div className="bg-[#080d17] border border-[#1a2d45] rounded-xl overflow-hidden font-mono text-xs">
              {d.artifact_lines.map((l, li) => {
                const sel = artSel.includes(l.line_id);
                let cls = sel ? 'bg-[rgba(56,189,248,0.14)] text-white' : 'text-[#b8d0e8] hover:bg-[#111d2e]';
                if (submitted && l.flagged) cls = 'bg-[rgba(0,255,65,0.12)] text-[#00ff41]';
                else if (submitted && sel && !l.flagged) cls = 'bg-[rgba(255,51,102,0.12)] text-[#ff3366]';
                return (
                  <label key={li} className={`flex items-start gap-3 px-4 py-2 border-b border-[#111d2e] last:border-0 cursor-pointer ${cls}`}>
                    <input
                      type="checkbox" checked={sel} disabled={submitted}
                      onChange={() => setArtSel(toggleMulti(artSel, l.line_id))}
                      className="mt-0.5 accent-[#38bdf8]"
                    />
                    <span className="text-[#4a6682] w-20 flex-shrink-0 select-none">{l.line_id}</span>
                    <span className="whitespace-pre-wrap break-all flex-1">{l.text}</span>
                  </label>
                );
              })}
            </div>
          </div>
        );

      case 'SEQUENCING':
        return (
          <div className="space-y-2">
            <div className="text-xs text-[#7da0c4] mb-3">Bringe die Schritte mit den Pfeiltasten in die korrekte Reihenfolge (oben = zuerst).</div>
            {seqOrder.map((origIdx, pos) => {
              const isPosOk = origIdx === pos;
              return (
                <div key={origIdx} className={`flex items-center gap-3 p-3 rounded-xl border ${submitted ? (isPosOk ? 'border-[#00ff41]/50 bg-[rgba(0,255,65,0.05)]' : 'border-[#ff3366]/50 bg-[rgba(255,51,102,0.05)]') : 'border-[#1a2d45] bg-[#0d1526]'}`}>
                  <span className="w-7 h-7 rounded bg-[#38bdf8]/15 text-[#38bdf8] font-mono text-sm flex items-center justify-center flex-shrink-0">{pos + 1}</span>
                  <span className="flex-1 text-sm text-[#e0f2fe]">{d.steps[origIdx]}</span>
                  {!submitted && (
                    <div className="flex flex-col gap-1">
                      <button onClick={() => { if (pos === 0) return; const n = [...seqOrder]; [n[pos - 1], n[pos]] = [n[pos], n[pos - 1]]; setSeqOrder(n); }} className="p-1 rounded bg-[#162236] text-[#7da0c4] hover:text-white" aria-label="Nach oben"><ChevronUp size={14} /></button>
                      <button onClick={() => { if (pos >= seqOrder.length - 1) return; const n = [...seqOrder]; [n[pos + 1], n[pos]] = [n[pos], n[pos + 1]]; setSeqOrder(n); }} className="p-1 rounded bg-[#162236] text-[#7da0c4] hover:text-white" aria-label="Nach unten"><ChevronDown size={14} /></button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        );

      case 'IMAGE_HOTSPOT':
        return (
          <div className="space-y-4">
            <div className="bg-[#080d17] border border-[#1a2d45] rounded-xl p-4 flex justify-center">
              <img src={d.image} alt={q.title_en} className="max-w-full h-auto rounded-lg bg-white" loading="lazy" />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {d.hotspots.map((h, hi) => {
                const okH = hsSel[hi] === h.label;
                return (
                  <div key={hi} className={`bg-[#0d1526] border rounded-xl p-4 ${submitted ? (okH ? 'border-[#00ff41]/50' : 'border-[#ff3366]/50') : 'border-[#1a2d45]'}`}>
                    <label className="block text-xs text-[#38bdf8] font-medium mb-2">{h.id}</label>
                    <select
                      value={hsSel[hi] || ''} disabled={submitted}
                      onChange={(e) => setHsSel({ ...hsSel, [hi]: e.target.value })}
                      className="w-full px-3 py-2 rounded-lg bg-[#111d2e] border border-[#1a2d45] text-white text-sm outline-none focus:border-[#38bdf8]"
                    >
                      <option value="">— Label wählen —</option>
                      {d.labels.map((lbl, li) => <option key={li} value={lbl}>{lbl}</option>)}
                    </select>
                    {submitted && !okH && <div className="mt-2 text-xs text-[#00ff41]">Richtig: {h.label}</div>}
                  </div>
                );
              })}
            </div>
          </div>
        );

      case 'CALCULATION_ENTRY':
        return (
          <div className="space-y-4">
            <div className="text-xs text-[#7da0c4]">Berechne die Werte (Nachkommastellen mit Punkt oder Komma möglich).</div>
            {d.fields.map((f, fi) => (
              <div key={fi} className="bg-[#0d1526] border border-[#1a2d45] rounded-xl p-4 flex flex-col sm:flex-row sm:items-center gap-3">
                <label className="flex-1 text-sm text-[#e0f2fe]">{f.label}</label>
                <input
                  type="text" inputMode="decimal" value={calcVals[fi] || ''} disabled={submitted}
                  onChange={(e) => setCalcVals({ ...calcVals, [fi]: e.target.value })}
                  placeholder="Ergebnis"
                  className="w-full sm:w-44 px-3 py-2 rounded-lg bg-[#111d2e] border border-[#1a2d45] text-white text-sm outline-none focus:border-[#38bdf8]"
                />
                {submitted && <span className="text-xs text-[#00ff41] font-mono">Soll: {f.value}</span>}
              </div>
            ))}
          </div>
        );

      case 'IMAGE_POPUP_SELECT':
        return (
          <div className="space-y-4">
            <div className="bg-[#080d17] border border-[#1a2d45] rounded-xl p-4 flex justify-center">
              <img src={d.image} alt={q.title_en} className="max-w-full h-auto rounded-lg bg-white" loading="lazy" />
            </div>
            {d.popups.length > 0 ? (
              <div className="space-y-2">
                <div className="text-xs text-[#7da0c4]">Evidence-Popups der Simulation — klappe die Quellen auf und analysiere sie:</div>
                {d.popups.map((p, pi) => (
                  <div key={pi} className="bg-[#0d1526] border border-[#1a2d45] rounded-xl overflow-hidden">
                    <button onClick={() => setOpenPopups({ ...openPopups, [pi]: !openPopups[pi] })} className="w-full flex items-center justify-between px-4 py-3 text-sm font-semibold text-[#38bdf8] hover:bg-[#111d2e]">
                      <span>{p.title}</span>
                      {openPopups[pi] ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                    </button>
                    {openPopups[pi] && <pre className="px-4 py-3 text-xs font-mono text-[#d1e3f8] whitespace-pre-wrap overflow-x-auto border-t border-[#1a2d45] bg-[#080d17]">{p.content}</pre>}
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-xs text-[#7da0c4] bg-[#0d1526] border border-[#1a2d45] rounded-xl p-4">Diese Simulation platziert die Komponenten direkt im Bild. Vergleiche deine Platzierung mit der Musterlösung unten.</div>
            )}
            {!selfRevealed ? (
              <button onClick={() => setSelfRevealed(true)} className="flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#38bdf8] text-[#0a0e17] font-semibold text-sm hover:brightness-110">
                <Lightbulb size={16} /> Musterlösung & Selbstcheck
              </button>
            ) : (
              <div className="bg-[#0d1526] border border-[#2dd4bf]/40 rounded-xl p-5">
                <div className="text-[#2dd4bf] font-semibold text-sm mb-2">Musterlösung (Selbstabgleich)</div>
                <p className="text-sm text-[#d1e3f8] leading-relaxed mb-4">{q.explanation}</p>
                {!submitted && (
                  <div className="flex flex-wrap gap-3">
                    <button onClick={() => { setIsCorrect(true); setSubmitted(true); markProgress(true); }} className="flex items-center gap-2 px-4 py-2 rounded-lg bg-[#00ff41]/15 border border-[#00ff41] text-[#00ff41] text-sm font-semibold"><CheckCircle2 size={16} /> Richtig platziert</button>
                    <button onClick={() => { setIsCorrect(false); setSubmitted(true); markProgress(false); }} className="flex items-center gap-2 px-4 py-2 rounded-lg bg-[#ff3366]/10 border border-[#ff3366] text-[#ff3366] text-sm font-semibold"><XCircle size={16} /> Noch nicht sicher</button>
                  </div>
                )}
              </div>
            )}
          </div>
        );

      default:
        return null;
    }
  };

  return (
    <div className="min-h-screen bg-[#0a0e17] text-white pb-20">
      {/* Header */}
      <div className="border-b border-[#1a2d45] bg-[#0d1526]/80 sticky top-0 z-20 backdrop-blur">
        <div className="max-w-6xl mx-auto px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button onClick={() => navigate('/courses')} className="p-2 rounded-lg bg-[#162236] text-[#7da0c4] hover:text-white" title="Zurück zu den Kursen">
              <ArrowLeft size={18} />
            </button>
            <div>
              <div className="flex items-center gap-2">
                <Shield size={18} className="text-[#38bdf8]" />
                <h1 className="font-display font-bold text-base sm:text-lg">Security+ SY0-801 · PBQ Labs</h1>
              </div>
              <p className="text-xs text-[#7da0c4]">208 interaktive Performance-Based Questions · Professor Aegis & Mira Klarblick</p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <div className="px-3 py-1.5 rounded-lg bg-[#162236] border border-[#1a2d45] text-xs font-mono text-[#2dd4bf] flex items-center gap-2">
              <Trophy size={14} /> {masteredCount} / {allQuestions.length || 208} gemeistert
            </div>
            <button onClick={() => navigate('/tutor?professor=tutor-pbq-security801')} className="flex items-center gap-2 px-3 py-2 rounded-lg bg-[#2dd4bf]/15 border border-[#2dd4bf]/40 text-[#2dd4bf] text-xs font-semibold hover:bg-[#2dd4bf]/25">
              <MessageSquare size={14} /> PBQ-Tutor fragen
            </button>
          </div>
        </div>
      </div>

      <div className="max-w-6xl mx-auto px-4 pt-6 space-y-5">
        {/* Filters */}
        <div className="bg-[#0d1526] border border-[#1a2d45] rounded-xl p-4 space-y-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#7da0c4] uppercase tracking-wider">
            <Filter size={14} /> Filter & Pakete
          </div>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <select value={typeFilter} onChange={(e) => updateFilter('type', e.target.value)} className="px-3 py-2 rounded-lg bg-[#111d2e] border border-[#1a2d45] text-sm text-white outline-none focus:border-[#38bdf8]">
              <option value="">Alle 8 PBQ-Typen (208)</option>
              {Object.entries(TYPE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
            <select value={domainFilter} onChange={(e) => updateFilter('domain', e.target.value)} className="px-3 py-2 rounded-lg bg-[#111d2e] border border-[#1a2d45] text-sm text-white outline-none focus:border-[#38bdf8]">
              <option value="">Alle 5 Domains</option>
              {DOMAINS.map((d, i) => <option key={d} value={String(i + 1)}>D{i + 1}: {d}</option>)}
            </select>
            <div className="relative">
              <Search size={14} className="absolute left-3 top-3 text-[#4a6682]" />
              <input value={search} onChange={(e) => { setSearch(e.target.value); setCurrentIdx(0); }} placeholder="Suche Titel, Prompt oder Nr.…" className="w-full pl-9 pr-3 py-2 rounded-lg bg-[#111d2e] border border-[#1a2d45] text-sm text-white outline-none focus:border-[#38bdf8]" />
            </div>
            <div className="flex items-center gap-3">
              <label className="flex items-center gap-2 text-xs text-[#9bb8d3] cursor-pointer flex-1">
                <input type="checkbox" checked={onlyOpen} onChange={(e) => { setOnlyOpen(e.target.checked); setCurrentIdx(0); }} className="accent-[#38bdf8]" />
                Nur offene
              </label>
              <button onClick={() => { setTypeFilter(''); setDomainFilter(''); setSearch(''); setOnlyOpen(false); setCurrentIdx(0); setSearchParams({}, { replace: true }); }} className="px-3 py-2 rounded-lg bg-[#162236] text-xs text-[#7da0c4] hover:text-white flex items-center gap-1"><RotateCcw size={12} /> Reset</button>
            </div>
          </div>
          <div className="flex items-center justify-between pt-2 border-t border-[#162236] text-xs text-[#7da0c4]">
            <span>{filtered.length} Aufgaben in dieser Auswahl</span>
            <button onClick={() => setShowList(!showList)} className="text-[#38bdf8] hover:underline font-medium">
              {showList ? 'Aufgabenliste ausblenden' : 'Aufgabenliste anzeigen'}
            </button>
          </div>
          {showList && (
            <div className="max-h-64 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 pt-2">
              {filtered.map((q, i) => (
                <button key={q.id} onClick={() => { setCurrentIdx(i); setShowList(false); }} className={`text-left px-3 py-2 rounded-lg border text-xs flex items-center justify-between gap-2 ${current && q.id === current.id ? 'border-[#38bdf8] bg-[#38bdf8]/10 text-white' : 'border-[#1a2d45] bg-[#111d2e] text-[#9bb8d3] hover:border-[#38bdf8]/50'}`}>
                  <span className="truncate">PBQ {String(q.number).padStart(4, '0')} · {q.title_en}</span>
                  {progress[q.id] && <CheckCircle2 size={14} className="text-[#00ff41] flex-shrink-0" />}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Question */}
        {!current ? (
          <div className="bg-[#0d1526] border border-[#1a2d45] rounded-xl p-12 text-center text-[#7da0c4]">Keine Aufgaben für diesen Filter gefunden.</div>
        ) : (
          <div className="bg-[#0d1526]/40 border border-[#1a2d45] rounded-2xl p-5 sm:p-7 space-y-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2 mb-2 text-xs font-mono">
                  <span className="px-2 py-0.5 rounded bg-[#38bdf8]/15 text-[#38bdf8]">PBQ {String(current.number).padStart(4, '0')}</span>
                  <span className="px-2 py-0.5 rounded bg-[#162236] text-[#9bb8d3]">{TYPE_LABELS[current.type] || current.type}</span>
                  <span className="px-2 py-0.5 rounded bg-[#162236] text-[#2dd4bf]">Domain {current.domain}</span>
                  <span className="text-[#4a6682]">{current.points} Pkt · {current.difficulty}</span>
                  {progress[current.id] && <span className="text-[#00ff41] flex items-center gap-1"><CheckCircle2 size={12} /> Gemeistert</span>}
                </div>
                <h2 className="text-xl font-display font-bold text-white">{current.title_en}</h2>
              </div>
              <div className="text-xs text-[#4a6682] font-mono">Aufgabe {Math.min(currentIdx + 1, filtered.length)} von {filtered.length}</div>
            </div>

            <p className="text-sm text-[#d1e3f8] leading-relaxed whitespace-pre-line bg-[#0d1526] border border-[#1a2d45] rounded-xl p-4">{current.prompt_en}</p>

            {renderInput(current)}

            {/* Result / Explanation */}
            {submitted && current.type !== 'IMAGE_POPUP_SELECT' && (
              <div className={`rounded-xl border p-5 ${isCorrect ? 'border-[#00ff41]/40 bg-[rgba(0,255,65,0.05)]' : 'border-[#ff3366]/40 bg-[rgba(255,51,102,0.04)]'}`}>
                <div className={`flex items-center gap-2 font-bold text-base mb-3 ${isCorrect ? 'text-[#00ff41]' : 'text-[#ff3366]'}`}>
                  {isCorrect ? <CheckCircle2 size={22} /> : <XCircle size={22} />}
                  {isCorrect ? 'Korrekt gelöst — stark!' : 'Noch nicht korrekt — prüfe die Musterlösung:'}
                </div>
                <div className="text-xs uppercase tracking-wider text-[#7da0c4] font-semibold mb-1">Erklärung (DE)</div>
                <p className="text-sm text-[#d1e3f8] leading-relaxed mb-4">{current.explanation}</p>
                {current.type === 'DDM' && !isCorrect && (
                  <div className="mb-3 space-y-1 text-xs font-mono text-[#00ff41]">
                    {current.data.rows.map((r, ri) => <div key={ri}>Zeile {ri + 1}: {Object.entries(r.answers).map(([k, v]) => `${k} = ${v}`).join(' | ')}</div>)}
                  </div>
                )}
                {current.type === 'SEQUENCING' && !isCorrect && (
                  <ol className="mb-3 list-decimal list-inside text-xs text-[#00ff41] space-y-1">
                    {current.data.steps.map((s, i) => <li key={i}>{s}</li>)}
                  </ol>
                )}
                {current.type === 'ARTIFACT_INSPECTOR' && (
                  <div className="space-y-2 mt-3 border-t border-[#1a2d45] pt-3">
                    <div className="text-xs font-semibold text-[#38bdf8]">Sub-questions & Musterantworten:</div>
                    {current.data.subquestions.map((sq, si) => (
                      <div key={si} className="text-xs bg-[#0d1526] rounded-lg p-3">
                        <div className="text-[#e0f2fe] font-medium mb-1">{sq.question}</div>
                        <div className="text-[#00ff41] font-mono">{sq.answer || '— siehe markierte Zeilen —'}</div>
                      </div>
                    ))}
                  </div>
                )}
                {current.artifact_source && current.artifact_source.startsWith('http') && (
                  <a href={current.artifact_source} target="_blank" rel="noreferrer" className="inline-block mt-3 text-xs text-[#38bdf8] underline break-all">Artefakt / Quelle öffnen</a>
                )}
              </div>
            )}
            {submitted && current.type === 'IMAGE_POPUP_SELECT' && (
              <div className={`rounded-xl border p-4 text-sm font-semibold ${isCorrect ? 'border-[#00ff41]/40 text-[#00ff41]' : 'border-[#ff7b00]/40 text-[#ff7b00]'}`}>
                {isCorrect ? 'Als gemeistert markiert. Weiter zum nächsten PBQ!' : 'Markiert zum Wiederholen — schau dir die Platzierungslogik noch einmal an.'}
              </div>
            )}

            {/* Controls */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-[#1a2d45]">
              <div className="flex items-center gap-2">
                <button onClick={() => goTo(currentIdx - 1)} disabled={currentIdx <= 0} className="flex items-center gap-1 px-4 py-2 rounded-lg bg-[#162236] text-sm text-[#d1e3f8] disabled:opacity-40 hover:bg-[#1d2f4a]"><ArrowLeft size={16} /> Zurück</button>
                <button onClick={() => goTo(currentIdx + 1)} disabled={currentIdx >= filtered.length - 1} className="flex items-center gap-1 px-4 py-2 rounded-lg bg-[#162236] text-sm text-[#d1e3f8] disabled:opacity-40 hover:bg-[#1d2f4a]">Weiter <ArrowRight size={16} /></button>
                {(submitted || current.type === 'IMAGE_POPUP_SELECT') && (
                  <button onClick={() => resetQuestionState(current)} className="flex items-center gap-1 px-3 py-2 rounded-lg text-xs text-[#7da0c4] hover:text-white"><RotateCcw size={14} /> Zurücksetzen</button>
                )}
              </div>
              {current.type !== 'IMAGE_POPUP_SELECT' && (
                <button onClick={grade} disabled={submitted} className="px-6 py-2.5 rounded-lg bg-[#38bdf8] text-[#0a0e17] font-bold text-sm hover:brightness-110 disabled:opacity-40 disabled:cursor-not-allowed">
                  {submitted ? 'Ausgewertet' : 'Antwort prüfen'}
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
