export interface PoLineItem {
  item: string;
  spec: string;
  colour: string;
  hsn: string;
  qty: number;
  unit: string;
  rate: number;
  amount: number;
  costingLineKey?: string;
  costingLineLabel?: string;
}

export interface PoTemplate {
  id: string;
  group: 'Fabric' | 'Trims' | 'Packing' | 'Job Work';
  name: string;
  shortDesc: string;
  department: string;
  category: string;
  defaultTaxPct: number;
  defaultTerms: string;
  items: PoLineItem[];
}

export const PO_UNITS = ['kg', 'm', 'pcs', 'cones', 'rolls', 'gross', 'sets', 'cartons', 'packs'] as const;

export const PO_TEMPLATES: PoTemplate[] = [
  // ================= FABRIC TEMPLATES =================
  {
    id: 'fab-single-jersey',
    group: 'Fabric',
    name: 'Single Jersey Fabric',
    shortDesc: 'Combed / Organic cotton SJ with GSM, Dia & shade specs',
    department: 'Fabric',
    category: 'Raw Fabric',
    defaultTaxPct: 5,
    defaultTerms:
      '1. Tolerance: ±3% on ordered weight & ±5% on GSM.\n2. Fabric must pass 4-point inspection, shrinkage <4%, and colour fastness Grade 4.\n3. Supply roll-wise packing list with lot number, shade band, gross & net weight.\n4. Rejected/shade-mismatch rolls will be returned at supplier cost.',
    items: [
      { item: '100% Organic Combed Cotton Single Jersey (Bio-Wash)', spec: '180 GSM · 185 cm Open Width · 30s', colour: 'DTM / As per Lab Dip', hsn: '6006', qty: 0, unit: 'kg', rate: 0, amount: 0 },
      { item: 'Matching 2x1 Rib Neckband (97% Cotton / 3% Lycra)', spec: '210 GSM · 120 cm Tubular', colour: 'Match Body Shade', hsn: '6006', qty: 0, unit: 'kg', rate: 0, amount: 0 },
    ],
  },
  {
    id: 'fab-pique',
    group: 'Fabric',
    name: 'Pique / Polo Fabric',
    shortDesc: 'Honeycomb pique body with flat-knit collars & cuffs',
    department: 'Fabric',
    category: 'Raw Fabric',
    defaultTaxPct: 5,
    defaultTerms:
      '1. Maintain consistent pique texture and width across all dye lots.\n2. Collar and cuff tipping colours must match approved buyer swatch.\n3. Pre-shrunk compacted finish required; spiral/twisting <3%.',
    items: [
      { item: 'Cotton Elastane Pique (95% Cotton / 5% Lycra)', spec: '220 GSM · 180 cm Open Width', colour: 'As per Approved Lab Dip', hsn: '6006', qty: 0, unit: 'kg', rate: 0, amount: 0 },
      { item: 'Flat Knit Polo Collar (Matching Tipping)', spec: 'Custom Size Breakdown', colour: 'Match Body Shade', hsn: '6006', qty: 0, unit: 'pcs', rate: 0, amount: 0 },
      { item: 'Flat Knit Sleeve Cuff', spec: 'Custom Size Breakdown', colour: 'Match Body Shade', hsn: '6006', qty: 0, unit: 'pcs', rate: 0, amount: 0 },
    ],
  },
  {
    id: 'fab-fleece-terry',
    group: 'Fabric',
    name: 'French Terry & Fleece',
    shortDesc: 'Heavyweight loopback / brushed fleece with matching rib',
    department: 'Fabric',
    category: 'Raw Fabric',
    defaultTaxPct: 5,
    defaultTerms:
      '1. Anti-pilling finish Grade 4 minimum; even fleece brushing on inner face.\n2. Rib recovery must match body fabric shrinkage.\n3. Separate roll tagging per dye lot and shade group mandatory.',
    items: [
      { item: '100% Cotton French Terry / Loopback', spec: '320 GSM · 190 cm Open Width', colour: 'As per Approved Swatch', hsn: '6006', qty: 0, unit: 'kg', rate: 0, amount: 0 },
      { item: 'Matching 2x2 Rib (Waistband & Cuffs)', spec: '380 GSM · Cotton/Spandex', colour: 'Match Body Shade', hsn: '6006', qty: 0, unit: 'kg', rate: 0, amount: 0 },
    ],
  },
  {
    id: 'fab-interlock-rib',
    group: 'Fabric',
    name: 'Interlock / Rib / Lycra',
    shortDesc: 'Kidswear interlock, 1x1 rib, or blended cotton-polyester',
    department: 'Fabric',
    category: 'Raw Fabric',
    defaultTaxPct: 5,
    defaultTerms:
      '1. Zero azo dyes & skin-safe finishing (OEKO-TEX / CPSIA compliant).\n2. Roll-wise GSM & width test report required with delivery challan.\n3. Moisture content not to exceed standard regain.',
    items: [
      { item: '100% Combed Cotton Interlock', spec: '200 GSM · 175 cm Compacted', colour: 'As per Lab Dip', hsn: '6006', qty: 0, unit: 'kg', rate: 0, amount: 0 },
      { item: '1x1 Rib Binding', spec: '190 GSM · Tubular', colour: 'Match Body Shade', hsn: '6006', qty: 0, unit: 'kg', rate: 0, amount: 0 },
    ],
  },
  {
    id: 'fab-poly-blend',
    group: 'Fabric',
    name: 'Cotton / Polyester Blend',
    shortDesc: 'PC / CVC / 100% Polyester dry-fit & performance knits',
    department: 'Fabric',
    category: 'Raw Fabric',
    defaultTaxPct: 5,
    defaultTerms:
      '1. Exact blend ratio test report (e.g. 60/40 CVC) to be attached.\n2. Sublimation & rubbing fastness minimum Grade 4.\n3. Pack in waterproof polywrap per roll.',
    items: [
      { item: 'CVC / PC Single Jersey (60% Cotton / 40% Poly)', spec: '180 GSM · Anti-Microbial Finish', colour: 'As per Shade Card', hsn: '6006', qty: 0, unit: 'kg', rate: 0, amount: 0 },
    ],
  },
  {
    id: 'fab-dyeing-jobwork',
    group: 'Job Work',
    name: 'Dyeing & Finishing Job Work',
    shortDesc: 'Knitting-to-dyeing processing, bio-wash, enzyme & compacting',
    department: 'Fabric',
    category: 'Job Work',
    defaultTaxPct: 5,
    defaultTerms:
      '1. Process loss must not exceed 4% on grey weight.\n2. Submit shade band & shrinkage test report before dispatch.\n3. Follow Zero Liquid Discharge (ZLD) environmental compliance.',
    items: [
      { item: 'Fabric Dyeing + Bio-Wash + Enzyme + Compacting', spec: 'Shade: As per Approved Lab Dip', colour: 'DTM', hsn: '9988', qty: 0, unit: 'kg', rate: 0, amount: 0 },
    ],
  },

  // ================= TRIMS TEMPLATES =================
  {
    id: 'trim-full-kit',
    group: 'Trims',
    name: 'Complete Garment Trim Kit',
    shortDesc: 'All essential labels, tags, threads, polybags & cartons in one PO',
    department: 'Trims',
    category: 'Trims',
    defaultTaxPct: 18,
    defaultTerms:
      '1. Strictly match approved trim card artworks, fonts, Pantone shades, and measurements.\n2. Excess / shortage tolerance: +2% max on trims, 0% shortage.\n3. Bundle neatly by style, colour, and size with clear carton labeling.\n4. All trims must be nickel-free, lead-free, and metal-detector safe.',
    items: [
      { item: 'Woven Main Label (Damask High Density)', spec: '60 × 20 mm · End Fold', colour: 'As per Artwork', hsn: '5807', qty: 0, unit: 'pcs', rate: 0, amount: 0 },
      { item: 'Size Label (Woven / Printed)', spec: 'S / M / L / XL / XXL Breakdown', colour: 'As per Artwork', hsn: '5807', qty: 0, unit: 'pcs', rate: 0, amount: 0 },
      { item: 'Wash Care & Composition Label', spec: '30 × 70 mm · Satin Printed', colour: 'White / Black Ink', hsn: '5807', qty: 0, unit: 'pcs', rate: 0, amount: 0 },
      { item: 'Brand Hangtag + Price / MRP Tag', spec: '350 GSM Matte Card + String', colour: 'CMYK / Pantone', hsn: '4821', qty: 0, unit: 'pcs', rate: 0, amount: 0 },
      { item: 'Sewing Thread (Spun Polyester)', spec: '40/2 · 4000m Cone', colour: 'DTM Shade Match', hsn: '5508', qty: 0, unit: 'cones', rate: 0, amount: 0 },
      { item: 'Barcode / Size Sticker', spec: '50 × 25 mm Thermal Self-Adhesive', colour: 'White / Black', hsn: '4821', qty: 0, unit: 'pcs', rate: 0, amount: 0 },
    ],
  },
  {
    id: 'trim-labels',
    group: 'Trims',
    name: 'Labels (Main, Size, Care, Brand)',
    shortDesc: 'Damask woven, satin printed & heat-transfer neck labels',
    department: 'Trims',
    category: 'Trims',
    defaultTaxPct: 18,
    defaultTerms:
      '1. Ultrasonic soft-cut edges required — no sharp/scratchy seams.\n2. Wash-care print must remain legible after 20 home wash cycles.\n3. Pack size-wise separately in labeled poly pouches.',
    items: [
      { item: 'Main Brand Label (Damask Woven)', spec: '60 × 20 mm · Center / End Fold', colour: 'As per Approved Sample', hsn: '5807', qty: 0, unit: 'pcs', rate: 0, amount: 0 },
      { item: 'Size Tab Label', spec: 'S: , M: , L: , XL: , XXL:', colour: 'As per Approved Sample', hsn: '5807', qty: 0, unit: 'pcs', rate: 0, amount: 0 },
      { item: 'Care & Content Label (Satin)', spec: '30 × 75 mm · Double-Sided', colour: 'White / Black', hsn: '5807', qty: 0, unit: 'pcs', rate: 0, amount: 0 },
      { item: 'Outer Brand / Flag Label', spec: '15 × 30 mm · Side Seam', colour: 'As per Artwork', hsn: '5807', qty: 0, unit: 'pcs', rate: 0, amount: 0 },
    ],
  },
  {
    id: 'trim-tags',
    group: 'Trims',
    name: 'Hangtags, Price Tags & Stickers',
    shortDesc: 'Cardboard hangtags, strings, MRP stickers & barcode rolls',
    department: 'Trims',
    category: 'Trims',
    defaultTaxPct: 18,
    defaultTerms:
      '1. Barcode scan verification (EAN-13 / UPC) must pass 100% before dispatch.\n2. Exact MRP, style code, and composition per buyer sheet.\n3. Keep moisture-proof outer carton packing.',
    items: [
      { item: 'Main Hangtag (With Eyelet)', spec: '350 GSM FSC Card · Matte Lamination', colour: 'As per Artwork', hsn: '4821', qty: 0, unit: 'pcs', rate: 0, amount: 0 },
      { item: 'Price / MRP Tag', spec: '250 GSM Art Card · Barcode Printed', colour: 'White / Black', hsn: '4821', qty: 0, unit: 'pcs', rate: 0, amount: 0 },
      { item: 'Tag Lock String / Seal Pin', spec: '7 inch Cotton / Recycled Cord', colour: 'Black / Natural', hsn: '5609', qty: 0, unit: 'pcs', rate: 0, amount: 0 },
      { item: 'Polybag & Carton Barcode Sticker', spec: 'Self-Adhesive Roll', colour: 'White', hsn: '4821', qty: 0, unit: 'pcs', rate: 0, amount: 0 },
    ],
  },
  {
    id: 'trim-buttons-zippers',
    group: 'Trims',
    name: 'Buttons, Zippers & Metal Trims',
    shortDesc: 'Horn/resin buttons, YKK-type zippers, eyelets & snap buttons',
    department: 'Trims',
    category: 'Accessories',
    defaultTaxPct: 18,
    defaultTerms:
      '1. Must pass 100% non-ferrous needle detector test & pull-strength test.\n2. Nickel-free, rust-proof, and EN-71 / CPSIA compliant.\n3. Include 2% extra spares for garment packing.',
    items: [
      { item: '2-Hole / 4-Hole Resin Button (Engraved)', spec: '18L (11.5 mm)', colour: 'DTM Shade Match', hsn: '9606', qty: 0, unit: 'gross', rate: 0, amount: 0 },
      { item: 'Zipper (Nylon Coil / Metal #5 Open-End)', spec: 'Custom Length cm · Custom Puller', colour: 'DTM Tape Match', hsn: '9607', qty: 0, unit: 'pcs', rate: 0, amount: 0 },
      { item: 'Metal Eyelets / Snap Fasteners', spec: 'Nickel-Free Brass Finish', colour: 'Antique / Matte', hsn: '8308', qty: 0, unit: 'pcs', rate: 0, amount: 0 },
    ],
  },
  {
    id: 'trim-elastic-thread-cord',
    group: 'Trims',
    name: 'Elastic, Drawcords & Sewing Thread',
    shortDesc: 'Knitted/woven elastics, tipped drawcords & poly sewing cones',
    department: 'Trims',
    category: 'Trims',
    defaultTaxPct: 12,
    defaultTerms:
      '1. Elastic stretch & recovery must hold ≥95% after 5 wash cycles.\n2. Drawcord length tolerance ±1 cm; metal/silicone tip securely crimped.\n3. Same dye lot for matching thread cones across entire order.',
    items: [
      { item: 'Knitted / Woven Waistband Elastic', spec: '38 mm Width · High Recovery', colour: 'Black / White', hsn: '5604', qty: 0, unit: 'm', rate: 0, amount: 0 },
      { item: 'Cotton Drawcord (With Tipping)', spec: '130 cm Length · 5 mm Dia', colour: 'DTM Shade Match', hsn: '5609', qty: 0, unit: 'pcs', rate: 0, amount: 0 },
      { item: 'Spun Polyester Sewing Thread', spec: '40/2 · 4000m Cone', colour: 'DTM Body Match', hsn: '5508', qty: 0, unit: 'cones', rate: 0, amount: 0 },
      { item: 'Overlock / Flatlock Thread', spec: '50/2 · 5000m Cone', colour: 'DTM Body Match', hsn: '5508', qty: 0, unit: 'cones', rate: 0, amount: 0 },
    ],
  },

  // ================= PACKING & JOB WORK =================
  {
    id: 'pkg-polybag-carton',
    group: 'Packing',
    name: 'Polybags & Export Master Cartons',
    shortDesc: 'Recycled self-seal polybags, 5/7-ply cartons, tissue & tape',
    department: 'Packing',
    category: 'Packing Materials',
    defaultTaxPct: 18,
    defaultTerms:
      '1. Polybags must carry suffocation warning & recycling symbol per buyer spec.\n2. Master cartons: dry moisture-free, minimum 180 GSM Kraft bursting strength.\n3. Deliver flat-packed and strapped on pallets / bundles.',
    items: [
      { item: 'Individual Garment Polybag (Self-Seal)', spec: '10 × 14 in · 120 Gauge · Warning Printed', colour: 'Clear Recycled LDPE', hsn: '3923', qty: 0, unit: 'pcs', rate: 0, amount: 0 },
      { item: '5-Ply Export Master Carton', spec: '60 × 40 × 40 cm · 180 GSM Kraft', colour: 'Brown Printed', hsn: '4819', qty: 0, unit: 'cartons', rate: 0, amount: 0 },
      { item: 'Acid-Free Tissue Paper / Collar Insert', spec: 'Standard Folding Size', colour: 'White', hsn: '4802', qty: 0, unit: 'pcs', rate: 0, amount: 0 },
      { item: 'BOPP Packing Tape', spec: '72 mm × 65 m', colour: 'Transparent / Brown', hsn: '3919', qty: 0, unit: 'rolls', rate: 0, amount: 0 },
    ],
  },
  {
    id: 'jw-print-embroidery',
    group: 'Job Work',
    name: 'Printing & Embroidery Job Work',
    shortDesc: 'Screen, digital, sublimation & high-density embroidery PO',
    department: 'Printing',
    category: 'Job Work',
    defaultTaxPct: 18,
    defaultTerms:
      '1. Strictly match approved strike-off / embroidery sample.\n2. Zero-phthalate water-based / PVC-free inks only; pass rub & wash fastness.\n3. Count and inspect cut panels at receipt and dispatch; shortage not allowed.',
    items: [
      { item: 'Chest Screen Print (Water-Based / Pigment)', spec: 'Placement: Center Front · Artwork Ref:', colour: 'As per Strike-Off', hsn: '9988', qty: 0, unit: 'pcs', rate: 0, amount: 0 },
      { item: 'Embroidery (Logo / Applique)', spec: 'Stitch Count: · Placement:', colour: 'DTM Thread Match', hsn: '9988', qty: 0, unit: 'pcs', rate: 0, amount: 0 },
    ],
  },
];
