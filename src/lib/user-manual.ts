import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { exportToCsv } from './export-utils.ts';
import type { NavModuleKey } from './erp-constants.ts';

export type ManualSectionKey =
  | 'quickstart'
  | 'overview'
  | 'merchandising'
  | 'sourcing'
  | 'production'
  | 'finance_admin';

export interface ManualModuleGuide {
  moduleKey: NavModuleKey;
  title: string;
  whoUses: string;
  purpose: string;
  steps: string[];
  importantTip: string;
}

export interface ManualSection {
  key: ManualSectionKey;
  title: string;
  shortLabel: string;
  description: string;
  modules: ManualModuleGuide[];
}

export const ERP_QUICK_START_FLOW: Array<{
  step: number;
  stage: string;
  owner: string;
  action: string;
  moduleKey: NavModuleKey;
}> = [
  {
    step: 1,
    stage: 'Setup',
    owner: 'Admin / Merch Manager',
    action: 'Create Users (Admin, Merchandiser, Purchase, Production, QC, Accounts) and assign Buyers to each Merchandiser.',
    moduleKey: 'admin',
  },
  {
    step: 2,
    stage: 'Masters',
    owner: 'Admin / Purchase',
    action: 'Add Buyers and tag every Supplier under the exact department (Fabric, Trims, Packing, Printing, Embroidery, Washing, Job Work).',
    moduleKey: 'suppliers',
  },
  {
    step: 3,
    stage: 'Order Entry',
    owner: 'Merchandiser',
    action: 'Create Enquiry / Quotation or enter Confirmed Order with Style, Buyer PO #, Currency, Delivery Date, and Size/Colour Breakdown.',
    moduleKey: 'orders',
  },
  {
    step: 4,
    stage: 'Costing & Approval',
    owner: 'Merchandiser / MD',
    action: 'Fill Costing Sheet in INR (Fabric, Trims, Print/Emb, CMT, Overheads). Confirm and Lock the approved revision.',
    moduleKey: 'costing',
  },
  {
    step: 5,
    stage: 'Budget Freeze',
    owner: 'Merch Manager / MD',
    action: 'Open Budget Fixing for the same Buyer & Order. Verify synced Costing rates, enter total order quantities, then Lock Budget.',
    moduleKey: 'budget',
  },
  {
    step: 6,
    stage: 'Sampling & MD Approval',
    owner: 'Sampling Manager / MD',
    action: 'Log Development / Proto / Fit / PP / Shipment samples for the buyer and submit for MD Approval before bulk cutting.',
    moduleKey: 'sampling',
  },
  {
    step: 7,
    stage: 'T&A Plan',
    owner: 'Merchandiser / Production',
    action: 'Open T&A Calendar and click Generate & Sync for the order so POs, job work, QC, and daily output auto-update deadlines.',
    moduleKey: 'tna',
  },
  {
    step: 8,
    stage: 'Purchasing & GRN',
    owner: 'Purchase / Stores',
    action: 'Create Fabric / Trims / Accessory POs (Official PO No. 2047 format) strictly within locked budget caps. Record GRN on arrival.',
    moduleKey: 'purchasing',
  },
  {
    step: 9,
    stage: 'Job Work & Floor',
    owner: 'Fabric / Production',
    action: 'Issue Rule 55 Job Work Challans (Knitting/Dyeing/Compacting/Printing), reconcile return weights, log daily Sewing/Finishing output.',
    moduleKey: 'production',
  },
  {
    step: 10,
    stage: 'Quality, Dispatch & P&L',
    owner: 'QC / Packing / Accounts',
    action: 'Pass AQL / 4-Point / Needle Detector QC, pack cartons & dispatch, record invoices/payments, and close the order in Order P&L.',
    moduleKey: 'pnl',
  },
];

export const ERP_ROLE_MATRIX: Array<{
  role: string;
  dailyModules: string;
  keyResponsibility: string;
}> = [
  {
    role: 'Managing Director (Admin)',
    dailyModules: 'All modules (Dashboard, Costing, Budget, Sampling, Alerts, P&L, Users, Audit)',
    keyResponsibility: 'Approve & lock final Costing, Budgets, Buyer Samples, and review profit & permissions.',
  },
  {
    role: 'General Manager',
    dailyModules: 'All operational modules (read/approve except Users & Audit)',
    keyResponsibility: 'Oversee deliveries, T&A delays, vendor performance, and factory capacity.',
  },
  {
    role: 'Merchandising Manager / Merchandiser',
    dailyModules: 'Commercial, Buyers, Orders, Costing, Budget Fixing, Sampling, T&A Calendar',
    keyResponsibility: 'Manage assigned buyers only, convert quotes to orders, lock costing, track buyer T&A.',
  },
  {
    role: 'Purchase Manager / Executive',
    dailyModules: 'Suppliers, Purchasing (PO & GRN), Job Work, OCR Documents, Tiruppur Suite',
    keyResponsibility: 'Issue GST POs within locked budget caps, track deliveries, collect vendor bills.',
  },
  {
    role: 'Fabric / Trims / Stores In-charge',
    dailyModules: 'Fabric, Trims & Accessories, Inventory Ledger, GRN, Barcode / QR',
    keyResponsibility: 'Verify GSM/shade on arrival, post accepted GRN stock, issue fabric/trims to cutting.',
  },
  {
    role: 'Sampling Manager',
    dailyModules: 'Sampling, Trims, T&A Calendar, Orders',
    keyResponsibility: 'Track proto/fit/PP/shipment samples and route buyer samples for MD approval.',
  },
  {
    role: 'Production Manager & Supervisors',
    dailyModules: 'Production Floor, Job Work, Barcode / QR, Tiruppur Knit Suite (SMV & Piece-Rate)',
    keyResponsibility: 'Enter daily line output, track cutting/sewing/finishing targets and contractor wages.',
  },
  {
    role: 'Quality Manager',
    dailyModules: 'Quality & Finishing, Tiruppur Knit Suite (AQL / 4-Point / Needle), Alerts',
    keyResponsibility: 'Log inline/endline/final checks, monitor live DHU % & FPY, close Corrective Actions (CAP).',
  },
  {
    role: 'Packing & Dispatch Manager',
    dailyModules: 'Packing & Shipment, Barcode / QR, Tiruppur Suite (DBK / RoDTEP / LUT)',
    keyResponsibility: 'Generate packing lists, carton weights, invoices, E-Way bills, and export dispatch records.',
  },
  {
    role: 'Accounts Manager',
    dailyModules: 'Accounts & Finance, Order P&L & Closure, OCR Documents, Tiruppur Suite (Sec 143 / DBK)',
    keyResponsibility: 'Record buyer receipts, supplier payments, GST entries, Sec 143 ageing, and close order P&L.',
  },
  {
    role: 'HR Manager',
    dailyModules: 'HR & Payroll, Reports, Master Settings',
    keyResponsibility: 'Maintain employee master, attendance, overtime, leave, and salary records.',
  },
  {
    role: 'Buyer / Supplier (Portal Login)',
    dailyModules: 'Assigned Buyer Order View / Dedicated Supplier Portal only',
    keyResponsibility: 'Read-only tracking of their own orders, samples, shipments, or issued POs & challans.',
  },
];

export const ERP_MANUAL_SECTIONS: ManualSection[] = [
  {
    key: 'overview',
    title: '1. Overview & Navigation',
    shortLabel: 'Overview',
    description: 'Real-time summary screens, quick search across the entire ERP, and buyer-wise status tracking.',
    modules: [
      {
        moduleKey: 'dashboard',
        title: 'Dashboard',
        whoUses: 'All Internal Roles (Buyers see their own orders only)',
        purpose: 'Live executive snapshot of buyers, orders, fabric/trims stock, POs, T&A, production output, receivables, and payables.',
        steps: [
          'Sign in with your unique ID and password. Admin accounts always open with ALL Buyers synced.',
          'Use the Buyer quick-select strip at the top to jump straight into a buyer’s full status or T&A Calendar.',
          'Use the Filter Bar (Buyer, Order, Department, From/To Date) to narrow charts and KPIs.',
          'Review the T&A Status & Buyer → PO → Style Mapping table and click any Order, Cost, Budget, PO, or Prod button to open that screen.',
          'Press Ctrl+K (Quick Find) from any screen to search any buyer, order, style, PO, or supplier instantly.',
        ],
        importantTip: 'Opening a second tab on the same browser starts fresh with All Buyers — buyer filters stay separate per tab.',
      },
      {
        moduleKey: 'onhand',
        title: 'All Buyer Status',
        whoUses: 'MD, GM, Merchandisers, Production, Accounts',
        purpose: 'One-screen buyer-wise progress tracker showing every order from Costing and Sampling through Packing, Shipment, and Payment.',
        steps: [
          'Open All Buyer Status from the left menu or Dashboard button.',
          'Search by Buyer, Order No., Style, or Buyer PO #, or filter by Order Stage / Overdue.',
          'Expand a buyer row to inspect linked orders: Costing status, Samples, Trims, Fabric issued, POs, Cutting/Sewing/Finishing/Packing qty, QC checks, and Balance Due.',
          'Switch between Card/Tree view and Table view, or click Export CSV for management meetings.',
        ],
        importantTip: 'Click any Buyer name in the top bar Buyer dropdown to focus all modules on that single buyer.',
      },
    ],
  },
  {
    key: 'merchandising',
    title: '2. Merchandising',
    shortLabel: 'Merchandising',
    description: 'From buyer enquiry and quotation to confirmed orders, locked costing, budget freeze, sampling approval, and T&A.',
    modules: [
      {
        moduleKey: 'commercial',
        title: 'Commercial (Enquiry & Quote)',
        whoUses: 'Merchandising Manager, Merchandiser, MD',
        purpose: 'Record incoming buyer enquiries, prepare multi-revision quotations, export PDF quotes, and convert approved quotes to Orders.',
        steps: [
          'Click New Enquiry and fill Buyer, Style, Fabric spec, Qty, Target Price, and Enquiry Date.',
          'Create a Quotation revision linked to the enquiry with quoted price, currency, and validity.',
          'Download the Quotation PDF to share with the buyer and mark status Approved once confirmed.',
          'Click Convert to Order, enter Buyer PO # and Delivery Date — the system creates the confirmed Order automatically.',
        ],
        importantTip: 'Always enter Buyer PO # during conversion so every downstream screen links cleanly.',
      },
      {
        moduleKey: 'buyers',
        title: 'Buyers',
        whoUses: 'MD, GM, Merchandisers',
        purpose: 'Master directory of export and domestic buyers including currency, payment terms, country, and contact details.',
        steps: [
          'Click Add Buyer (or upload a Buyer PDF / Visiting Card to auto-fill fields, then verify before saving).',
          'Enter Buyer Code (e.g. LPP, VGT, SUNCITY), Company Name, Country, Currency, Payment Terms, and Contact info.',
          'Go to Users & Permissions to assign this buyer to the responsible Merchandiser login.',
          'Keep Active toggled on for current buyers so they appear in Order and Dashboard dropdowns.',
        ],
        importantTip: 'Assigning a buyer strictly isolates what each Merchandiser sees across the ERP.',
      },
      {
        moduleKey: 'orders',
        title: 'Orders',
        whoUses: 'Merchandising Manager, Merchandiser, MD',
        purpose: 'Central record of every confirmed buyer order with Style, Buyer PO #, Delivery Date, GSM, and Size/Colour breakdown.',
        steps: [
          'Click Create Order (or upload a Buyer Order Sheet PDF to pre-fill details and verify).',
          'Select Buyer, enter Buyer PO #, Style Number, Category, GSM, Composition, Colour, Order Qty, Unit Price, Currency, and Delivery Date.',
          'Fill the Size/Colour Breakdown rows so total breakdown quantity matches the header Order Qty.',
          'Update Order Status as work progresses (Confirmed → Sampling → Fabric & Trims → Cutting → Sewing → Finishing → Packed → Shipped → Closed).',
        ],
        importantTip: 'Keep Unit Price and Currency accurate — the Dashboard, Costing, and Order P&L calculate revenue directly from here.',
      },
      {
        moduleKey: 'costing',
        title: 'Costing',
        whoUses: 'Merchandiser, Merch Manager, MD',
        purpose: 'Detailed knitwear costing sheet in INR (Yarn/Fabric, Process rates, Trims, Print/Emb, CMT, Overheads, Profit Margin).',
        steps: [
          'Select Buyer and linked Order to start a new Costing Sheet (you can also upload a costing PDF to extract rates).',
          'Enter Body/Rib/Contrast fabric GSM, consumption per piece, wastage %, and INR rates.',
          'Fill Trims, Accessories, Printing/Embroidery, CMT stitching, and Packing charges in INR.',
          'Check calculated Cost per Garment, FOB Quote, and Profit Margin %. Save revisions (Rev 1, Rev 2, etc.) as needed.',
          'When finalized, MD/Admin clicks Approve & Lock — the quoted price syncs straight into the Order and Budget Sheet.',
        ],
        importantTip: 'Only lock the final approved revision. Once locked, the synced price protects margin during purchasing.',
      },
      {
        moduleKey: 'budget',
        title: 'Budget Fixing',
        whoUses: 'Merch Manager, MD, Purchase (view)',
        purpose: 'Fixed Purchase Control Sheet synced directly from the Costing Sheet. Prevents POs from exceeding locked budget caps.',
        steps: [
          'Select the same Buyer and Order. Click Sync from Costing to pull exact approved prices into the Budget Sheet.',
          'Review every category: Yarn & Fabric Processes, Trims & Labels, CMT stages, Printing/Embroidery, and Packing.',
          'Enter total ORDER quantities (e.g., total fabric kg for the whole order, NOT per-piece kg).',
          'Verify Budget totals against Costing value, then click Fix & Lock Budget.',
          'Once locked, prices CANNOT be changed inside Budget Fixing, and Purchase Orders are strictly blocked if they exceed the cap.',
        ],
        importantTip: 'If a genuine buyer revision occurs, only Admin/MD can unlock, update Costing, re-sync, and re-lock the budget.',
      },
      {
        moduleKey: 'sampling',
        title: 'Sampling (MD Approval)',
        whoUses: 'Sampling Manager, Merchandiser, MD',
        purpose: 'Track buyer-wise samples (Development, Proto, Fit, Size Set, Photo, PP, Shipment) and route them for MD Approval.',
        steps: [
          'Select Buyer and Order, then click Add Sample.',
          'Choose Sample Type, colour/size, target submission date, courier/comments, and technician notes.',
          'Submit the sample for review — it appears immediately in the MD Approval dashboard for that buyer.',
          'MD approves or rejects with remarks. Approved PP sample clears the order for bulk cutting.',
        ],
        importantTip: 'Check pending buyer sample approvals inside Alerts & Approvals every morning.',
      },
      {
        moduleKey: 'tna',
        title: 'T&A Calendar',
        whoUses: 'Merchandiser, Production, MD, GM',
        purpose: 'Time & Action milestone tracker auto-synced with POs, Job Work Challans, GRNs, QC, Shipments, and Daily Production.',
        steps: [
          'Open T&A Calendar from the top bar or left menu.',
          'For every new order, click Generate & Sync All Missing once to create standard milestones backwards from the Delivery Date.',
          'Assign Responsible Owner, Supplier (if applicable), and Linked PO to each milestone.',
          'Update Status (Pending / In Progress / Completed) or add remarks — late milestones turn red automatically.',
          'Filter by Buyer, Order, Supplier, or Overdue status to run daily follow-up meetings.',
        ],
        importantTip: 'Dashboard T&A badges and buyer overdue counts update live every time a milestone or production log is saved.',
      },
    ],
  },
  {
    key: 'sourcing',
    title: '3. Sourcing & Stores',
    shortLabel: 'Sourcing & Stores',
    description: 'Vendor mapping, budget-controlled GST Purchase Orders (including Official Accessory PO No. 2047 format), GRN, and stock ledger.',
    modules: [
      {
        moduleKey: 'suppliers',
        title: 'Suppliers',
        whoUses: 'Purchase Manager, Purchase Executive, Admin',
        purpose: 'Master vendor directory tagged by department so PO and Job Work dropdowns stay clean and exact.',
        steps: [
          'Click Add Supplier (or upload a Supplier Sheet PDF to auto-fill GST, address, and contact details).',
          'Choose the exact Department / Category: Fabric, Trims, Packing, Printing, Embroidery, Washing, Job Work, or Other.',
          'Select Sub-categories (e.g. Single Jersey, Dyeing, Compacting, Carton Box, Polybag).',
          'Save GSTIN, bank/payment terms, and keep Active toggled on for approved vendors.',
        ],
        importantTip: 'Correct department tagging ensures a Carton Box vendor appears under Accessories/Packing POs and a Dyeing unit under Job Work.',
      },
      {
        moduleKey: 'purchasing',
        title: 'Purchasing (PO & GRN)',
        whoUses: 'Purchase Manager, Purchase Executive, Stores, MD',
        purpose: 'Create GST Purchase Orders linked to locked order budgets (including Official Accessory PO Format No. 2047) and receive goods via GRN.',
        steps: [
          'Click New Purchase Order, select Department (Fabric / Trims / Accessories / Packing / Printing / Job Work) and linked Order.',
          'For Accessories/Packing, pick the Official Accessory PO template (Carton Box / Master Accessories) to use any of the 20 accessory presets, custom PO No., CGST/SGST %, Round Off, and Tiruppur jurisdiction declarations.',
          'Enter Item Description, Style/PO ref, Colour, Size, Qty, Rate, and GST %. The system checks rates & qty against the locked Budget Sheet.',
          'Save & click Print / Export PDF to generate the official Ayngaran Apparels Purchase Order document with amount in Indian words and signature blocks.',
          'When material arrives, open the GRN tab inside Purchasing, enter received/accepted/rejected qty, GSM, width, and dye-lot — accepted qty posts straight into Inventory Ledger.',
        ],
        importantTip: 'Never issue a verbal PO without logging it here; the locked budget check protects order profitability automatically.',
      },
      {
        moduleKey: 'fabric',
        title: 'Fabric',
        whoUses: 'Fabric Manager, Stores In-charge',
        purpose: 'Dedicated fabric stock register tracking GSM, composition, colour, dye-lot, rolls, weight (kg), and issues to cutting.',
        steps: [
          'Add incoming fabric lots or post them automatically from GRN receipts.',
          'Track roll/kg balance by Order, Fabric Type (Single Jersey, Rib, Interlock, Pique, Fleece, French Terry), GSM, and Dye Lot.',
          'Record Stock Issue when fabric leaves stores for cutting or external processing.',
          'Monitor Minimum Stock Levels to prevent cutting stoppages.',
        ],
        importantTip: 'Always match dye-lots per style/colour to avoid shade variation in finished garments.',
      },
      {
        moduleKey: 'trims',
        title: 'Trims & Accessories',
        whoUses: 'Trims Manager, Merchandiser, Stores In-charge',
        purpose: 'Manage trims approvals (labels, hangtags, zippers, buttons, threads, polybags, cartons) and trim stock balances.',
        steps: [
          'Log trim items linked to the Order with Trim Type, Unit (pcs, m, cones, cartons, sets), Supplier, and Approval Status.',
          'Update status from Pending → Submitted → Approved once buyer/MD clears the trim card.',
          'Record trim receipts and issues to sewing/packing lines.',
        ],
        importantTip: 'Do not send a style to sewing until main label, size label, and care label approvals are cleared.',
      },
      {
        moduleKey: 'inventory',
        title: 'Inventory Ledger',
        whoUses: 'Stores In-charge, Fabric/Trims Managers, Accounts',
        purpose: 'Central immutable ledger of all stock Inward, Outward, Return, Adjustment, and Rejected movements.',
        steps: [
          'Filter by Category (Raw Fabric, Trims, Accessories, Packing Materials, WIP, Finished Garments, Rejected).',
          'Review running Balance Qty vs Minimum Stock Level.',
          'Record manual stock adjustments only with clear reason remarks (every transaction is audit-logged).',
          'Export CSV periodically for physical stock verification.',
        ],
        importantTip: 'Accepted GRN receipts update this ledger automatically — avoid entering duplicate manual inwards.',
      },
    ],
  },
  {
    key: 'production',
    title: '4. Production & Dispatch',
    shortLabel: 'Production & Dispatch',
    description: 'Distributed Tiruppur job work, daily sewing floor output, QR bundles, QC/DHU/AQL, SMV/ESG Suite, and export dispatch.',
    modules: [
      {
        moduleKey: 'jobwork',
        title: 'Job Work & Challans',
        whoUses: 'Fabric Manager, Production Manager, Purchase',
        purpose: 'Issue Rule 55 outward delivery challans (Knitting, Dyeing, Compacting, Stenter, Print, Emb, Wash, CMT) and reconcile return weights.',
        steps: [
          'Click Create Challan, pick Process, Department-matched Supplier, linked Order/Style, Lot #, and Outward Weight (kg).',
          'Set Expected Process Loss % (e.g. Knitting 2.5%, Dyeing 7%, Compacting 3%) and Rate/kg.',
          'Download / Print the GST-ready Delivery Challan PDF to send with the vehicle.',
          'When material returns, edit the challan and enter Return Weight, Accepted Weight, and Rejected Weight. Excess loss flags automatically in red!',
        ],
        importantTip: 'All open challan balances automatically feed the GST Section 143 1-year ageing tracker in Tiruppur Knit Suite.',
      },
      {
        moduleKey: 'production',
        title: 'Production Floor',
        whoUses: 'Production Manager, Cutting/Printing/Emb/Sewing/Finishing Supervisors',
        purpose: 'Mobile-ready daily output entry for every stage and sewing line, feeding T&A progress and live efficiency metrics.',
        steps: [
          'Click Log Daily Production (works cleanly on mobile/tablet on the shop floor).',
          'Select Order, Stage (Cutting, Printing, Embroidery, Sewing, Finishing, Ironing, Quality, Folding, Packing), Line #, Date, Supervisor, and Operator Count.',
          'Enter Target Qty, Actual Qty, Rejected Qty, and Rework Qty — Good Qty and Efficiency % compute automatically.',
          'For Cutting, record Marker #, Marker Efficiency %, Fabric Lot, and Wastage (kg).',
        ],
        importantTip: 'Make it a daily 6 PM habit for every line supervisor so Dashboard, T&A, and live DHU % stay accurate.',
      },
      {
        moduleKey: 'qr',
        title: 'Barcode / QR',
        whoUses: 'Stores, Cutting/Sewing/Packing Supervisors, QC',
        purpose: 'Generate unique scannable QR labels for fabric rolls, trim batches, sewing bundles, and finished cartons with scan history.',
        steps: [
          'Click Generate QR Label, select Entity Type (Roll / Trim Batch / Bundle / Carton), linked Order, Qty, GSM/Shade, or Size.',
          'Print the QR sticker and attach it to the physical roll, bundle, or carton.',
          'Use Scan / Log Movement at each checkpoint to trace who moved what and when (duplicate scans are flagged automatically).',
        ],
        importantTip: 'QR bundle tracking eliminates size/colour mix-ups between cutting, sewing, and packing.',
      },
      {
        moduleKey: 'quality',
        title: 'Quality & Finishing',
        whoUses: 'Quality Manager, Finishing Supervisor, MD',
        purpose: 'Record Inline, Endline, Final, Fabric, Needle Policy, Metal Detection, and Buyer Audit inspections with live DHU % & FPY KPIs.',
        steps: [
          'Review the top KPI strip showing Total Checked, First-Pass Yield (FPY %), Live DHU %, and Rejected / Rework totals.',
          'Click Record Inspection, choose Order, Inspection Type, Checked/Passed/Rejected/Rework Qty, and Defect Category.',
          'Document Defect Details and Corrective Action Plan (CAP), then set Status (Pass / Conditional / Fail / Open CAP / Closed CAP).',
          'Close Open CAPs promptly — any Fail or Open CAP shows on the Dashboard alert strip until resolved.',
        ],
        importantTip: 'Aim to keep DHU % below 4% — anything higher highlights in red automatically.',
      },
      {
        moduleKey: 'tiruppur',
        title: 'Tiruppur Knit Suite (7 Tabs)',
        whoUses: 'Fabric, Production, IE, QC, Accounts, Packing, HR',
        purpose: 'Specialized Tiruppur knitwear exporter tools built alongside core ERP modules — every tab exports clean CSV reports.',
        steps: [
          'Tab 1 — Yarn-to-Fabric BOM: Enter Order Qty, excess %, consumption/pc, and stage losses (cutting/compacting/dyeing/knitting) to calculate exact Grey Yarn kg, 60 kg bags, and actual cutting variance/end-bit %.',
          'Tab 2 — Sec 143 Ageing: Live read-only tracker over Job Work Challans showing Safe (≤270d), Warning (271–330d), and Critical (>330d) GST 1-year return deadlines.',
          'Tab 3 — Piece-Rate Wages: Log daily operator/contractor work using Tiruppur presets (Overlock, Flatlock, Collar, CMT, Checking, Ironing, Packing) and mark Pending → Paid.',
          'Tab 4 — AQL / 4-Point / Needle: Run ISO 2859-1 AQL 1.5/2.5/4.0 sampling (auto sample size & Ac/Re verdict), ASTM D5430 4-Point fabric roll grading (pass ≤40 pts/100 sq yd), and daily Needle Detector clearance logs.',
          'Tab 5 — SMV & Line Load: Enter Style SMV, operators, shift hrs, target efficiency %, and hourly wage to compute Target/Hr, Target/Day, Takt Time, Line-Days, and CMT/pc — plus live Line Efficiency & DHU % from floor logs.',
          'Tab 6 — ESG & DPP: Build EU Digital Product Passports (CO₂e & Water L/pc with ZLD dyeing, solar & recycled packaging toggles) and track GOTS/OEKO-TEX/GRS/SEDEX/WRAP/BSCI certificate expiry (60-day warnings).',
          'Tab 7 — DBK / RoDTEP / LUT: Record Invoice, Shipping Bill, Port (Tuticorin/Chennai/ICD Tirupur), HSN, LUT, E-Way Bill, FOB value, and track DBK + RoDTEP claims from Pending → Filed → Sanctioned → Realized.',
        ],
        importantTip: 'Every calculation runs live as you type before saving — use the Export CSV buttons for buyer audits and accounts.',
      },
      {
        moduleKey: 'shipments',
        title: 'Packing & Shipment',
        whoUses: 'Packing & Dispatch Manager, Accounts, Merchandiser',
        purpose: 'Generate packing lists, carton weights/dimensions, carrier details, export invoices, and dispatch tracking.',
        steps: [
          'Click Create Packing List / Shipment linked to the Order.',
          'Enter Carton Count, Colour, Size Breakdown, Net/Gross Weight, Dimensions (e.g. 58×40×38 cm), Packed Qty, and Invoice #.',
          'Record Carrier / Vehicle / Container / BL details and update Dispatch Status (Packed → Ready → Dispatched → Delivered).',
          'After dispatch, log the Shipping Bill, LUT, and E-Way Bill in Tiruppur Knit Suite → DBK / RoDTEP / LUT.',
        ],
        importantTip: 'Dispatch quantities automatically update Shipment Pending qty on the Dashboard and All Buyer Status.',
      },
    ],
  },
  {
    key: 'finance_admin',
    title: '5. Finance, Documents & Admin',
    shortLabel: 'Finance & Admin',
    description: 'Approvals, document scanning, accounting, order P&L closure, HR/payroll, exports, master settings, user IDs, and audit logs.',
    modules: [
      {
        moduleKey: 'alerts',
        title: 'Alerts & Approvals',
        whoUses: 'MD, GM, Managers, Merchandisers',
        purpose: 'Central inbox for pending Sample approvals, PO approvals, Quality CAPs, low-stock items, and overdue T&A milestones.',
        steps: [
          'Check Alerts & Approvals daily at start of shift.',
          'Review Buyer Sample approvals awaiting MD sign-off and approve/reject with remarks.',
          'Resolve overdue T&A tasks, Open CAPs, or pending POs directly from the linked item.',
        ],
        importantTip: 'Keeping this inbox clean ensures zero surprise shipment delays.',
      },
      {
        moduleKey: 'ocr',
        title: 'OCR Documents',
        whoUses: 'Purchase, Stores, Accounts',
        purpose: 'Upload supplier invoices, fabric bills, POs, delivery challans, GRNs, or packing lists for automated field extraction.',
        steps: [
          'Select Document Type and upload the PDF or clear photo.',
          'Review the extracted vendor, invoice #, date, GST, line items, and totals side-by-side.',
          'Correct any misread digit manually — unverified documents are NEVER auto-posted to accounts or stock.',
          'Save once verified for permanent digital archiving.',
        ],
        importantTip: 'Use crisp straight photos of printed bills for highest extraction accuracy.',
      },
      {
        moduleKey: 'accounts',
        title: 'Accounts & Finance',
        whoUses: 'Accounts Manager, MD',
        purpose: 'Track Buyer Invoices, Buyer Receipts, Supplier Bills, Supplier Payments, Petty Cash, Factory Expenses, Salaries, and Job Work Expenses.',
        steps: [
          'Click New Entry and choose Entry Type (Buyer Invoice, Supplier Bill, Buyer Receipt, Supplier Payment, Expense, etc.).',
          'Link the entry to the Order / Buyer / Supplier so receivables, payables, and Order P&L stay exact.',
          'Enter Amount, Currency, Exchange Rate, Tax/GST %, Due Date, and Payment Status.',
          'Update status to Paid when settled in bank/cash.',
        ],
        importantTip: 'Always link Buyer Invoices & Supplier Bills to the Order so Order P&L calculates real net profit.',
      },
      {
        moduleKey: 'pnl',
        title: 'Order P&L & Closure',
        whoUses: 'MD, GM, Accounts Manager',
        purpose: 'Final profitability comparison (Revenue vs Fixed Budget, PO Spend, Job Work & Expenses) before closing shipped orders.',
        steps: [
          'Open Order P&L & Closure and pick any active or shipped order.',
          'Compare Order Revenue (INR) against Costing Estimate, Locked Budget, Actual PO Spend, and Job Work Challan charges.',
          'Check variance lines to spot fabric loss, rate overruns, or extra freight.',
          'Once fully shipped, invoiced, and reconciled, mark the order Closed.',
        ],
        importantTip: 'Review P&L variance on every closed order to sharpen rates for the buyer’s next repeat order.',
      },
      {
        moduleKey: 'hr',
        title: 'HR & Payroll',
        whoUses: 'HR Manager, MD, Accounts Manager',
        purpose: 'Employee master, daily attendance, shifts, leave, overtime hours, efficiency, and role-restricted salary records.',
        steps: [
          'Add employees with Code, Name, Department, Designation, Shift, Joining Date, and Basic/Daily Salary.',
          'Mark Daily Attendance (Present / Absent / Leave / Half-Day) and Overtime hours.',
          'Keep contractor piece-rate wages in Tiruppur Knit Suite → Piece-Rate Wages to separate salaried staff from job contractors.',
          'Export monthly attendance & salary sheets to CSV for bank payout.',
        ],
        importantTip: 'Salary records are strictly restricted to HR Manager, Accounts, and MD roles.',
      },
      {
        moduleKey: 'reports',
        title: 'Reports',
        whoUses: 'MD, GM, Managers, Accounts, HR',
        purpose: 'Downloadable CSV (Excel-compatible) and PDF management reports across every department.',
        steps: [
          'Set optional From Date and To Date filters at the top.',
          'Pick any report card (Orders, Buyers, Suppliers, Costing, POs, Job Work, Production, QC, Inventory, Shipments, Finance, HR, T&A).',
          'Click CSV for Excel analysis or PDF for printable sharing.',
        ],
        importantTip: 'Role permissions automatically control which sensitive financial or HR reports each user can download.',
      },
      {
        moduleKey: 'masters',
        title: 'Master Settings',
        whoUses: 'Admin / MD, GM, Managers',
        purpose: 'Configure company defaults, currencies, exchange rates, GST tax configs, process rate cards, and dropdown master values.',
        steps: [
          'Update Exchange Rates (USD/EUR/GBP/AED → INR) whenever currency moves significantly.',
          'Maintain GST Tax Configs and standard Knitting/Dyeing/Compacting Process Rate Cards.',
          'Update master lists cleanly instead of creating duplicate spellings in daily entries.',
        ],
        importantTip: 'Keeping currency exchange rates current keeps Dashboard INR order values realistic.',
      },
      {
        moduleKey: 'admin',
        title: 'Users & Permissions',
        whoUses: 'Managing Director (Admin) only',
        purpose: 'Create unique IDs & passwords for Admin, Merchandisers, Factory Roles, Buyers, and Suppliers, with fine-grained module permissions.',
        steps: [
          'Click Add User (or bulk-create Merchandiser IDs) and enter Full Name, Unique Username, Email, Role, and Password (min 6 chars).',
          'For Merchandisers, select Assigned Buyer(s) so they see ONLY their own buyer data.',
          'For Buyer / Supplier logins, link the exact Buyer or Supplier record.',
          'Adjust module checkboxes (View / Create / Edit / Approve / Delete / Export) anytime — changes take effect immediately on next login.',
        ],
        importantTip: 'Give every staff member their own unique ID instead of sharing Admin login so Audit Logs accurately track every change.',
      },
      {
        moduleKey: 'audit',
        title: 'Audit Logs',
        whoUses: 'MD / Admin, HR (view)',
        purpose: 'Permanent tamper-evident trail showing who logged in, created, edited, locked, approved, exported, or deleted any record (IST).',
        steps: [
          'Search by User, Module, Entity, or Keyword (e.g. PO number, LOCK, DELETE).',
          'Inspect timestamp (IST), action type, and exact change description.',
          'Use Audit Logs whenever investigating unexpected price edits, budget unlocks, or deletions.',
        ],
        importantTip: 'Audit Logs cannot be edited or deleted by any user.',
      },
    ],
  },
];

export function downloadUserManualPdf(): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const generatedOn = new Date().toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });

  // ===== COVER PAGE =====
  doc.setFillColor(15, 34, 61);
  doc.rect(0, 0, pageW, 120, 'F');
  doc.setFillColor(15, 118, 110);
  doc.rect(0, 120, pageW, 6, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(26);
  doc.text('AYNGARAN APPARELS', 18, 42);
  doc.setFontSize(13);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(203, 213, 225);
  doc.text('Manufacturers & Exporters of Knitted Garments · Tiruppur, Tamil Nadu', 18, 52);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(20);
  doc.setTextColor(255, 255, 255);
  doc.text('Complete ERP User Manual &', 18, 78);
  doc.text('Department SOP Guide', 18, 88);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(226, 232, 240);
  doc.text('Step-by-step operating guide for Overview, Merchandising, Sourcing & Stores,', 18, 102);
  doc.text('Production & Dispatch, Tiruppur Knit Suite, Finance, Documents & Admin.', 18, 108);

  // Cover Quick Info Cards
  doc.setTextColor(15, 34, 61);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text('What Is Inside This Manual', 18, 146);

  const tocRows = [
    ['Section 0', 'End-to-End 10-Step Garment Order Workflow'],
    ['Section 0B', 'Role-by-Role Daily Access Guide'],
    ['Section 1', 'Overview (Dashboard & All Buyer Status)'],
    ['Section 2', 'Merchandising (Commercial, Buyers, Orders, Costing, Budget, Sampling, T&A)'],
    ['Section 3', 'Sourcing & Stores (Suppliers, Purchasing / PO No. 2047 / GRN, Fabric, Trims, Inventory)'],
    ['Section 4', 'Production & Dispatch (Job Work, Floor, QR, QC/DHU, Tiruppur Knit Suite 7 Tabs, Shipment)'],
    ['Section 5', 'Finance, Documents & Admin (Alerts, OCR, Accounts, P&L, HR, Reports, Masters, Users, Audit)'],
  ];

  autoTable(doc, {
    startY: 152,
    head: [['Section', 'Modules Covered']],
    body: tocRows,
    theme: 'grid',
    headStyles: { fillColor: [15, 34, 61], textColor: 255, fontSize: 9.5 },
    bodyStyles: { fontSize: 9, textColor: [30, 41, 59], cellPadding: 3.5 },
    columnStyles: { 0: { fontStyle: 'bold', cellWidth: 30, textColor: [15, 118, 110] } },
    margin: { left: 18, right: 18 },
  });

  // Handy Tips on Cover Bottom
  doc.setFillColor(240, 253, 250);
  doc.setDrawColor(153, 246, 228);
  doc.roundedRect(18, 236, pageW - 36, 32, 2, 2, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(15, 118, 110);
  doc.text('Quick Everyday Shortcuts', 23, 245);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.8);
  doc.setTextColor(30, 41, 59);
  doc.text('• Press Ctrl + K (Quick Find) anywhere to jump to any buyer, order, style, PO, or supplier.', 23, 252);
  doc.text('• Opening a new browser tab starts fresh with All Buyers — buyer filters stay separate per tab.', 23, 258);
  doc.text(`• Manual Edition: ${generatedOn}  |  Prepared for Ayngaran Apparels Operations Team`, 23, 264);

  // ===== PAGE 2: END-TO-END FLOW & ROLE MATRIX =====
  doc.addPage();
  doc.setFillColor(15, 34, 61);
  doc.rect(0, 0, pageW, 16, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('Section 0 — End-to-End Garment Order Workflow (10 Steps)', 14, 10.5);

  autoTable(doc, {
    startY: 22,
    head: [['#', 'Stage', 'Primary Owner', 'What to Do Step-by-Step']],
    body: ERP_QUICK_START_FLOW.map((r) => [String(r.step), r.stage, r.owner, r.action]),
    theme: 'striped',
    headStyles: { fillColor: [15, 118, 110], textColor: 255, fontSize: 8.5 },
    bodyStyles: { fontSize: 8.2, textColor: [30, 41, 59], cellPadding: 2.8 },
    columnStyles: {
      0: { cellWidth: 8, halign: 'center', fontStyle: 'bold' },
      1: { cellWidth: 28, fontStyle: 'bold', textColor: [15, 34, 61] },
      2: { cellWidth: 36 },
    },
    margin: { left: 14, right: 14 },
  });

  const roleY = ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? 120) + 10;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(15, 34, 61);
  doc.text('Section 0B — Role-by-Role Daily Access Guide', 14, roleY);

  autoTable(doc, {
    startY: roleY + 4,
    head: [['Role', 'Modules Used Daily', 'Core Responsibility']],
    body: ERP_ROLE_MATRIX.map((r) => [r.role, r.dailyModules, r.keyResponsibility]),
    theme: 'grid',
    headStyles: { fillColor: [15, 34, 61], textColor: 255, fontSize: 8.5 },
    bodyStyles: { fontSize: 7.8, textColor: [30, 41, 59], cellPadding: 2.3 },
    columnStyles: {
      0: { cellWidth: 42, fontStyle: 'bold', textColor: [15, 34, 61] },
      1: { cellWidth: 66 },
    },
    margin: { left: 14, right: 14 },
  });

  // ===== SECTIONS 1–5: DETAILED MODULE SOPs =====
  for (const section of ERP_MANUAL_SECTIONS) {
    doc.addPage();
    doc.setFillColor(15, 34, 61);
    doc.rect(0, 0, pageW, 18, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.text(section.title, 14, 9);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.2);
    doc.setTextColor(203, 213, 225);
    doc.text(section.description, 14, 14.5);

    autoTable(doc, {
      startY: 23,
      head: [['Module', 'Who Uses / Purpose', 'Step-by-Step How to Enter & Use', 'Key Tip']],
      body: section.modules.map((m) => [
        m.title,
        `Users: ${m.whoUses}\n\n${m.purpose}`,
        m.steps.map((s, i) => `${i + 1}. ${s}`).join('\n'),
        m.importantTip,
      ]),
      theme: 'grid',
      headStyles: { fillColor: [15, 118, 110], textColor: 255, fontSize: 8 },
      bodyStyles: { fontSize: 7.6, textColor: [30, 41, 59], cellPadding: 2.6, valign: 'top' },
      columnStyles: {
        0: { cellWidth: 28, fontStyle: 'bold', textColor: [15, 34, 61] },
        1: { cellWidth: 44 },
        2: { cellWidth: 78 },
        3: { cellWidth: 32, fillColor: [248, 250, 252] },
      },
      margin: { left: 14, right: 14, bottom: 16 },
    });
  }

  // ===== PAGE NUMBERS & FOOTERS =====
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p += 1) {
    doc.setPage(p);
    if (p === 1) continue;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.line(14, pageH - 11, pageW - 14, pageH - 11);
    doc.text('Ayngaran Apparels ERP — Official User Manual & SOP Guide', 14, pageH - 6.5);
    doc.text(`Page ${p} of ${totalPages}`, pageW - 14, pageH - 6.5, { align: 'right' });
  }

  doc.save('Ayngaran_Apparels_ERP_User_Manual.pdf');
}

export function downloadUserManualCsv(): void {
  const rows: Array<Record<string, unknown>> = [];
  for (const section of ERP_MANUAL_SECTIONS) {
    for (const m of section.modules) {
      rows.push({
        Section: section.title,
        Module: m.title,
        'Who Uses': m.whoUses,
        Purpose: m.purpose,
        'Step-by-Step Instructions': m.steps.map((s, i) => `${i + 1}. ${s}`).join(' | '),
        'Key Tip': m.importantTip,
      });
    }
  }
  exportToCsv('Ayngaran_Apparels_ERP_SOP_Checklist.csv', rows);
}
