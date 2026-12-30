export type AnalysisMode = 'preventivo' | 'diagnostica' | 'pro_scan';

export type TradeCategory = 'Idraulica' | 'Elettricità' | 'Muratura' | 'Manutenzione';

export type UrgencyLevel = 'Bassa' | 'Media' | 'Alta' | 'Critica';

export type PreferredSupplier =
  | 'Leroy Merlin'
  | 'Tecnomat'
  | 'Bricocenter'
  | 'Obi'
  | 'Würth'
  | 'Personalizzato';

export type FiscalRegime = 'ordinario_22' | 'agevolato_10' | 'forfettario_0';

export type QuoteStatus = 'in_attesa' | 'approvato' | 'completato';

export type UserProfileType = 'privato' | 'professionista';

export type MepMarkerType =
  | 'scatoletta'
  | 'punto_acqua'
  | 'pilastro'
  | 'termosifone'
  | 'quadro_elettrico';

export interface FloorPlanMepPoint {
  id: string;
  type: MepMarkerType;
  label: string;
  wallId?: 'A' | 'B' | 'C' | 'D';
  positionPct?: number;
}

export interface FloorPlanRoomSummary {
  name: string;
  areaMq: number;
  perimeterMl?: number;
  ceilingHeightMeters?: number;
  notes?: string;
}

export type SurfaceCalcType = 'pittura_rasatura' | 'piastrelle' | 'cavi_tubi';

export interface SurfaceCalcResult {
  type: SurfaceCalcType;
  netAmount: number;
  wasteAmount: number;
  totalWithWaste: number;
  unit: 'mq' | 'ml';
  estimatedContainersLabel: string;
  aiDescriptionSnippet: string;
}

export interface MaterialItem {
  id: string;
  nome: string;
  quantita: number;
  unita: string;
  prezzoUnitario: number;
}

export interface DiagnosticReport {
  causaProbabile: string;
  livelloUrgenza: UrgencyLevel;
  sicurezza: string;
  verificheConsigliate: string[];
}

export type ScanInterventionId =
  | 'tinteggiatura'
  | 'bagno'
  | 'elettrico'
  | 'pavimenti'
  | 'altro_vocale';

export interface FloorPlanOpening {
  type: 'door' | 'window';
  positionPct: number; // 15..85 along wall
  widthMeters: number;
}

export interface FloorPlanWall {
  id: 'A' | 'B' | 'C' | 'D';
  label: string;
  lengthMeters: number;
  heightMeters: number;
  openings: FloorPlanOpening[];
}

export interface FloorPlanAmbiguity {
  wallId: 'A' | 'B' | 'C' | 'D';
  sectorLabel: string;
  question: string;
  options: string[];
  resolved?: boolean;
}

export interface FloorPlan2D {
  roomName: string;
  walls: FloorPlanWall[];
  areaMq: number;
  perimeterMl: number;
  wallSurfaceMq: number;
  ceilingHeightMeters: number;
  notes?: string;
  ambiguitaSettore?: FloorPlanAmbiguity;
  mepPoints?: FloorPlanMepPoint[];
  rooms?: FloorPlanRoomSummary[];
}

export interface Scan360CapturedFrame {
  sectorIndex: number;
  angleDeg: number;
  compassLabel: string;
  dataUrl: string;
  base64: string;
  roomName?: string;
  seqIndex?: number;
}

export interface ScanRoomCapture {
  id: string;
  name: string;
  frames: Scan360CapturedFrame[];
}

export interface QuoteRecord {
  id: string;
  numeroPreventivo: string;
  mode: AnalysisMode;
  status?: QuoteStatus;
  categoria: TradeCategory;
  titolo: string;
  clienteNome: string;
  clienteIndirizzo: string;
  descrizioneOriginale: string;
  fotoUrls: string[];
  materiali: MaterialItem[];
  oreManodopera: number;
  tariffaOraria: number;
  ricaricoPercentuale: number;
  scontoPercentuale?: number;
  aliquotaIva: number; // 0, 10, or 22
  fornitorePreferito?: PreferredSupplier;
  noteTecniche: string;
  diagnosi?: DiagnosticReport;
  planimetria?: FloorPlan2D;
  tipoIntervento?: ScanInterventionId;
  garanziaMesi?: number;
  passaportoEmessoIl?: string;
  firmaDataUrl?: string;
  firmaClienteNome?: string;
  firmatoIl?: string;
  creatoIl: string;
  aggiornatoIl: string;
}

export interface QuoteTotals {
  subtotaleMateriali: number;
  importoRicarico: number;
  materialiConRicarico: number;
  subtotaleManodopera: number;
  imponibileLordo: number;
  importoSconto: number;
  imponibile: number;
  importoIva: number;
  totaleFinale: number;
}

export interface AppUsageState {
  freeQuotesGenerated: number;
  proScanTrialsUsed: number;
  scan360Used?: number;
  privateSingleScanCredits?: number;
  pdfsExportedCount?: number;
  isPro: boolean;
  userType?: UserProfileType;
  onboardingCompleted: boolean;
  companyName: string;
  companyVat: string;
  companyAddress: string;
  companyPhone: string;
  companyIban: string;
  companyLogoDataUrl?: string;
  companySignatureDataUrl?: string;
  defaultCategory: TradeCategory;
  defaultHourlyRate: number;
  emergencyHourlyRate: number;
  defaultMarkupPct: number;
  maxDiscountPct: number;
  fiscalRegime: FiscalRegime;
  preferredSupplier: PreferredSupplier;
  customSupplierName: string;
  customSupplierUrlTemplate: string;
  stripePaymentLink: string;
}

export interface AnalyzeRequestPayload {
  mode: 'preventivo' | 'diagnostica';
  categoria: TradeCategory;
  descrizione: string;
  ricaricoPercentuale: number;
  tariffaOraria: number;
  fornitorePreferito?: PreferredSupplier;
  clienteNome?: string;
  clienteIndirizzo?: string;
  tipoIntervento?: ScanInterventionId;
  includeFloorPlan?: boolean;
  isScan360?: boolean;
  userType?: UserProfileType;
  rooms?: Array<{ name: string; frameCount: number }>;
  images: Array<{
    mimeType: string;
    dataBase64: string;
    angleDeg?: number;
    compassLabel?: string;
    roomName?: string;
  }>;
}

export interface AnalyzeResponsePayload {
  titolo: string;
  categoria: TradeCategory;
  materiali: Array<{
    nome: string;
    quantita: number;
    unita: string;
    prezzoUnitario: number;
  }>;
  oreManodopera: number;
  tariffaOrariaSuggerita: number;
  noteTecniche: string;
  diagnosi?: DiagnosticReport;
  planimetria?: FloorPlan2D;
}

export interface ArHighlightBox {
  id?: string;
  label: string;
  tone?: 'amber' | 'emerald';
  xPct: number;
  yPct: number;
  widthPct: number;
  heightPct: number;
}

export interface TechnicalFollowUpQuestion {
  question: string;
  options: string[];
}

export type ScanVisibilityStatus = 'clear' | 'dark' | 'blurry' | 'unclear' | 'covered';

export type SpatialAnchorType =
  | 'scatoletta'
  | 'punto_acqua'
  | 'porta'
  | 'finestra'
  | 'pilastro'
  | 'termosifone'
  | 'quadro_elettrico'
  | 'altro';

export interface SpatialDetectedObject {
  type: SpatialAnchorType;
  label: string;
  xPct: number;
  yPct: number;
  isMirrorReflection?: boolean;
}

export interface SpatialAnchor {
  id: string;
  type: SpatialAnchorType;
  label: string;
  roomName: string;
  headingDeg: number;
  pitchDeg: number;
  firstSeenAt: number;
  lastSeenAt: number;
  hits: number;
}

export type ArItemCategory = 'elettrico' | 'idraulico' | 'struttura' | 'sanitario';

/** Normalized Gemini bounding box [ymin, xmin, ymax, xmax] in range 0..1000 */
export type Box2D = [number, number, number, number];

export interface DetectedArItem {
  id: string;
  label: string;
  category: ArItemCategory;
  box_2d: Box2D;
  confidence: number;
  technical_spec: string;
}

export interface ScannedElementRecord {
  key: string; // `${normalizedRoom}::${normalizedLabel}`
  id: string;
  roomName: string;
  label: string;
  category: ArItemCategory;
  box_2d: Box2D;
  confidence: number;
  technical_spec: string;
  firstSeenAt: number;
  lastSeenAt: number;
  hits: number;
  isCritical?: boolean;
}

export interface ProScanStepRequest {
  transcript: string;
  audioBase64?: string;
  audioMimeType?: string;
  mode?: 'voice_step' | 'inspect_tap' | 'spatial_probe';
  tapPoint?: {
    xPct: number;
    yPct: number;
  };
  currentRoomName?: string;
  currentHeadingDeg?: number;
  knownObjectsSummary?: string;
  categoria: TradeCategory;
  fornitorePreferito: PreferredSupplier;
  tariffaOraria: number;
  ricaricoPercentuale: number;
  imageBase64?: string;
  imageMimeType?: string;
  existingItemNames?: string[];
  conversationHistory?: string[];
}

export interface ProScanStepResponse {
  visibilityStatus?: ScanVisibilityStatus;
  detectedElement?: string;
  transcribedUserText?: string;
  spokenReply: string;
  assistant_feedback?: string;
  is_mirror_reflection?: boolean;
  detected_items?: DetectedArItem[];
  arBox?: ArHighlightBox;
  followUpQuestions?: TechnicalFollowUpQuestion[];
  readyToQuote?: boolean;
  spatialDetections?: SpatialDetectedObject[];
  addedItems: Array<{
    nome: string;
    quantita: number;
    unita: string;
    prezzoUnitario: number;
    oreManodopera: number;
  }>;
}
