import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { SUBJECTS, type SubjectName, type SyllabusUnit } from '../types';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

const STOPWORDS = new Set([
  'the', 'and', 'of', 'in', 'to', 'a', 'an', 'for', 'with', 'on', 'by', 'from',
  'is', 'are', 'be', 'as', 'at', 'its', 'their', 'using', 'based', 'simple',
  'properties', 'concept', 'basic', 'law', 'laws', 'applications', 'elementary',
  'idea', 'ideas', 'unit', 'units', 'chapter', 'jee', 'main', 'syllabus',
  'general', 'method', 'methods', 'system', 'systems', 'type', 'types',
  'value', 'values', 'form', 'forms', 'relation', 'between', 'only', 'their',
  'structure', 'structures', 'equation', 'equations', 'number', 'numbers',
  'function', 'functions', 'statement', 'statements', 'following', 'correct',
  'true', 'false', 'equal', 'given', 'shown', 'figure', 'find', 'which',
]);

export async function extractSyllabusText(file: File): Promise<string> {
  if (!file.name.toLowerCase().endsWith('.pdf')) {
    return (await file.text()).replace(/^\uFEFF/, '');
  }
  const buf = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: buf }).promise;
  const pages: string[] = [];
  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p);
    const content = await page.getTextContent();
    const lines: string[] = [];
    let currentLine = '';
    let lastY: number | null = null;
    for (const item of content.items) {
      if (!('str' in item)) continue;
      const y = Array.isArray(item.transform) ? Math.round(item.transform[5]) : null;
      if (lastY !== null && y !== null && Math.abs(y - lastY) > 4) {
        if (currentLine.trim()) lines.push(currentLine.trim());
        currentLine = item.str;
      } else {
        currentLine += (currentLine && !currentLine.endsWith(' ') ? ' ' : '') + item.str;
      }
      if (y !== null) lastY = y;
    }
    if (currentLine.trim()) lines.push(currentLine.trim());
    pages.push(lines.join('\n'));
  }
  return pages.join('\n');
}

export function stripUnitNumber(unitName: string): string {
  const cleaned = String(unitName || '')
    .trim()
    .replace(/^(?:units?\s*[-–]?\s*(?:\d+|[ivxlcdm]+)|chapter\s*\d+|\d{1,2})\s*[:.\-–]+\s*/i, '');
  return cleaned.replace(/\s+/g, ' ').replace(/^[\s:\-–.]+|[\s:\-–.]+$/g, '');
}

function formatUnitTitle(raw: string): string {
  let title = stripUnitNumber(raw)
    .replace(/\s*,\s*/g, ', ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s:\-–.,]+|[\s:\-–.,]+$/g, '');
  if (!title) return '';

  const letters = title.replace(/[^A-Za-z]/g, '');
  const upperCount = (letters.match(/[A-Z]/g) || []).length;
  if (upperCount / Math.max(1, letters.length) > 0.65) {
    const smallWords = new Set(['and', 'or', 'of', 'in', 'to', 'for', 'with', 'on', 'the', 'a', 'an', 'by', 'from', 'at', 'as', 'into']);
    const keepUpper = new Set(['iupac', 'dna', 'rna', 'em', 'ac', 'dc', 'si', 'ph', '3d', '2d']);
    title = title
      .split(' ')
      .map((w, idx) => {
        const low = w.toLowerCase();
        if (/^[spdf]-?$/.test(low)) return low;
        if (keepUpper.has(low.replace(/[^a-z0-9]/g, ''))) return w.toUpperCase();
        if (idx > 0 && smallWords.has(low)) return low;
        return w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
      })
      .join(' ');
  }

  // Normalize known official NTA syllabus typos & block-element spacing
  title = title
    .replace(/\bIntegral\s+Calculas\b/gi, 'Integral Calculus')
    .replace(/\bDiffrential\s+Equations\b/gi, 'Differential Equations')
    .replace(/\bp\s*-\s*Block\b/gi, 'p-Block')
    .replace(/\bd\s*-\s*and\s+f\s*-\s*Block\b/gi, 'd- and f-Block');

  return title;
}

function cleanKeywords(text: string): string[] {
  const matches = text.toLowerCase().match(/[a-z][a-z0-9-]{2,}/g) || [];
  const seen: string[] = [];
  for (const tok of matches) {
    if (!STOPWORDS.has(tok) && !seen.includes(tok)) {
      seen.push(tok);
      if (seen.length >= 150) break;
    }
  }
  return seen;
}

export function parseSyllabusDocument(rawText: string): SyllabusUnit[] {
  const rawLines = rawText
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((ln) => ln.replace(/\s+/g, ' ').trim())
    .filter(Boolean);

  const hasExplicitUnits = /\bunits?\s*[-–]?\s*(?:\d+|[ivxlcdm]+)\b/i.test(rawText);

  let currentSubject: SubjectName = 'Physics';
  let inPaper2 = false;
  const parsed: SyllabusUnit[] = [];
  let currentUnitTitle: string | null = null;
  let currentBody: string[] = [];

  const paper2StopRe = /\b(?:paper\s*[-–]?\s*2[ab]?|b\.?\s*arch|b\.?\s*planning|aptitude\s+test|drawing\s+test|general\s+awareness|social\s+sciences|thinking\s+skills)\b/i;
  const paper1ResumeRe = /\b(?:paper\s*[-–]?\s*1|b\.?\s*e\.?\s*\/\s*b\.?\s*tech)\b/i;
  const unitPrefixRe = /^units?\s*[-–]?\s*(?:\d+|[ivxlcdm]+)\s*[:.\-–]?\s*(.*)$/i;
  const numberedChapterRe = /^(?:chapter\s*)?\d{1,2}\.\s+([A-Z][A-Za-z0-9 ,&\-()/]+)$/;
  const subjectHeaderRe = /^(?:(?:syllabus\s+for\s+jee\s*\(main\)\s*[-–:]?\s*)?(?:part\s*[-–]?\s*(?:[abc]|i{1,3}|1|2|3)\s*[-–:]?\s*)?(?:section\s*[-–]?\s*(?:[abc]|1|2|3)\s*[-–:]?\s*)?)(physics|chemistry|mathematics|maths)\b/i;

  const flushUnit = () => {
    if (currentUnitTitle && !inPaper2) {
      const cleanTitle = formatUnitTitle(currentUnitTitle);
      if (cleanTitle && cleanTitle.length >= 3) {
        const kws = cleanKeywords(`${cleanTitle} ${currentBody.join(' ')}`);
        parsed.push({ subject: currentSubject, unit_name: cleanTitle, keywords: kws });
      }
    }
    currentUnitTitle = null;
    currentBody = [];
  };

  for (let i = 0; i < rawLines.length; i++) {
    let ln = rawLines[i];

    if (paper1ResumeRe.test(ln) && ln.length <= 90) {
      inPaper2 = false;
    }
    if (paper2StopRe.test(ln) && ln.length <= 100 && !unitPrefixRe.test(ln)) {
      flushUnit();
      inPaper2 = true;
      continue;
    }
    if (inPaper2) continue;

    const inlineSub = ln.match(
      /^(?:part\s*[-–]?\s*(?:[abc]|i{1,3}|1|2|3)\s*[-–:]?\s*)?(physics|chemistry|mathematics|maths)\s+(units?\s*[-–]?\s*(?:\d+|[ivxlcdm]+)\b.*)$/i
    );
    if (inlineSub) {
      flushUnit();
      const sw = inlineSub[1].toLowerCase();
      currentSubject = sw.startsWith('math') ? 'Mathematics' : sw === 'chemistry' ? 'Chemistry' : 'Physics';
      ln = inlineSub[2].trim();
    }

    const mUnit = ln.match(unitPrefixRe);
    if (mUnit) {
      flushUnit();
      let titlePart = (mUnit[1] || '').trim();
      if (!titlePart && i + 1 < rawLines.length) {
        i += 1;
        titlePart = rawLines[i].trim();
      }
      if (titlePart.length > 95) {
        const mSplit = titlePart.match(/^([A-Z0-9 ,&\-()/]+?)(?:\s+[A-Z][a-z]{2,}\b.*|$)/);
        if (mSplit && mSplit[1].trim().length >= 5) {
          const remainder = titlePart.slice(mSplit[1].length).trim();
          titlePart = mSplit[1].trim();
          if (remainder) currentBody.push(remainder);
        } else {
          titlePart = titlePart.slice(0, 95).replace(/\s+\S*$/, '');
        }
      }
      currentUnitTitle = titlePart;
      continue;
    }

    if (!hasExplicitUnits) {
      const mNum = ln.match(numberedChapterRe);
      if (mNum && ln.length <= 100) {
        flushUnit();
        currentUnitTitle = mNum[1].trim();
        continue;
      }
    }

    const mSub = ln.match(subjectHeaderRe);
    if (mSub && ln.split(' ').length <= 8 && ln.length <= 75) {
      flushUnit();
      const sw = mSub[1].toLowerCase();
      currentSubject = sw.startsWith('math') ? 'Mathematics' : sw === 'chemistry' ? 'Chemistry' : 'Physics';
      continue;
    }

    if (ln.split(' ').length <= 5 && ln.length <= 55) {
      const low = ln.toLowerCase();
      if (/\b(?:mathematics|maths)\b/.test(low) && !low.includes('aptitude')) {
        flushUnit();
        currentSubject = 'Mathematics';
        continue;
      }
      if (/\bphysics\b/.test(low)) {
        flushUnit();
        currentSubject = 'Physics';
        continue;
      }
      if (/\bchemistry\b/.test(low) && !low.includes('practical') && !low.includes('concepts')) {
        flushUnit();
        currentSubject = 'Chemistry';
        continue;
      }
    }

    if (currentUnitTitle) currentBody.push(ln);
  }
  flushUnit();

  const uniqueMap = new Map<string, SyllabusUnit>();
  for (const item of parsed) {
    const key = `${item.subject}::${item.unit_name}`;
    const existing = uniqueMap.get(key);
    if (!existing) {
      uniqueMap.set(key, item);
    } else {
      existing.keywords = Array.from(new Set([...existing.keywords, ...item.keywords])).slice(0, 150);
    }
  }
  return Array.from(uniqueMap.values());
}

// ---------------------------------------------------------------------------
// Out-of-syllabus / deleted NTA chapter guard
// If a PYQ belongs to a removed chapter and no uploaded unit covers it, mark Unmapped
// instead of dumping into an unrelated chapter.
// ---------------------------------------------------------------------------
interface DeletedChapterRule {
  subject: SubjectName;
  unitNamePattern: RegExp;
  questionPattern: RegExp;
}

const DELETED_CHAPTER_RULES: DeletedChapterRule[] = [
  {
    subject: 'Physics',
    unitNamePattern: /communication/i,
    questionPattern: /\b(?:broadcasting\s+antenna|carrier\s+wave|modulat(?:e|ion|ing)|demodulat|bandwidth\s+of\s+signal|sky\s+wave|ground\s+wave|space\s+wave|amplitude\s+modulation|transducer|repeater)\b/i,
  },
  {
    subject: 'Chemistry',
    unitNamePattern: /environmental/i,
    questionPattern: /\b(?:taj\s+mahal|photochemical\s+smog|acid\s+rain|greenhouse\s+gas|ozone\s+depletion|troposphere|stratosphere|biochemical\s+oxygen\s+demand|\bBOD\b|pollutant\s+gas|eutrophication)\b/i,
  },
  {
    subject: 'Chemistry',
    unitNamePattern: /polymer/i,
    questionPattern: /\b(?:nylon-?6|bakelite|dacron|terylene|teflon|neoprene|buna-?[ns]|vulcanis|vulcaniz|biodegradable\s+polymer|novolac|melamine|caprolactam)\b/i,
  },
  {
    subject: 'Chemistry',
    unitNamePattern: /everyday\s+life/i,
    questionPattern: /\b(?:analgesic|tranquilizer|tranquilliser|antiseptic|disinfectant|antihistamine|antacid|artificial\s+sweetener|aspartame|saccharin|sucralose|detergent|penicillin|chloramphenicol)\b/i,
  },
  {
    subject: 'Chemistry',
    unitNamePattern: /solid\s+state/i,
    questionPattern: /\b(?:bravais|unit\s+cell|frenkel\s+defect|schottky\s+defect|packing\s+efficiency|tetrahedral\s+void|octahedral\s+void|fcc\s+lattice|bcc\s+lattice|bragg'?s?\s+law|antiferromagnetic|ferrimagnetic)\b/i,
  },
  {
    subject: 'Chemistry',
    unitNamePattern: /surface\s+chemistry/i,
    questionPattern: /\b(?:freundlich|adsorption\s+isotherm|lyophilic|lyophobic|tyndall\s+effect|hardy[- ]schulze|peptization|peptisation|coagulation\s+value|gold\s+number|emulsion|micelle|colloidal\s+sol)\b/i,
  },
  {
    subject: 'Chemistry',
    unitNamePattern: /metallurgy|isolation\s+of\s+elements/i,
    questionPattern: /\b(?:froth\s+flotation|ellingham|calcination|roasting|zone\s+refining|van\s+arkel|mond'?s?\s+process|hall[- ]heroult|blast\s+furnace|blister\s+copper|bessemer|cyanide\s+process|macarthur)\b/i,
  },
  {
    subject: 'Mathematics',
    unitNamePattern: /mathematical\s+reasoning|logic/i,
    questionPattern: /\b(?:tautology|contradiction|fallacy|contrapositive|negation\s+of\s+the\s+statement|proposition\b|truth\s+table)\b|\\lor\b|\\land\b|\\neg\b|\\sim\s*[pqrs]\b/i,
  },
];

// ---------------------------------------------------------------------------
// High-precision domain + LaTeX signal rules per JEE Main unit
// Each rule boosts matching uploaded syllabus units via unitNamePattern.
// ---------------------------------------------------------------------------
interface DomainSignalRule {
  subject: SubjectName;
  unitNamePattern: RegExp;
  pattern: RegExp;
  weight: number;
}

const DOMAIN_SIGNAL_RULES: DomainSignalRule[] = [
  // PHYSICS
  { subject: 'Physics', unitNamePattern: /units?\s+and\s+measure|physics\s+and\s+measure|experimental/i, pattern: /\b(?:dimensional\s+formula|dimensions?\s+of|significant\s+figure|percentage\s+error|least\s+count|vernier\s+calliper|screw\s+gauge|pitch\s+of\s+screw)\b/i, weight: 0.9 },
  { subject: 'Physics', unitNamePattern: /kinematics/i, pattern: /\b(?:projectile|horizontal\s+range|angle\s+of\s+projection|relative\s+velocity|uniform\s+acceleration|free\s+fall|dropped\s+from\s+a\s+height|velocity[- ]time\s+graph|displacement[- ]time|deceleration|retardation)\b/i, weight: 0.85 },
  { subject: 'Physics', unitNamePattern: /laws?\s+of\s+motion/i, pattern: /\b(?:coefficient\s+of\s+friction|static\s+friction|kinetic\s+friction|inclined\s+plane|pulley|string\s+tension|banking\s+of\s+road|centripetal|newton'?s?\s+(?:first|second|third)\s+law|impulse|pseudo\s+force|apparent\s+weight)\b/i, weight: 0.85 },
  { subject: 'Physics', unitNamePattern: /work.*energy|energy.*power/i, pattern: /\b(?:work[- ]energy|kinetic\s+energy|potential\s+energy|conservative\s+force|elastic\s+collision|inelastic\s+collision|coefficient\s+of\s+restitution|spring\s+constant|compressed\s+spring|power\s+delivered)\b/i, weight: 0.8 },
  { subject: 'Physics', unitNamePattern: /rotational/i, pattern: /\b(?:moment\s+of\s+inertia|radius\s+of\s+gyration|angular\s+momentum|angular\s+velocity|angular\s+acceleration|torque|rolling\s+without\s+slipping|pure\s+rolling|centre\s+of\s+mass|parallel\s+axis|perpendicular\s+axis|flywheel|rigid\s+body)\b/i, weight: 0.9 },
  { subject: 'Physics', unitNamePattern: /gravitation/i, pattern: /\b(?:gravitational|escape\s+velocity|orbital\s+velocity|satellite|geostationary|kepler|acceleration\s+due\s+to\s+gravity|planet\s+of\s+mass|earth'?s?\s+radius)\b/i, weight: 0.9 },
  { subject: 'Physics', unitNamePattern: /solids?\s+and\s+liquids?|properties\s+of\s+matter/i, pattern: /\b(?:young'?s?\s+modulus|bulk\s+modulus|shear\s+modulus|poisson'?s?\s+ratio|stress|strain|surface\s+tension|capillary\s+tube|excess\s+pressure|soap\s+bubble|viscosity|stokes|terminal\s+velocity|bernoulli|reynolds|archimedes|buoyant|thermal\s+conductivity|stefan|wien'?s?\s+displacement|newton'?s?\s+law\s+of\s+cooling|calorimeter|specific\s+heat|latent\s+heat|linear\s+expansion)\b/i, weight: 0.85 },
  { subject: 'Physics', unitNamePattern: /thermodynamics/i, pattern: /\b(?:carnot|heat\s+engine|refrigerator|isothermal|adiabatic|isobaric|isochoric|first\s+law\s+of\s+thermodynamics|second\s+law\s+of\s+thermodynamics|cyclic\s+process|efficiency\s+of\s+engine|internal\s+energy\s+of\s+gas|p[- ]v\s+diagram)\b/i, weight: 0.9 },
  { subject: 'Physics', unitNamePattern: /kinetic\s+theory/i, pattern: /\b(?:rms\s+(?:speed|velocity)|root\s+mean\s+square|mean\s+free\s+path|degrees?\s+of\s+freedom|equipartition|monoatomic|diatomic|polyatomic|ideal\s+gas\s+molecule|boltzmann\s+constant)\b/i, weight: 0.9 },
  { subject: 'Physics', unitNamePattern: /oscillations?|waves/i, pattern: /\b(?:simple\s+harmonic|\bSHM\b|pendulum|tuning\s+fork|resonance\s+tube|organ\s+pipe|standing\s+wave|stationary\s+wave|doppler\s+effect|beat\s+frequency|beats?\s+per\s+second|transverse\s+wave|longitudinal\s+wave|sound\s+wave|stretched\s+string|fundamental\s+frequency|overtone|harmonic\s+oscillator)\b/i, weight: 0.9 },
  { subject: 'Physics', unitNamePattern: /electrostatics/i, pattern: /\b(?:electric\s+potential|electric\s+field|electric\s+dipole|electric\s+flux|gauss'?s?\s+law|coulomb'?s?\s+law|capacitor|capacitance|dielectric|equipotential|point\s+charge|charge\s+enclosed|charged\s+sphere|parallel\s+plate)\b|\\varepsilon_?0/i, weight: 0.9 },
  { subject: 'Physics', unitNamePattern: /current\s+electricity/i, pattern: /\b(?:drift\s+velocity|ohm'?s?\s+law|resistivity|kirchhoff|wheatstone\s+bridge|metre\s+bridge|meter\s+bridge|potentiometer|internal\s+resistance|emf\s+of\s+cell|electric\s+bulb|filament|joul(?:e|e's)\s+heating|resistors?\s+in\s+(?:series|parallel)|shunt\s+resistance)\b/i, weight: 0.85 },
  { subject: 'Physics', unitNamePattern: /magnetic\s+effects?|magnetism/i, pattern: /\b(?:bar\s+magnet|magnetic\s+moment|magnetic\s+field|equatorial\s+line|axial\s+line|biot[- ]savart|ampere'?s?\s+law|solenoid|toroid|lorentz\s+force|cyclotron|crossed\s+electric.*magnetic|moving\s+coil\s+galvanometer|diamagnetic|paramagnetic|ferromagnetic|curie\s+temperature|hysteresis|earth'?s?\s+magnetism|angle\s+of\s+dip|magnetic\s+meridian|tesla)\b/i, weight: 0.9 },
  { subject: 'Physics', unitNamePattern: /electromagnetic\s+induction|alternating\s+current/i, pattern: /\b(?:faraday'?s?\s+law|lenz'?s?\s+law|induced\s+emf|motional\s+emf|self[- ]inductance|mutual\s+inductance|eddy\s+current|\bLCR\b|\bRLC\b|inductive\s+reactance|capacitive\s+reactance|impedance|power\s+factor|a\.?c\.?\s+source|alternating\s+current|transformer|choke\s+coil|quality\s+factor|resonant\s+frequency)\b/i, weight: 0.95 },
  { subject: 'Physics', unitNamePattern: /electromagnetic\s+waves/i, pattern: /\b(?:displacement\s+current|electromagnetic\s+wave|electromagnetic\s+spectrum|poynting\s+vector|maxwell'?s?\s+equation|radiation\s+pressure|microwaves|infrared|ultraviolet|x-?rays|gamma\s+rays)\b/i, weight: 0.85 },
  { subject: 'Physics', unitNamePattern: /optics/i, pattern: /\b(?:refractive\s+index|critical\s+angle|total\s+internal\s+reflection|snell'?s?\s+law|convex\s+lens|concave\s+lens|convex\s+mirror|concave\s+mirror|focal\s+length|prism|dispersion|rainbow|microscope|telescope|magnifying\s+power|young'?s?\s+double\s+slit|fringe\s+width|interference|diffraction|polaroid|polarisation|polarization|brewster|malus|optical\s+path|huygens)\b/i, weight: 0.95 },
  { subject: 'Physics', unitNamePattern: /dual\s+nature/i, pattern: /\b(?:photoelectric|work\s+function|stopping\s+potential|threshold\s+frequency|threshold\s+wavelength|de[- ]broglie|davisson[- ]germer|photocell|photon\s+energy|einstein'?s?\s+photoelectric)\b/i, weight: 0.95 },
  { subject: 'Physics', unitNamePattern: /atoms?\s+and\s+nuclei/i, pattern: /\b(?:rutherford|bohr'?s?\s+(?:model|orbit|radius)|hydrogen\s+atom|lyman|balmer|paschen|rydberg|radioactive|half[- ]life|decay\s+constant|alpha[- ]?particle|\\alpha-?particle|beta\s+decay|binding\s+energy|mass\s+defect|nuclear\s+fission|nuclear\s+fusion|nucleon|atomic\s+nucleus)\b/i, weight: 0.9 },
  { subject: 'Physics', unitNamePattern: /electronic\s+devices|semiconductor/i, pattern: /\b(?:semiconductor|p-?n\s+junction|diode|zener|rectifier|photodiode|solar\s+cell|light\s+emitting|transistor|logic\s+gate|\bNAND\b|\bNOR\b|\bXOR\b|\bAND\s+gate|\bOR\s+gate|\bNOT\s+gate|truth\s+table|depletion\s+layer|forward\s+bias|reverse\s+bias|n-?type|p-?type|doping)\b/i, weight: 0.95 },

  // CHEMISTRY
  { subject: 'Chemistry', unitNamePattern: /basic\s+concepts/i, pattern: /\b(?:molarity|molality|mole\s+fraction|stoichiometry|limiting\s+reagent|empirical\s+formula|molecular\s+formula|avogadro|percentage\s+composition|gram\s+equivalent|normality|ppm|by\s+weight.*density)\b/i, weight: 0.9 },
  { subject: 'Chemistry', unitNamePattern: /atomic\s+structure/i, pattern: /\b(?:balmer|lyman|paschen|brackett|pfund|rydberg|bohr'?s?\s+(?:orbit|model|radius)|quantum\s+number|principal\s+quantum|azimuthal|magnetic\s+quantum|spin\s+quantum|heisenberg\s+uncertainty|de[- ]broglie|schrodinger|radial\s+node|angular\s+node|pauli\s+exclusion|hund'?s?\s+rule|aufbau|photoelectric\s+effect)\b/i, weight: 0.95 },
  { subject: 'Chemistry', unitNamePattern: /chemical\s+bonding|molecular\s+structure/i, pattern: /\b(?:vsepr|hybridis|hybridiz|sp3d2|sp3d|sp2|sp3|molecular\s+orbital|bond\s+order|bond\s+angle|dipole\s+moment|paramagnetic|diamagnetic|fajan'?s?\s+rule|hydrogen\s+bond|sigma\s+bond|pi\s+bond|lone\s+pair|seesaw|t-?shaped|square\s+pyramidal|trigonal\s+bipyramidal|linear\s+geometry|isoelectronic)\b/i, weight: 0.9 },
  { subject: 'Chemistry', unitNamePattern: /thermodynamics/i, pattern: /\\Delta\s*[HGSU]\b|\b(?:enthalpy|entropy|gibbs|spontaneous|hess'?s?\s+law|heat\s+of\s+(?:combustion|formation|neutralisation|vaporisation)|calorimetry|kirchhoff'?s?\s+equation|isothermal\s+expansion|adiabatic\s+expansion|first\s+law\s+of\s+thermodynamics|bond\s+dissociation\s+energy)\b/i, weight: 0.95 },
  { subject: 'Chemistry', unitNamePattern: /^solutions$|solutions/i, pattern: /\b(?:raoult'?s?\s+law|colligative|vapour\s+pressure|vapor\s+pressure|elevation\s+in\s+boiling|depression\s+in\s+freezing|cryoscopic|ebullioscopic|osmotic\s+pressure|van'?t\s+hoff|henry'?s?\s+law|azeotrope|ideal\s+solution|isotonic)\b/i, weight: 0.95 },
  { subject: 'Chemistry', unitNamePattern: /equilibrium/i, pattern: /\b(?:equilibrium\s+constant|le[- ]chatelier|solubility\s+product|buffer\s+solution|henderson|common\s+ion|salt\s+hydrolysis|ostwald\s+dilution|conjugate\s+(?:acid|base)|bronsted|lewis\s+(?:acid|base)|dissociation\s+constant|degree\s+of\s+dissociation|\bpH\b|\bpOH\b|\bpK_?[abw]\b|\bK_?[pcsp]\b)\b|\\rightleftharpoons/i, weight: 0.9 },
  { subject: 'Chemistry', unitNamePattern: /redox|electrochemistry/i, pattern: /\b(?:nernst\s+equation|electrode\s+potential|standard\s+reduction|galvanic\s+cell|electrolytic\s+cell|kohlrausch|molar\s+conductance|equivalent\s+conductance|specific\s+conductance|faraday'?s?\s+law|fuel\s+cell|lead\s+storage|salt\s+bridge|oxidation\s+number|oxidation\s+state|disproportionation|oxidising\s+agent|reducing\s+agent|E\^\\circ|E\^0)\b/i, weight: 0.9 },
  { subject: 'Chemistry', unitNamePattern: /chemical\s+kinetics/i, pattern: /\b(?:rate\s+constant|rate\s+law|order\s+of\s+reaction|first[- ]order|second[- ]order|zero[- ]order|pseudo[- ]first|half[- ]life\s+period|arrhenius|activation\s+energy|pre-?exponential|collision\s+theory|molecularity)\b/i, weight: 0.95 },
  { subject: 'Chemistry', unitNamePattern: /classification\s+of\s+elements|periodicity/i, pattern: /\b(?:ionisation\s+enthalpy|ionization\s+enthalpy|ionisation\s+energy|ionization\s+energy|electron\s+gain\s+enthalpy|electron\s+affinity|electronegativity|atomic\s+radi(?:us|i)|ionic\s+radi(?:us|i)|diagonal\s+relationship|periodic\s+table|mendeleev|effective\s+nuclear\s+charge|slater)\b/i, weight: 0.95 },
  { subject: 'Chemistry', unitNamePattern: /p-?block/i, pattern: /\b(?:diborane|borax|boric\s+acid|silicate|silicone|allotropes?\s+of|white\s+phosphorus|red\s+phosphorus|phosphine|ammonia|ostwald\s+process|contact\s+process|oleum|ozone|interhalogen|xenon\s+fluoride|inert\s+pair|group\s+(?:13|14|15|16|17|18)|halogen|noble\s+gas|oxidising\s+power.*(?:PbO|SnO|SiO)|(?:HF|HCl|HBr|HI).*acid\s+strength|(?:NH|PH|AsH|SbH).*basic)\b/i, weight: 0.9 },
  { subject: 'Chemistry', unitNamePattern: /d-?\s*and\s*f-?block/i, pattern: /\b(?:transition\s+metal|transition\s+element|lanthanoid|lanthanide|actinoid|actinide|lanthanoid\s+contraction|potassium\s+permanganate|potassium\s+dichromate|KMnO_?4|K_?2Cr_?2O_?7|chromate|dichromate|mischmetal|spin[- ]only\s+magnetic\s+moment)\b/i, weight: 0.9 },
  { subject: 'Chemistry', unitNamePattern: /coordination\s+compounds/i, pattern: /\b(?:coordination\s+(?:number|compound|sphere|isomerism)|ligand|werner'?s?\s+theory|crystal\s+field|\bCFSE\b|spectrochemical\s+series|chelate|ambidentate|linkage\s+isomerism|geometrical\s+isomerism.*complex|metal\s+carbonyl|synergic\s+bonding|high[- ]spin|low[- ]spin|inner\s+orbital\s+complex|outer\s+orbital\s+complex)\b/i, weight: 0.95 },
  { subject: 'Chemistry', unitNamePattern: /purification|characterisation/i, pattern: /\b(?:lassaigne|kjeldahl|dumas\s+method|carius\s+method|fractional\s+distillation|steam\s+distillation|chromatography|sublimation|prussian\s+blue|sodium\s+fusion\s+extract|liebig)\b/i, weight: 0.95 },
  { subject: 'Chemistry', unitNamePattern: /basic\s+principles\s+of\s+organic/i, pattern: /\b(?:iupac\s+name|inductive\s+effect|mesomeric|hyperconjugation|electromeric|carbocation|carbanion|free\s+radical|electrophile|nucleophile|structural\s+isomer|stereoisomer|enantiomer|diastereomer|meso\s+compound|chiral|optical\s+activity|racemic|tautomerism|metamerism|cyclic\s+structures?\s+are\s+possible|homologous\s+series|aromaticity|huckel)\b/i, weight: 0.9 },
  { subject: 'Chemistry', unitNamePattern: /hydrocarbons/i, pattern: /\b(?:alkane|alkene|alkyne|cycloalkane|benzene|toluene|ozonolysis|markovnikov|anti-?markovnikov|peroxide\s+effect|kharasch|wurtz\s+reaction|kolbe'?s?\s+electrolysis|friedel[- ]crafts|birch\s+reduction|lindlar|newman\s+projection|staggered|eclipsed|conformation|dehydrohalogenation|saytzeff|zaitsev)\b/i, weight: 0.9 },
  { subject: 'Chemistry', unitNamePattern: /halogens/i, pattern: /\b(?:haloalkane|haloarene|alkyl\s+halide|aryl\s+halide|\bSN1\b|\bSN2\b|finkelstein|swarts|sandmeyer|wurtz[- ]fittig|fittig|grignard\s+reagent|chloroform|iodoform|freon|\bDDT\b|chlorobenzene|nucleophilic\s+substitution)\b/i, weight: 0.9 },
  { subject: 'Chemistry', unitNamePattern: /containing\s+oxygen/i, pattern: /\b(?:alcohol|phenol|ether|aldehyde|ketone|carboxylic\s+acid|ester|aldol|cannizzaro|reimer[- ]tiemann|kolbe'?s?\s+reaction|williamson\s+synthesis|lucas\s+test|victor\s+meyer|tollens|fehling|schiff'?s?\s+reagent|clemmensen|wolff[- ]kishner|rosenmund|stephen\s+reduction|etard|gattermann[- ]koch|hell[- ]volhard|hvz|esterification|acetal|ketal|picric\s+acid|cumene)\b/i, weight: 0.9 },
  { subject: 'Chemistry', unitNamePattern: /containing\s+nitrogen/i, pattern: /\b(?:amine|aniline|diazonium|gabriel\s+phthalimide|hoffmann\s+bromamide|carbylamine|hinsberg|azo\s+dye|coupling\s+reaction|nitrobenzene|cyanide|isocyanide|basicity\s+of\s+amines|mendius|schmidt\s+reaction|balz[- ]schiemann)\b/i, weight: 0.9 },
  { subject: 'Chemistry', unitNamePattern: /biomolecules/i, pattern: /\b(?:carbohydrate|monosaccharide|disaccharide|polysaccharide|glucose|fructose|sucrose|maltose|lactose|starch|cellulose|glycogen|anomer|mutarotation|amino\s+acid|zwitter\s*ion|isoelectric\s+point|peptide\s+bond|protein|denaturation|enzyme|vitamin|nucleic\s+acid|\bDNA\b|\bRNA\b|nucleotide|nucleoside|glycosidic)\b/i, weight: 0.95 },

  // MATHEMATICS (ordered carefully so Calculus beats Trig when both appear)
  { subject: 'Mathematics', unitNamePattern: /sets.*relations|relations.*functions/i, pattern: /\b(?:reflexive|symmetric\s+relation|transitive|equivalence\s+relation|one[- ]one|injective|onto|surjective|bijective|domain\s+of\s+the\s+function|range\s+of\s+the\s+function|inverse\s+function|power\s+set|cartesian\s+product|venn\s+diagram|composition\s+of\s+functions)\b|\(f\s*\\circ\s*g\)|\(g\s*\\circ\s*f\)/i, weight: 0.9 },
  { subject: 'Mathematics', unitNamePattern: /complex\s+numbers|quadratic/i, pattern: /\b(?:complex\s+number|argand|imaginary\s+part|real\s+part|cube\s+root\s+of\s+unity|de\s+moivre|conjugate\s+of\s+z|quadratic\s+equation|discriminant|roots?\s+of\s+the\s+(?:quadratic|equation)|sum\s+of\s+roots|product\s+of\s+roots|common\s+root|number\s+of\s+(?:real|integer|integral)\s+solutions?|logarithmic\s+(?:equation|inequality))\b|\\bar\{z\}|\bRe\(z\)|\bIm\(z\)|\\?log_\{?[^}\s]+\}?.*(?:\\ge|\\le|>=|<=|>|<)/i, weight: 0.9 },
  { subject: 'Mathematics', unitNamePattern: /matrices|determinants/i, pattern: /\b(?:matrix|matrices|determinant|adjoint|adj\(|singular\s+matrix|non-?singular|skew[- ]symmetric|orthogonal\s+matrix|idempotent|nilpotent|transpose|cramer'?s?\s+rule|system\s+of\s+linear\s+equations|non-?trivial\s+solution|cofactor|trace\s+of)\b|\\begin\{[pbvBV]matrix\}|\\det\b/i, weight: 0.95 },
  { subject: 'Mathematics', unitNamePattern: /permutations?\s+and\s+combinations?/i, pattern: /\b(?:permutation|combination|number\s+of\s+ways|arranged\s+in\s+a\s+row|circular\s+table|committee|derangement|dictionary\s+order|rank\s+of\s+the\s+word|digits?\s+can\s+be\s+formed|handshake|diagonals?\s+of\s+a\s+polygon)\b|\^n[CP]_r|\\binom/i, weight: 0.9 },
  { subject: 'Mathematics', unitNamePattern: /binomial\s+theorem/i, pattern: /\b(?:binomial\s+(?:expansion|theorem|coefficient)|term\s+independent\s+of|middle\s+term\s+in\s+the\s+expansion|coefficient\s+of\s+x\^|remainder\s+(?:is|when).*divided\s+by|divided\s+by.*remainder)\b/i, weight: 0.95 },
  { subject: 'Mathematics', unitNamePattern: /sequence\s+and\s+series/i, pattern: /\b(?:arithmetic\s+progression|geometric\s+progression|harmonic\s+progression|\bA\.?P\.?\b|\bG\.?P\.?\b|\bH\.?P\.?\b|\bA\.?M\.?\b|\bG\.?M\.?\b|sum\s+to\s+infinity|sum\s+of\s+(?:first\s+)?n\s+terms|n\^?\{?th\}?\s+term|telescoping\s+series)\b|\\sum_/i, weight: 0.9 },
  { subject: 'Mathematics', unitNamePattern: /limit.*continuity|differentiability/i, pattern: /\\lim_|\b(?:limit\s+as|continuous\s+at|discontinuous|differentiable\s+at|non-?differentiable|derivative\s+of|rolle'?s?\s+theorem|lagrange'?s?\s+mean\s+value|l'?hopital|local\s+maxima|local\s+minima|point\s+of\s+inflection|strictly\s+increasing|strictly\s+decreasing|monotonically|rate\s+of\s+change|tangent\s+and\s+normal\s+to\s+the\s+curve|subtangent)\b|f'\(x\)|f''\(x\)|\\frac\{d\^?2?y?\}\{dx\^?2?\}/i, weight: 1.0 },
  { subject: 'Mathematics', unitNamePattern: /integral\s+calcul[au]s/i, pattern: /\\int\b|\\int_|\b(?:integral\s+of|integration|antiderivative|definite\s+integral|indefinite\s+integral|area\s+bounded\s+by|area\s+enclosed\s+by|area\s+of\s+the\s+region|leibnitz'?s?\s+rule|limit\s+of\s+a\s+sum)\b/i, weight: 1.05 },
  { subject: 'Mathematics', unitNamePattern: /diff(?:e)?rential\s+equations/i, pattern: /\b(?:differential\s+equation|order\s+and\s+degree|integrating\s+factor|homogeneous\s+differential|variable\s+separable|orthogonal\s+trajectory|general\s+solution\s+of.*dy|particular\s+solution.*dy)\b/i, weight: 1.05 },
  { subject: 'Mathematics', unitNamePattern: /co-?ordinate\s+geometry/i, pattern: /\b(?:straight\s+line|point\s+of\s+intersection\s+of\s+the\s+lines|slope\s+of\s+the\s+line|pair\s+of\s+straight\s+lines|circle\s+passing\s+through|radical\s+axis|common\s+chord|director\s+circle|parabola|ellipse|hyperbola|latus\s+rectum|directrix|eccentricity|foci\s+of|focus\s+of|asymptote|conic\s+section|locus\s+of|centroid|orthocentre|circumcentre|incentre|section\s+formula|collinear\s+points)\b/i, weight: 0.95 },
  { subject: 'Mathematics', unitNamePattern: /three\s+dimensional|3d/i, pattern: /\b(?:direction\s+cosines|direction\s+ratios|skew\s+lines|shortest\s+distance\s+between\s+the\s+lines|equation\s+of\s+the\s+plane|foot\s+of\s+the\s+perpendicular.*plane|image\s+of\s+the\s+point.*plane|line\s+of\s+intersection\s+of\s+two\s+planes|coplanar\s+lines|angle\s+between\s+the\s+line\s+and\s+the\s+plane)\b/i, weight: 0.95 },
  { subject: 'Mathematics', unitNamePattern: /vector\s+algebra/i, pattern: /\\vec\{|\\overrightarrow\{|\\hat\{[ijk]\}|\b(?:unit\s+vector|position\s+vector|scalar\s+triple\s+product|vector\s+triple\s+product|dot\s+product|cross\s+product|coplanar\s+vectors|projection\s+of\s+(?:the\s+)?vector|parallelepiped|tetrahedron\s+volume)\b/i, weight: 0.95 },
  { subject: 'Mathematics', unitNamePattern: /statistics\s+and\s+probability|probability/i, pattern: /\b(?:probability|two\s+events|mutually\s+exclusive|independent\s+events|conditional\s+probability|bayes'?s?\s+theorem|random\s+variable|binomial\s+distribution|unbiased\s+(?:die|dice|coin)|pack\s+of\s+52\s+cards|mean\s+and\s+variance|standard\s+deviation|mean\s+deviation|coefficient\s+of\s+variation)\b|P\([A-Z]\s*\\(?:cup|cap)\s*[A-Z]\)|P\([A-Z]\s*\|\s*[A-Z]\)/i, weight: 1.0 },
  { subject: 'Mathematics', unitNamePattern: /trigonometry/i, pattern: /\\(?:sin|cos|tan|cot|sec|csc)\^\{?-1\}?|\b(?:trigonometric\s+equation|general\s+solution\s+of.*(?:sin|cos|tan)|angle\s+of\s+elevation|angle\s+of\s+depression|height\s+of\s+the\s+tower|inverse\s+trigonometric|principal\s+value\s+branch|arcsin|arccos|arctan)\b/i, weight: 0.9 },
];

function tokenize(text: string): string[] {
  // Strip LaTeX wrapper macros so words inside \text{...} tokenize cleanly
  const cleaned = text
    .replace(/\\(?:text|mathrm|operatorname|mathbf)\{([^}]*)\}/g, ' $1 ')
    .replace(/\\[a-zA-Z]+/g, ' ');
  return (cleaned.toLowerCase().match(/[a-z][a-z0-9-]{2,}/g) || []).filter((t) => !STOPWORDS.has(t));
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function normalizeSubject(raw: string): SubjectName | null {
  const s = String(raw || '').trim().toLowerCase();
  if (!s) return null;
  if (s === 'physics' || s === 'phy' || s === 'phys') return 'Physics';
  if (
    s === 'chemistry' ||
    s === 'chem' ||
    s === 'organic chemistry' ||
    s === 'inorganic chemistry' ||
    s === 'physical chemistry'
  ) {
    return 'Chemistry';
  }
  if (s === 'mathematics' || s === 'maths' || s === 'math' || s === 'mat') return 'Mathematics';
  return null;
}

export interface ClassifiedQuestionResult {
  subject: SubjectName;
  unit: string;
  subjectChanged: boolean;
}

export function classifyQuestionsWithSubject(
  questions: Array<{
    subject: string;
    question: string;
    option_1: string;
    option_2: string;
    option_3: string;
    option_4: string;
  }>,
  syllabusUnits: SyllabusUnit[]
): ClassifiedQuestionResult[] {
  const bySubject: Record<string, SyllabusUnit[]> = { Physics: [], Chemistry: [], Mathematics: [] };
  for (const u of syllabusUnits) {
    if (bySubject[u.subject]) bySubject[u.subject].push(u);
  }

  // Precompute TF-IDF unit vectors + whole-word keyword regexes per subject
  const unitIndex = new Map<
    SubjectName,
    {
      units: SyllabusUnit[];
      idf: Map<string, number>;
      vectors: Array<{ weights: Map<string, number>; norm: number; kwRegexes: RegExp[] }>;
    }
  >();

  for (const sub of SUBJECTS) {
    const units = bySubject[sub];
    if (!units.length) continue;
    const df = new Map<string, number>();
    const docTokens = units.map((u) => {
      // Weight unit title words 2x so exact chapter title terms carry stronger signal
      const titleToks = tokenize(u.unit_name);
      const kwToks = tokenize((u.keywords || []).join(' '));
      const toks = [...titleToks, ...titleToks, ...kwToks];
      for (const uniqueTok of new Set(toks)) {
        df.set(uniqueTok, (df.get(uniqueTok) || 0) + 1);
      }
      return toks;
    });
    const idf = new Map<string, number>();
    for (const [tok, count] of df.entries()) {
      idf.set(tok, Math.log((units.length + 1) / (count + 1)) + 1);
    }
    const vectors = docTokens.map((toks, idx) => {
      const tf = new Map<string, number>();
      for (const t of toks) tf.set(t, (tf.get(t) || 0) + 1);
      const weights = new Map<string, number>();
      let normSq = 0;
      for (const [t, c] of tf.entries()) {
        const w = c * (idf.get(t) || 1);
        weights.set(t, w);
        normSq += w * w;
      }
      const uniqueKws = Array.from(
        new Set((units[idx].keywords || []).filter((k) => k.length >= 4 && !STOPWORDS.has(k)))
      );
      return {
        weights,
        norm: Math.sqrt(normSq) || 1,
        kwRegexes: uniqueKws.map((k) => new RegExp(`\\b${escapeRegExp(k)}\\b`, 'i')),
      };
    });
    unitIndex.set(sub, { units, idf, vectors });
  }

  const scoreSubject = (
    sub: SubjectName,
    mappingBlob: string,
    toks: string[]
  ): { unitName: string; bestScore: number; hadDomainBoost: boolean } => {
    const entry = unitIndex.get(sub);
    if (!entry || entry.units.length === 0) {
      return { unitName: 'Unmapped', bestScore: 0, hadDomainBoost: false };
    }

    for (const del of DELETED_CHAPTER_RULES) {
      if (del.subject !== sub) continue;
      if (del.questionPattern.test(mappingBlob)) {
        const matchingUnit = entry.units.find((u) => del.unitNamePattern.test(u.unit_name));
        return { unitName: matchingUnit ? matchingUnit.unit_name : 'Unmapped', bestScore: 1.0, hadDomainBoost: true };
      }
    }

    const tf = new Map<string, number>();
    for (const t of toks) {
      if (entry.idf.has(t)) tf.set(t, (tf.get(t) || 0) + 1);
    }
    let qNormSq = 0;
    const qWeights = new Map<string, number>();
    for (const [t, c] of tf.entries()) {
      const w = c * (entry.idf.get(t) || 1);
      qWeights.set(t, w);
      qNormSq += w * w;
    }
    const qNorm = Math.sqrt(qNormSq) || 1;

    const domainBoosts = new Array<number>(entry.units.length).fill(0);
    for (const rule of DOMAIN_SIGNAL_RULES) {
      if (rule.subject !== sub) continue;
      if (!rule.pattern.test(mappingBlob)) continue;
      for (let uIdx = 0; uIdx < entry.units.length; uIdx++) {
        if (rule.unitNamePattern.test(entry.units[uIdx].unit_name)) {
          domainBoosts[uIdx] = Math.max(domainBoosts[uIdx], rule.weight);
        }
      }
    }

    let bestIdx = -1;
    let bestScore = 0;
    let bestKwHits = 0;
    for (let uIdx = 0; uIdx < entry.vectors.length; uIdx++) {
      const uv = entry.vectors[uIdx];
      let dot = 0;
      for (const [t, qw] of qWeights.entries()) {
        const uw = uv.weights.get(t);
        if (uw) dot += qw * uw;
      }
      const cosine = dot / (qNorm * uv.norm);
      let kwHits = 0;
      for (const kwRe of uv.kwRegexes) {
        if (kwRe.test(mappingBlob)) {
          kwHits += 1;
          if (kwHits >= 5) break;
        }
      }
      const score = cosine + 0.06 * kwHits + domainBoosts[uIdx];
      if (score > bestScore) {
        bestScore = score;
        bestIdx = uIdx;
        bestKwHits = kwHits;
      }
    }

    const hadDomainBoost = bestIdx >= 0 && domainBoosts[bestIdx] > 0;
    const minThreshold = hadDomainBoost || bestKwHits >= 2 ? 0.12 : 0.18;
    const unitName = bestIdx >= 0 && bestScore >= minThreshold ? entry.units[bestIdx].unit_name : 'Unmapped';
    return { unitName, bestScore, hadDomainBoost };
  };

  return questions.map((q) => {
    const rawBlob = `${q.question} ${q.option_1} ${q.option_2} ${q.option_3} ${q.option_4}`;
    const mappingBlob = rawBlob
      .replace(
        /\bintegral\s+(solutions?|values?|roots?|multiples?|parts?|numbers?|points?|pairs?|coordinates?|powers?|exponents?|coefficients?|terms?)\b/gi,
        'integer $1'
      )
      .replace(/\b(positive|negative|non[- ]?negative|non[- ]?zero)\s+integral\b/gi, '$1 integer');

    const toks = tokenize(mappingBlob);
    const taggedSub = normalizeSubject(q.subject);

    const resultsBySub = SUBJECTS.map((sub) => ({
      sub,
      ...scoreSubject(sub, mappingBlob, toks),
    }));

    if (!taggedSub) {
      resultsBySub.sort((a, b) => b.bestScore - a.bestScore);
      const top = resultsBySub[0];
      return {
        subject: top.sub,
        unit: top.unitName,
        subjectChanged: true,
      };
    }

    const currentRes = resultsBySub.find((r) => r.sub === taggedSub)!;
    const others = resultsBySub.filter((r) => r.sub !== taggedSub).sort((a, b) => b.bestScore - a.bestScore);
    const topOther = others[0];

    const strongDomainOverride =
      topOther &&
      topOther.hadDomainBoost &&
      !currentRes.hadDomainBoost &&
      topOther.bestScore >= 0.55 &&
      topOther.bestScore > currentRes.bestScore + 0.25;

    const strongScoreOverride =
      topOther &&
      topOther.bestScore >= 0.75 &&
      topOther.bestScore > currentRes.bestScore * 1.8 + 0.2;

    if (strongDomainOverride || strongScoreOverride) {
      return {
        subject: topOther.sub,
        unit: topOther.unitName,
        subjectChanged: true,
      };
    }

    return {
      subject: taggedSub,
      unit: currentRes.unitName,
      subjectChanged: false,
    };
  });
}

export function mapQuestionsToUnits(
  questions: Array<{
    subject: string;
    question: string;
    option_1: string;
    option_2: string;
    option_3: string;
    option_4: string;
  }>,
  syllabusUnits: SyllabusUnit[]
): string[] {
  return classifyQuestionsWithSubject(questions, syllabusUnits).map((r) => r.unit);
}

export function estimateDifficulty(questionText: string, options: string[]): 'Easy' | 'Medium' | 'Hard' {
  const blob = `${questionText} ${options.join(' ')}`.toLowerCase();
  const words = (questionText.match(/\S+/g) || []).length;
  let score = 0;
  if (words >= 45) score += 2;
  else if (words >= 25) score += 1;

  const hardMarkers = [
    '∫', '∑', '∏', '\\int', '\\sum', '\\begin{', 'differential', 'matrix', 'matrices', 'determinant',
    'statement', 'both', 'equilibrium', 'thermodynamic', 'electrostatic',
    'magnetic', 'hybrid', 'isomer', 'locus', 'ellipse', 'hyperbola',
  ];
  const medMarkers = ['/', '\\frac', '\\sqrt', '√', '²', '³', '⁻', 'sin', 'cos', 'tan', 'log', 'ln', 'lim', 'mol', 'ph'];

  const hardHits = hardMarkers.filter((m) => blob.includes(m)).length;
  const medHits = medMarkers.filter((m) => blob.includes(m)).length;
  score += Math.min(hardHits, 3);
  if (medHits >= 2) score += 1;
  if (blob.includes('[image:')) score += 1;

  if (score <= 1) return 'Easy';
  if (score <= 3) return 'Medium';
  return 'Hard';
}

export function isValidMcq(row: {
  correct_answer?: string;
  option_1?: string;
  option_2?: string;
  option_3?: string;
  option_4?: string;
}): boolean {
  const ans = String(row.correct_answer || '').trim();
  if (!['1', '2', '3', '4'].includes(ans)) return false;
  return Boolean(
    String(row.option_1 || '').trim() &&
      String(row.option_2 || '').trim() &&
      String(row.option_3 || '').trim() &&
      String(row.option_4 || '').trim()
  );
}
