export type TemplateFontFamily =
  | "Cinzel Decorative"
  | "Cinzel"
  | "Cormorant Garamond"
  | "Playfair Display"
  | "Merriweather"
  | "Lora"
  | "EB Garamond"
  | "PT Serif"
  | "Crimson Text"
  | "Great Vibes"
  | "Allura"
  | "Pinyon Script"
  | "Alex Brush"
  | "Tangerine"
  | "Dancing Script"
  | "Montserrat"
  | "Poppins"
  | "Roboto"
  | "Open Sans"
  | "Libre Baskerville"
  | "Helvetica"
  | "TimesRoman"
  | "Courier"
  | "Custom";

export type CertificateElementType =
  | "text"
  | "placeholder"
  | "qr_code"
  | "divider"
  | "image"
  | "pill"
  | "banner"
  | "ribbon"
  | "medal"
  | "seal"
  | "marks_table";

export interface CertificateTemplateElement {
  id: string;
  type: CertificateElementType;
  label: string;
  content: string;
  xMm: number;
  yMm: number;
  widthMm: number;
  heightMm: number;
  fontFamily: TemplateFontFamily;
  fontSizePt: number;
  fontWeight: "normal" | "bold";
  fontStyle?: "normal" | "italic" | undefined;
  colorHex: string;
  backgroundColorHex?: string | undefined;
  borderColorHex?: string | undefined;
  align: "left" | "center" | "right";
  zIndex?: number | undefined;
  locked?: boolean | undefined;
  visible?: boolean | undefined;
  rotationDeg?: number | undefined;
  opacity?: number | undefined;
  borderRadiusPx?: number | undefined;
  imageFit?: "contain" | "cover" | "fill" | undefined;
  imageZoom?: number | undefined;
  showImageBorder?: boolean | undefined;
  imagePositionX?: number | undefined;
  imagePositionY?: number | undefined;
}

export type CertificatePresetKey =
  | "classic_study_centre"
  | "sbci_completion"
  | "sbci_navy_gold"
  | "royal_academic"
  | "imperial_burgundy"
  | "emerald_luxury"
  | "corporate_slate"
  | "obsidian_gold"
  | "classic_academic"
  | "modern_minimal"
  | "custom";

export interface CertificateTemplateRecord {
  id: string;
  documentType?: "certificate" | "marksheet";
  name: string;
  presetKey?: CertificatePresetKey | undefined;
  orientation: "landscape" | "portrait";
  widthMm: number;
  heightMm: number;
  backgroundColorHex: string;
  borderColorHex: string;
  accentColorHex?: string | undefined;
  secondaryColorHex?: string | undefined;
  showDoubleGoldBorder?: boolean | undefined;
  showPageBorder?: boolean | undefined;
  showCornerDecorations?: boolean | undefined;
  showGuillocheBg?: boolean | undefined;
  showSealWatermark?: boolean | undefined;
  watermarkText: string;
  watermarkOpacity?: number | undefined;
  marginTopMm?: number | undefined;
  marginRightMm?: number | undefined;
  marginBottomMm?: number | undefined;
  marginLeftMm?: number | undefined;
  paddingMm?: number | undefined;
  elements: CertificateTemplateElement[];
  status: "draft" | "published" | "archived";
  deletedAt?: string | undefined;
  version: number;
  updatedBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface ActiveCertificateTemplate {
  templateId: string;
  version: number;
}

export interface MarksheetColumnConfig {
  key: string;
  label: string;
  widthPercent: number;
  align: "left" | "center" | "right";
}

export interface MarksheetTemplateRecord {
  id: string;
  name: string;
  orientation: "portrait" | "landscape";
  headerTitle: string;
  footerNote: string;
  watermarkText: string;
  design?: string | undefined;
  elements?: CertificateTemplateElement[] | undefined;
  accent?: string | undefined;
  paper?: string | undefined;
  font?: string | undefined;
  rowSpacing?: number | undefined;
  deletedAt?: string | undefined;
  columns: MarksheetColumnConfig[];
  status: "draft" | "published" | "archived";
  version: number;
  updatedBy: string;
  createdAt: string;
  updatedAt: string;
}
