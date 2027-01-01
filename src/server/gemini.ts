import { GoogleGenAI } from '@google/genai';

function getGeminiClient() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in the server environment.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function getErrStatus(err: unknown): number | undefined {
  const e = err as { status?: number; statusCode?: number; cause?: { statusCode?: number } };
  return e?.status ?? e?.statusCode ?? e?.cause?.statusCode;
}

function getCleanErrMessage(err: unknown): string {
  const e = err as { error?: { error?: { message?: string } }; message?: string };
  return e?.error?.error?.message || e?.message || 'AI document extraction failed.';
}

function isRetryableStatus(status?: number): boolean {
  return status === 429 || status === 500 || status === 502 || status === 503 || status === 504;
}

function parseJsonSafe<T>(raw: string): T {
  const trimmed = raw.trim();
  const unfenced = trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();
  return JSON.parse(unfenced) as T;
}

async function createInteractionWithFallback(
  ai: GoogleGenAI,
  params: Omit<Parameters<GoogleGenAI['interactions']['create']>[0], 'model'>,
  models: string[],
): Promise<{ output_text?: string }> {
  let lastErr: unknown;
  for (let i = 0; i < models.length; i++) {
    const model = models[i];
    try {
      const result = await ai.interactions.create({
        ...params,
        model,
        store: false,
      } as Parameters<GoogleGenAI['interactions']['create']>[0]);
      return result as { output_text?: string };
    } catch (err) {
      lastErr = err;
      const status = getErrStatus(err);
      if (isRetryableStatus(status) && i < models.length - 1) {
        await new Promise((r) => setTimeout(r, 400));
        continue;
      }
      if (!isRetryableStatus(status)) {
        break;
      }
    }
  }
  const status = getErrStatus(lastErr);
  const cleanMsg =
    status === 503
      ? 'Document extraction service is temporarily busy. Please try again in a few seconds.'
      : status === 429
        ? 'AI usage quota reached temporarily. Please wait a moment and try again.'
        : getCleanErrMessage(lastErr);
  const wrapped = new Error(cleanMsg) as Error & { status?: number };
  wrapped.status = status && status >= 400 && status < 600 ? status : 500;
  throw wrapped;
}

export interface ExtractedOcrResult {
  supplierName: string;
  invoiceNumber: string;
  invoiceDate: string;
  currency: string;
  subtotal: number;
  taxAmount: number;
  totalAmount: number;
  confidenceScore: number;
  items: Array<{
    itemCode: string;
    description: string;
    qty: number;
    unit: string;
    unitPrice: number;
    amount: number;
  }>;
  rawText: string;
  warnings: string[];
}

export async function extractDocumentWithGemini(
  base64Data: string,
  mimeType: string,
  docType: string,
): Promise<ExtractedOcrResult> {
  const ai = getGeminiClient();

  const supportedMime = mimeType === 'application/pdf' ? 'document' : 'image';
  const prompt = `You are an expert garment manufacturing ERP document OCR parser for Ayngaran Apparels (Tiruppur, India).
Document type hint: ${docType}.

Extract all visible structured billing, invoice, PO, challan, or packing list details accurately.
- Never fabricate missing numbers; use 0 for numeric fields not clearly visible and "" for missing text fields.
- Include line items with item code (if present), description, quantity, unit (kg, m, pcs, cones, cartons, etc.), unit price, and line total.
- Provide a realistic confidenceScore between 0 and 100 reflecting legibility and completeness.
- List any ambiguities or illegible areas in warnings.`;

  const interaction = await createInteractionWithFallback(
    ai,
    {
      input: [
        supportedMime === 'document'
          ? {
              type: 'document' as const,
              mime_type: mimeType,
              data: base64Data,
            }
          : {
              type: 'image' as const,
              mime_type: mimeType,
              data: base64Data,
            },
        {
          type: 'text' as const,
          text: prompt,
        },
      ],
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            supplierName: { type: 'string' },
            invoiceNumber: { type: 'string' },
            invoiceDate: { type: 'string', description: 'YYYY-MM-DD if visible' },
            currency: { type: 'string', description: 'INR, USD, EUR, etc.' },
            subtotal: { type: 'number' },
            taxAmount: { type: 'number' },
            totalAmount: { type: 'number' },
            confidenceScore: { type: 'number' },
            items: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  itemCode: { type: 'string' },
                  description: { type: 'string' },
                  qty: { type: 'number' },
                  unit: { type: 'string' },
                  unitPrice: { type: 'number' },
                  amount: { type: 'number' },
                },
                required: ['itemCode', 'description', 'qty', 'unit', 'unitPrice', 'amount'],
              },
            },
            rawText: { type: 'string' },
            warnings: {
              type: 'array',
              items: { type: 'string' },
            },
          },
          required: [
            'supplierName',
            'invoiceNumber',
            'invoiceDate',
            'currency',
            'subtotal',
            'taxAmount',
            'totalAmount',
            'confidenceScore',
            'items',
            'rawText',
            'warnings',
          ],
        },
      },
    },
    ['gemini-3.5-flash-lite', 'gemini-helium'],
  );

  const text = interaction.output_text?.trim();
  if (!text) {
    throw new Error('AI OCR did not return structured output. Please try a clearer image or PDF.');
  }
  return parseJsonSafe<ExtractedOcrResult>(text);
}

export interface ExtractedSupplierBillLine {
  itemCode: string;
  description: string;
  hsnSac: string;
  qty: number;
  uom: string;
  rate: number;
  discount: number;
  taxableAmount: number;
  cgstPct: number;
  cgstAmount: number;
  sgstPct: number;
  sgstAmount: number;
  igstPct: number;
  igstAmount: number;
  lineTotal: number;
}

export interface ExtractedSupplierBillResult {
  supplierName: string;
  supplierCode: string;
  supplierGstin: string;
  supplierAddress: string;
  paymentTerms: string;
  invoiceNumber: string;
  invoiceDate: string;
  dueDate: string;
  poReferences: string[];
  currency: string;
  pageCount: number;
  subtotal: number;
  discountAmount: number;
  taxableAmount: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  freightAmount: number;
  otherCharges: number;
  roundOff: number;
  totalInvoiceAmount: number;
  netPayableAmount: number;
  suggestedCategory: string;
  isServiceBill: boolean;
  confidenceScore: number;
  unclearFields: string[];
  warnings: string[];
  items: ExtractedSupplierBillLine[];
  rawText: string;
}

export async function extractSupplierBillWithGemini(
  base64Data: string,
  mimeType: string,
  fileName: string,
): Promise<ExtractedSupplierBillResult> {
  const ai = getGeminiClient();
  const isPdf = mimeType === 'application/pdf';
  const prompt = `You are a strict GST accounting & supplier invoice OCR extractor for Ayngaran Apparels (Tiruppur, Tamil Nadu, India — garment manufacturing ERP).
File name: ${fileName}.

Extract EVERY visible supplier invoice field from ALL pages of this document accurately:
1. Supplier details: supplierName, supplierCode (if printed), supplierGstin (15-char Indian GSTIN if visible), supplierAddress, paymentTerms.
2. Invoice header: invoiceNumber, invoiceDate (YYYY-MM-DD), dueDate (YYYY-MM-DD if stated), poReferences (array of any PO numbers referenced e.g. ["PO-2026-001"]), currency (default "INR" only if ₹/INR/Rs visible else ""), pageCount.
3. Line items array: itemCode, description, hsnSac, qty, uom (kg, m, pcs, cones, cartons, nos, etc.), rate, discount, taxableAmount, cgstPct, cgstAmount, sgstPct, sgstAmount, igstPct, igstAmount, lineTotal.
4. Invoice totals: subtotal, discountAmount, taxableAmount, cgstAmount, sgstAmount, igstAmount, freightAmount, otherCharges, roundOff, totalInvoiceAmount, netPayableAmount.
5. Classification hint: suggestedCategory (one of: Fabric, Yarn, Knitting, Dyeing, Printing, Embroidery, Accessories, Labels, Packing Materials, Cartons, Transport, Job Work, Maintenance, Machinery, Administration, Other Expenses) and isServiceBill (true only if it is a job work/service/freight/maintenance/consultancy invoice without physical store material).
6. STRICT INTEGRITY RULES:
   - NEVER assume, calculate, or invent missing invoice numbers, dates, quantities, rates, GST values, or totals.
   - If a field is blank, blurry, cropped, handwritten and uncertain, or illegible, output "" (for text) or 0 (for numbers) AND add the exact field key name to unclearFields (e.g. ["invoiceNumber", "supplierGstin", "cgstAmount", "items[0].rate"]).
   - Provide confidenceScore between 0 and 100 based on legibility and completeness.
   - Add human-readable ambiguities in warnings.`;

  const interaction = await createInteractionWithFallback(
    ai,
    {
      input: [
        isPdf
          ? { type: 'document' as const, mime_type: mimeType, data: base64Data }
          : { type: 'image' as const, mime_type: mimeType, data: base64Data },
        { type: 'text' as const, text: prompt },
      ],
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            supplierName: { type: 'string' },
            supplierCode: { type: 'string' },
            supplierGstin: { type: 'string' },
            supplierAddress: { type: 'string' },
            paymentTerms: { type: 'string' },
            invoiceNumber: { type: 'string' },
            invoiceDate: { type: 'string' },
            dueDate: { type: 'string' },
            poReferences: { type: 'array', items: { type: 'string' } },
            currency: { type: 'string' },
            pageCount: { type: 'number' },
            subtotal: { type: 'number' },
            discountAmount: { type: 'number' },
            taxableAmount: { type: 'number' },
            cgstAmount: { type: 'number' },
            sgstAmount: { type: 'number' },
            igstAmount: { type: 'number' },
            freightAmount: { type: 'number' },
            otherCharges: { type: 'number' },
            roundOff: { type: 'number' },
            totalInvoiceAmount: { type: 'number' },
            netPayableAmount: { type: 'number' },
            suggestedCategory: { type: 'string' },
            isServiceBill: { type: 'boolean' },
            confidenceScore: { type: 'number' },
            unclearFields: { type: 'array', items: { type: 'string' } },
            warnings: { type: 'array', items: { type: 'string' } },
            items: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  itemCode: { type: 'string' },
                  description: { type: 'string' },
                  hsnSac: { type: 'string' },
                  qty: { type: 'number' },
                  uom: { type: 'string' },
                  rate: { type: 'number' },
                  discount: { type: 'number' },
                  taxableAmount: { type: 'number' },
                  cgstPct: { type: 'number' },
                  cgstAmount: { type: 'number' },
                  sgstPct: { type: 'number' },
                  sgstAmount: { type: 'number' },
                  igstPct: { type: 'number' },
                  igstAmount: { type: 'number' },
                  lineTotal: { type: 'number' },
                },
                required: [
                  'itemCode',
                  'description',
                  'hsnSac',
                  'qty',
                  'uom',
                  'rate',
                  'discount',
                  'taxableAmount',
                  'cgstPct',
                  'cgstAmount',
                  'sgstPct',
                  'sgstAmount',
                  'igstPct',
                  'igstAmount',
                  'lineTotal',
                ],
              },
            },
            rawText: { type: 'string' },
          },
          required: [
            'supplierName',
            'supplierCode',
            'supplierGstin',
            'supplierAddress',
            'paymentTerms',
            'invoiceNumber',
            'invoiceDate',
            'dueDate',
            'poReferences',
            'currency',
            'pageCount',
            'subtotal',
            'discountAmount',
            'taxableAmount',
            'cgstAmount',
            'sgstAmount',
            'igstAmount',
            'freightAmount',
            'otherCharges',
            'roundOff',
            'totalInvoiceAmount',
            'netPayableAmount',
            'suggestedCategory',
            'isServiceBill',
            'confidenceScore',
            'unclearFields',
            'warnings',
            'items',
            'rawText',
          ],
        },
      },
    },
    ['gemini-helium', 'gemini-3.5-flash-lite'],
  );

  const text = interaction.output_text?.trim();
  if (!text) {
    throw new Error('AI extraction did not return structured invoice data. Please verify the uploaded file clarity.');
  }
  return parseJsonSafe<ExtractedSupplierBillResult>(text);
}

export interface ExtractedBuyerOrderResult {
  buyerName: string;
  buyerContact: string;
  buyerEmail: string;
  buyerPhone: string;
  buyerCountry: string;
  buyerAddress: string;
  paymentTerms: string;
  buyerPoNumber: string;
  styleNumber: string;
  description: string;
  category: string;
  fabricComposition: string;
  gsm: number;
  colour: string;
  sizeRatio: string;
  orderQty: number;
  unitPrice: number;
  currency: string;
  deliveryDate: string;
  shipmentDate: string;
  merchandiserName: string;
  notes: string;
  confidenceScore: number;
  items: Array<{
    styleNumber: string;
    colour: string;
    size: string;
    qty: number;
    unitPrice: number;
  }>;
  warnings: string[];
}

export async function extractBuyerOrderSheetWithGemini(
  base64Data: string,
  mimeType: string,
): Promise<ExtractedBuyerOrderResult> {
  const ai = getGeminiClient();
  const isPdf = mimeType === 'application/pdf';
  const prompt = `You are an expert garment export merchandising document parser for Ayngaran Apparels (Tiruppur, India).
Analyze this Buyer Order Sheet / Buyer Purchase Order document and extract every buyer and garment order detail accurately.

Rules:
- Never fabricate missing data: use "" for missing text fields and 0 for missing numeric fields.
- buyerName: Buyer company / brand name.
- buyerContact, buyerEmail, buyerPhone, buyerCountry, buyerAddress, paymentTerms: extract from buyer/bill-to/ship-to header or footer if present.
- buyerPoNumber: Buyer's PO / Order Reference number.
- styleNumber, description, category (e.g., T-Shirt, Polo, Hoodie, Jogger, Dress, Kids Wear), fabricComposition, gsm (numeric GSM), colour (comma-separated if multiple), sizeRatio (e.g., S:1 M:2 L:2 XL:1).
- orderQty: total order quantity in pcs (sum of size/colour breakdown if explicitly shown).
- unitPrice: unit FOB/selling price per piece (if multiple, average or primary style price).
- currency: ISO code like USD, EUR, GBP, INR. Default "" if not visible.
- deliveryDate / shipmentDate: format as YYYY-MM-DD when identifiable.
- items: detailed colour/size breakdown rows if present (each with styleNumber, colour, size, qty, unitPrice). If only a colour summary exists, include one row per colour/size.
- confidenceScore: realistic 0-100 score reflecting legibility and completeness.
- warnings: note any missing mandatory fields, ambiguous currencies, or illegible tables.`;

  const interaction = await createInteractionWithFallback(
    ai,
    {
      input: [
        isPdf
          ? {
              type: 'document' as const,
              mime_type: mimeType,
              data: base64Data,
            }
          : {
              type: 'image' as const,
              mime_type: mimeType,
              data: base64Data,
            },
        {
          type: 'text' as const,
          text: prompt,
        },
      ],
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            buyerName: { type: 'string' },
            buyerContact: { type: 'string' },
            buyerEmail: { type: 'string' },
            buyerPhone: { type: 'string' },
            buyerCountry: { type: 'string' },
            buyerAddress: { type: 'string' },
            paymentTerms: { type: 'string' },
            buyerPoNumber: { type: 'string' },
            styleNumber: { type: 'string' },
            description: { type: 'string' },
            category: { type: 'string' },
            fabricComposition: { type: 'string' },
            gsm: { type: 'number' },
            colour: { type: 'string' },
            sizeRatio: { type: 'string' },
            orderQty: { type: 'number' },
            unitPrice: { type: 'number' },
            currency: { type: 'string' },
            deliveryDate: { type: 'string' },
            shipmentDate: { type: 'string' },
            merchandiserName: { type: 'string' },
            notes: { type: 'string' },
            confidenceScore: { type: 'number' },
            items: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  styleNumber: { type: 'string' },
                  colour: { type: 'string' },
                  size: { type: 'string' },
                  qty: { type: 'number' },
                  unitPrice: { type: 'number' },
                },
                required: ['styleNumber', 'colour', 'size', 'qty', 'unitPrice'],
              },
            },
            warnings: {
              type: 'array',
              items: { type: 'string' },
            },
          },
          required: [
            'buyerName',
            'buyerContact',
            'buyerEmail',
            'buyerPhone',
            'buyerCountry',
            'buyerAddress',
            'paymentTerms',
            'buyerPoNumber',
            'styleNumber',
            'description',
            'category',
            'fabricComposition',
            'gsm',
            'colour',
            'sizeRatio',
            'orderQty',
            'unitPrice',
            'currency',
            'deliveryDate',
            'shipmentDate',
            'merchandiserName',
            'notes',
            'confidenceScore',
            'items',
            'warnings',
          ],
        },
      },
    },
    ['gemini-3.5-flash-lite', 'gemini-helium'],
  );

  const text = interaction.output_text?.trim();
  if (!text) {
    throw new Error('Could not extract buyer order sheet details. Please try a clearer PDF or image.');
  }
  return parseJsonSafe<ExtractedBuyerOrderResult>(text);
}

export interface ExtractedBuyerProfileResult {
  companyName: string;
  contactPerson: string;
  email: string;
  phone: string;
  country: string;
  billingAddress: string;
  shippingAddress: string;
  paymentTerms: string;
  currency: string;
  requirements: string;
  confidenceScore: number;
  warnings: string[];
}

export async function extractBuyerDetailsWithGemini(
  base64Data: string,
  mimeType: string,
): Promise<ExtractedBuyerProfileResult> {
  const ai = getGeminiClient();
  const isPdf = mimeType === 'application/pdf';
  const prompt = `You are an expert garment export ERP data-entry parser for Ayngaran Apparels (Tiruppur, India).
Extract all buyer company and contact details from this document (which may be a visiting card / business card, buyer registration form, company profile PDF, letterhead, email screenshot, or buyer PO/order sheet).

Rules:
- Never fabricate missing information: use "" for missing text fields.
- companyName: Buyer company / brand name (if this is a PO from a buyer to Ayngaran Apparels, extract the BUYER company, not Ayngaran Apparels).
- contactPerson: Primary buyer contact / merchandiser / sourcing manager name.
- email: Primary email address.
- phone: Phone / mobile / WhatsApp number with country code if visible.
- country: Buyer's country (infer clearly from address/phone code only if unambiguous).
- billingAddress: Registered / billing / office address.
- shippingAddress: Delivery / warehouse / shipping address (leave "" if same/not separately listed).
- paymentTerms: Payment terms such as LC 60 Days, TT Advance, Net 30 Days, etc., if mentioned.
- currency: ISO code (USD, EUR, GBP, INR, AED, etc.) if visible; otherwise "".
- requirements: Any notable buyer compliance, testing, packaging, labelling, AQL, certification (GOTS, OEKO-TEX, BSCI, SEDEX), or special requirements.
- confidenceScore: realistic 0-100 score reflecting legibility and completeness.
- warnings: note any ambiguous fields, illegible text, or missing contact details.`;

  const interaction = await createInteractionWithFallback(
    ai,
    {
      input: [
        isPdf
          ? {
              type: 'document' as const,
              mime_type: mimeType,
              data: base64Data,
            }
          : {
              type: 'image' as const,
              mime_type: mimeType,
              data: base64Data,
            },
        {
          type: 'text' as const,
          text: prompt,
        },
      ],
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            companyName: { type: 'string' },
            contactPerson: { type: 'string' },
            email: { type: 'string' },
            phone: { type: 'string' },
            country: { type: 'string' },
            billingAddress: { type: 'string' },
            shippingAddress: { type: 'string' },
            paymentTerms: { type: 'string' },
            currency: { type: 'string' },
            requirements: { type: 'string' },
            confidenceScore: { type: 'number' },
            warnings: {
              type: 'array',
              items: { type: 'string' },
            },
          },
          required: [
            'companyName',
            'contactPerson',
            'email',
            'phone',
            'country',
            'billingAddress',
            'shippingAddress',
            'paymentTerms',
            'currency',
            'requirements',
            'confidenceScore',
            'warnings',
          ],
        },
      },
    },
    ['gemini-3.5-flash-lite', 'gemini-helium'],
  );

  const text = interaction.output_text?.trim();
  if (!text) {
    throw new Error('Could not extract buyer details. Please try a clearer PDF or image.');
  }
  return parseJsonSafe<ExtractedBuyerProfileResult>(text);
}

export interface ExtractedSupplierProfileItem {
  companyName: string;
  category: string;
  subCategories: string[];
  contactPerson: string;
  email: string;
  phone: string;
  gstNumber: string;
  panNumber: string;
  bankName: string;
  bankAccountNo: string;
  bankIfsc: string;
  city: string;
  address: string;
  paymentTerms: string;
  currency: string;
  rating: number;
  status: string;
  notes: string;
}

export interface ExtractedSupplierSheetResult {
  suppliers: ExtractedSupplierProfileItem[];
  confidenceScore: number;
  warnings: string[];
}

export async function extractSupplierSheetWithGemini(
  base64Data: string,
  mimeType: string,
): Promise<ExtractedSupplierSheetResult> {
  const ai = getGeminiClient();
  const isPdf = mimeType === 'application/pdf';
  const prompt = `You are an expert garment manufacturing ERP data-entry parser for Ayngaran Apparels (Tiruppur, India).
Analyze this Supplier document (which may be a single supplier profile / vendor registration form / GST certificate / letterhead / visiting card / invoice, OR a multi-supplier list / table / directory sheet PDF) and extract EVERY supplier record accurately.

Rules:
- Never fabricate missing information: use "" for missing text fields, [] for empty arrays, and 0 for missing rating (the ERP defaults 0 to 4.5).
- If the document is a supplier invoice/bill/letterhead from a vendor to Ayngaran Apparels, extract the SUPPLIER/VENDOR company, NOT Ayngaran Apparels.
- If the document contains a table or list of multiple suppliers, return ALL supplier rows in the "suppliers" array.
- companyName: Supplier / vendor / mill / job-work unit company name.
- category: Best match strictly from: "Fabric", "Trims", "Packing", "Printing", "Embroidery", "Washing", "Job Work", "Other".
- subCategories: Array of fabric processes (e.g., "Yarn Purchase", "Knitting", "Heat Setting", "Compacting", "Dyeing", "Yarn Dyeing", "Stenter Finish", "Bio-Wash / Enzyme Wash") OR trim items (e.g., "Main Label", "Size Label", "Care Label", "Hangtag", "Sewing Thread", "Button", "Zipper", "Elastic", "Polybag", "Master Carton & Packing Tape") OR other specializations clearly shown.
- contactPerson: Primary contact / owner / manager / sales person name.
- email: Email address.
- phone: Phone / mobile / WhatsApp number.
- gstNumber: Indian GSTIN (15-character format) or tax registration number if visible.
- panNumber: Indian PAN (10-character format) if visible; otherwise "".
- bankName: Bank name (e.g., HDFC Bank, SBI, Karur Vysya Bank) if visible.
- bankAccountNo: Bank account number if visible.
- bankIfsc: IFSC code (11-character format) if visible.
- city: City / town (e.g., "Tiruppur", "Erode", "Coimbatore", "Karur").
- address: Full registered / factory / billing address.
- paymentTerms: Payment terms such as "Net 30 Days", "Net 45 Days", "Advance", "Against Delivery", etc., if mentioned.
- currency: ISO code ("INR", "USD", "EUR", "GBP", "AED") if visible; otherwise "".
- rating: Numeric rating between 1 and 5 if printed; otherwise 0.
- status: "Active" if marked active/approved/verified, "Inactive" if marked inactive/blocked/blacklisted/closed/hold, otherwise "".
- notes: Any extra remarks, MSME/certifications (GOTS, OEKO-TEX), or status notes.
- confidenceScore: Realistic 0-100 score reflecting legibility and completeness.
- warnings: List any ambiguous fields, illegible cells, missing GST/contact details, or rows skipped.`;

  const interaction = await createInteractionWithFallback(
    ai,
    {
      input: [
        isPdf
          ? {
              type: 'document' as const,
              mime_type: mimeType,
              data: base64Data,
            }
          : {
              type: 'image' as const,
              mime_type: mimeType,
              data: base64Data,
            },
        {
          type: 'text' as const,
          text: prompt,
        },
      ],
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            suppliers: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  companyName: { type: 'string' },
                  category: { type: 'string' },
                  subCategories: {
                    type: 'array',
                    items: { type: 'string' },
                  },
                  contactPerson: { type: 'string' },
                  email: { type: 'string' },
                  phone: { type: 'string' },
                  gstNumber: { type: 'string' },
                  panNumber: { type: 'string' },
                  bankName: { type: 'string' },
                  bankAccountNo: { type: 'string' },
                  bankIfsc: { type: 'string' },
                  city: { type: 'string' },
                  address: { type: 'string' },
                  paymentTerms: { type: 'string' },
                  currency: { type: 'string' },
                  rating: { type: 'number' },
                  status: { type: 'string' },
                  notes: { type: 'string' },
                },
                required: [
                  'companyName',
                  'category',
                  'subCategories',
                  'contactPerson',
                  'email',
                  'phone',
                  'gstNumber',
                  'panNumber',
                  'bankName',
                  'bankAccountNo',
                  'bankIfsc',
                  'city',
                  'address',
                  'paymentTerms',
                  'currency',
                  'rating',
                  'status',
                  'notes',
                ],
              },
            },
            confidenceScore: { type: 'number' },
            warnings: {
              type: 'array',
              items: { type: 'string' },
            },
          },
          required: ['suppliers', 'confidenceScore', 'warnings'],
        },
      },
    },
    ['gemini-3.5-flash-lite', 'gemini-helium'],
  );

  const text = interaction.output_text?.trim();
  if (!text) {
    throw new Error('Could not extract supplier details. Please try a clearer PDF or image.');
  }
  return parseJsonSafe<ExtractedSupplierSheetResult>(text);
}

export interface ExtractedCostingSheetResult {
  styleNumber: string;
  linkedOrderNo: string;
  buyerName: string;
  description: string;
  currency: string;
  orderQty: number;
  profitMarginPct: number;
  fobPrice: number;
  fabricItems: Array<{
    fabricType: string;
    composition: string;
    gsm: number;
    width: string;
    consumption: number;
    wastagePct: number;
    rate: number;
  }>;
  trimsItems: Array<{
    name: string;
    qty: number;
    rate: number;
  }>;
  printingItems: Array<{
    name: string;
    qty: number;
    rate: number;
  }>;
  manufacturingItems: Array<{
    stage: string;
    rate: number;
  }>;
  otherCosts: Array<{
    stage: string;
    rate: number;
  }>;
  notes: string;
  confidenceScore: number;
  warnings: string[];
}

export async function extractCostingSheetWithGemini(
  base64Data: string,
  mimeType: string,
): Promise<ExtractedCostingSheetResult> {
  const ai = getGeminiClient();
  const isPdf = mimeType === 'application/pdf';
  const prompt = `You are an expert garment costing engineer and merchandising parser for Ayngaran Apparels (Tiruppur, India).
Analyze this Garment Costing Sheet (PDF or image) and extract EVERY costing detail accurately into structured sections.

Rules:
- Never fabricate missing numbers: use 0 for numeric fields not clearly visible and "" for missing text fields.
- styleNumber: Style / Article / Ref code.
- linkedOrderNo: Internal order number or buyer PO number if visible.
- buyerName: Buyer / brand name if visible.
- description: Garment description (e.g., Crew Neck Tee, Polo, Hoodie, etc.).
- currency: ISO code (INR, USD, EUR, GBP). Default "" if unclear.
- orderQty: Order quantity in pieces (0 if not stated).
- profitMarginPct: Profit / markup percentage (0 if not stated).
- fobPrice: Quoted FOB / final selling price per garment (0 if not stated).
- fabricItems: Every fabric row (body fabric, rib, collar, cuff, lining, etc.). Extract fabricType, composition, gsm (numeric), width (string e.g. "180 cm"), consumption (numeric per garment in kg or metre), wastagePct (numeric %, e.g. 8 for 8%), and rate (per kg/metre). If only a total fabric cost per garment is shown without consumption/rate breakdown, set consumption=1, wastagePct=0, rate=<costPerGarment>.
- trimsItems: Every trim & accessory row (main label, size label, care label, hangtag, price tag, thread, buttons, zipper, elastic, drawcord, polybag, carton, etc.). Extract name, qty (per garment, default 1 if only amount shown), and rate (unit price or cost per garment if qty=1).
- printingItems: Every printing / embroidery / washing artwork row (screen print, digital print, sublimation, embroidery, etc.). Extract name, qty (default 1 if only amount shown), and rate.
- manufacturingItems: Every CM / manufacturing / job work stage (cutting, sewing/CM, finishing, washing, ironing, packing, etc.) with stage and rate (per garment).
- otherCosts: Every other cost row (testing, inspection, transport, freight, overhead, commission, wastage surcharge, etc.) with stage and rate (per garment).
- notes: Any important remarks, payment terms, validity, or buyer specs printed on the costing sheet.
- confidenceScore: Realistic 0-100 score reflecting legibility and completeness.
- warnings: List any ambiguous numbers, unclear currencies, unit assumptions, or illegible areas.`;

  const interaction = await createInteractionWithFallback(
    ai,
    {
      input: [
        isPdf
          ? {
              type: 'document' as const,
              mime_type: mimeType,
              data: base64Data,
            }
          : {
              type: 'image' as const,
              mime_type: mimeType,
              data: base64Data,
            },
        {
          type: 'text' as const,
          text: prompt,
        },
      ],
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            styleNumber: { type: 'string' },
            linkedOrderNo: { type: 'string' },
            buyerName: { type: 'string' },
            description: { type: 'string' },
            currency: { type: 'string' },
            orderQty: { type: 'number' },
            profitMarginPct: { type: 'number' },
            fobPrice: { type: 'number' },
            fabricItems: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  fabricType: { type: 'string' },
                  composition: { type: 'string' },
                  gsm: { type: 'number' },
                  width: { type: 'string' },
                  consumption: { type: 'number' },
                  wastagePct: { type: 'number' },
                  rate: { type: 'number' },
                },
                required: ['fabricType', 'composition', 'gsm', 'width', 'consumption', 'wastagePct', 'rate'],
              },
            },
            trimsItems: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  name: { type: 'string' },
                  qty: { type: 'number' },
                  rate: { type: 'number' },
                },
                required: ['name', 'qty', 'rate'],
              },
            },
            printingItems: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  name: { type: 'string' },
                  qty: { type: 'number' },
                  rate: { type: 'number' },
                },
                required: ['name', 'qty', 'rate'],
              },
            },
            manufacturingItems: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  stage: { type: 'string' },
                  rate: { type: 'number' },
                },
                required: ['stage', 'rate'],
              },
            },
            otherCosts: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  stage: { type: 'string' },
                  rate: { type: 'number' },
                },
                required: ['stage', 'rate'],
              },
            },
            notes: { type: 'string' },
            confidenceScore: { type: 'number' },
            warnings: {
              type: 'array',
              items: { type: 'string' },
            },
          },
          required: [
            'styleNumber',
            'linkedOrderNo',
            'buyerName',
            'description',
            'currency',
            'orderQty',
            'profitMarginPct',
            'fobPrice',
            'fabricItems',
            'trimsItems',
            'printingItems',
            'manufacturingItems',
            'otherCosts',
            'notes',
            'confidenceScore',
            'warnings',
          ],
        },
      },
    },
    ['gemini-3.5-flash-lite', 'gemini-helium'],
  );

  const text = interaction.output_text?.trim();
  if (!text) {
    throw new Error('Could not extract costing sheet details. Please try a clearer PDF or image.');
  }
  return parseJsonSafe<ExtractedCostingSheetResult>(text);
}

export async function generateManagementInsightWithGemini(
  summaryContext: string,
  question?: string,
): Promise<string> {
  const ai = getGeminiClient();
  const prompt = question?.trim()
    ? `Live Ayngaran Apparels ERP snapshot:\n${summaryContext}\n\nManagement question: ${question.trim()}\nProvide a concise, actionable operational analysis in plain business English with concrete figures from the snapshot. Use short bullet points.`
    : `Live Ayngaran Apparels ERP snapshot:\n${summaryContext}\n\nProvide a concise executive brief highlighting: 1) Key bottlenecks or risks (low stock, overdue samples, open quality CAP, receivables/payables), 2) Production & order pacing, 3) 3 immediate recommended actions for the Managing Director.`;

  const interaction = await createInteractionWithFallback(
    ai,
    {
      system_instruction:
        'You are an executive operations analyst for Ayngaran Apparels, a garment manufacturer in Tiruppur, India. Be concise, quantitative, and strictly grounded in the provided ERP metrics. Never invent numbers.',
      input: prompt,
    },
    ['gemini-helium', 'gemini-3.5-flash-lite'],
  );

  return interaction.output_text?.trim() || 'Unable to generate insight from current data.';
}
