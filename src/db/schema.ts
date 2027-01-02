import {
  boolean,
  doublePrecision,
  index,
  integer,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  username: text('username'),
  passwordHash: text('password_hash').notNull().default(''),
  email: text('email').notNull(),
  fullName: text('full_name').notNull().default(''),
  role: text('role').notNull().default('Merchandiser'),
  department: text('department').notNull().default('Merchandising'),
  buyerId: integer('buyer_id'),
  assignedBuyerIds: text('assigned_buyer_ids').notNull().default('[]'),
  supplierId: integer('supplier_id'),
  authProvider: text('auth_provider').notNull().default('google'),
  isActive: boolean('is_active').notNull().default(true),
  mustChangePassword: boolean('must_change_password').notNull().default(false),
  lastLoginAt: timestamp('last_login_at'),
  lastLogoutAt: timestamp('last_logout_at'),
  lastSeenIp: text('last_seen_ip').notNull().default(''),
  lastDevice: text('last_device').notNull().default(''),
  version: integer('version').notNull().default(1),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// Per-user module permission overrides (layered on top of role_permissions)
export const userPermissions = pgTable(
  'user_permissions',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    moduleKey: text('module_key').notNull(),
    canView: boolean('can_view').notNull().default(false),
    canCreate: boolean('can_create').notNull().default(false),
    canEdit: boolean('can_edit').notNull().default(false),
    canApprove: boolean('can_approve').notNull().default(false),
    canDelete: boolean('can_delete').notNull().default(false),
    canExport: boolean('can_export').notNull().default(false),
    updatedBy: text('updated_by').notNull().default(''),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('user_module_perm_idx').on(table.userId, table.moduleKey)],
);

// Concurrent multi-device sessions & complete login/logout history
export const userSessions = pgTable(
  'user_sessions',
  {
    id: serial('id').primaryKey(),
    sessionId: text('session_id').notNull().unique(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    username: text('username').notNull().default(''),
    userRole: text('user_role').notNull().default(''),
    deviceInfo: text('device_info').notNull().default(''),
    ipAddress: text('ip_address').notNull().default(''),
    loginAt: timestamp('login_at').defaultNow().notNull(),
    lastActivityAt: timestamp('last_activity_at').defaultNow().notNull(),
    logoutAt: timestamp('logout_at'),
    expiresAt: timestamp('expires_at').notNull(),
    status: text('status').notNull().default('Active'), // 'Active' | 'Logged Out' | 'Revoked' | 'Expired'
  },
  (table) => [
    index('user_sessions_user_idx').on(table.userId),
    index('user_sessions_status_idx').on(table.status),
  ],
);

// Single-use expiring password reset tokens (raw token is NEVER stored — only SHA-256 hash)
export const passwordResetTokens = pgTable(
  'password_reset_tokens',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    tokenHash: text('token_hash').notNull().unique(),
    createdByUserId: integer('created_by_user_id'),
    expiresAt: timestamp('expires_at').notNull(),
    usedAt: timestamp('used_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('password_reset_tokens_user_idx').on(table.userId)],
);

export const rolePermissions = pgTable(
  'role_permissions',
  {
    id: serial('id').primaryKey(),
    role: text('role').notNull(),
    moduleKey: text('module_key').notNull(),
    canView: boolean('can_view').notNull().default(false),
    canCreate: boolean('can_create').notNull().default(false),
    canEdit: boolean('can_edit').notNull().default(false),
    canApprove: boolean('can_approve').notNull().default(false),
    canDelete: boolean('can_delete').notNull().default(false),
    canExport: boolean('can_export').notNull().default(false),
  },
  (table) => [uniqueIndex('role_module_idx').on(table.role, table.moduleKey)],
);

export const activityLogs = pgTable('activity_logs', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
  userEmail: text('user_email').notNull(),
  userRole: text('user_role').notNull().default(''),
  moduleKey: text('module_key').notNull(),
  action: text('action').notNull(),
  entityType: text('entity_type').notNull().default(''),
  entityId: text('entity_id').notNull().default(''),
  details: text('details').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const buyers = pgTable('buyers', {
  id: serial('id').primaryKey(),
  buyerCode: text('buyer_code').notNull().unique(),
  companyName: text('company_name').notNull(),
  contactPerson: text('contact_person').notNull().default(''),
  email: text('email').notNull().default(''),
  phone: text('phone').notNull().default(''),
  billingAddress: text('billing_address').notNull().default(''),
  shippingAddress: text('shipping_address').notNull().default(''),
  country: text('country').notNull().default('India'),
  paymentTerms: text('payment_terms').notNull().default('LC 60 Days'),
  currency: text('currency').notNull().default('USD'),
  merchandiserName: text('merchandiser_name').notNull().default(''),
  requirements: text('requirements').notNull().default(''),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const suppliers = pgTable('suppliers', {
  id: serial('id').primaryKey(),
  supplierCode: text('supplier_code').notNull().unique(),
  companyName: text('company_name').notNull(),
  category: text('category').notNull().default('Fabric'),
  subCategories: text('sub_categories').notNull().default('[]'),
  contactPerson: text('contact_person').notNull().default(''),
  email: text('email').notNull().default(''),
  phone: text('phone').notNull().default(''),
  address: text('address').notNull().default(''),
  city: text('city').notNull().default('Tiruppur'),
  gstNumber: text('gst_number').notNull().default(''),
  panNumber: text('pan_number').notNull().default(''),
  bankName: text('bank_name').notNull().default(''),
  bankAccountNo: text('bank_account_no').notNull().default(''),
  bankIfsc: text('bank_ifsc').notNull().default(''),
  paymentTerms: text('payment_terms').notNull().default('Net 30'),
  currency: text('currency').notNull().default('INR'),
  rating: doublePrecision('rating').notNull().default(4.5),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const orders = pgTable('orders', {
  id: serial('id').primaryKey(),
  orderNo: text('order_no').notNull().unique(),
  buyerId: integer('buyer_id')
    .references(() => buyers.id, { onDelete: 'restrict' })
    .notNull(),
  buyerPoNumber: text('buyer_po_number').notNull().default(''),
  styleNumber: text('style_number').notNull(),
  description: text('description').notNull().default(''),
  category: text('category').notNull().default('T-Shirt'),
  fabricComposition: text('fabric_composition').notNull().default('100% Cotton Single Jersey'),
  gsm: integer('gsm').notNull().default(180),
  colour: text('colour').notNull().default('Navy Blue'),
  sizeRatio: text('size_ratio').notNull().default('S:1 M:2 L:2 XL:1'),
  orderQty: integer('order_qty').notNull().default(0),
  unitPrice: doublePrecision('unit_price').notNull().default(0),
  currency: text('currency').notNull().default('USD'),
  deliveryDate: text('delivery_date').notNull().default(''),
  shipmentDate: text('shipment_date').notNull().default(''),
  status: text('status').notNull().default('Confirmed'),
  merchandiserName: text('merchandiser_name').notNull().default(''),
  notes: text('notes').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const orderItems = pgTable('order_items', {
  id: serial('id').primaryKey(),
  orderId: integer('order_id')
    .references(() => orders.id, { onDelete: 'cascade' })
    .notNull(),
  styleNumber: text('style_number').notNull(),
  colour: text('colour').notNull(),
  size: text('size').notNull(),
  qty: integer('qty').notNull().default(0),
  unitPrice: doublePrecision('unit_price').notNull().default(0),
});

export const costingSheets = pgTable('costing_sheets', {
  id: serial('id').primaryKey(),
  buyerId: integer('buyer_id').references(() => buyers.id, { onDelete: 'set null' }),
  orderId: integer('order_id').references(() => orders.id, { onDelete: 'set null' }),
  styleNumber: text('style_number').notNull(),
  versionNo: integer('version_no').notNull().default(1),
  currency: text('currency').notNull().default('INR'),
  orderQty: integer('order_qty').notNull().default(1000),
  fabricItemsJson: text('fabric_items_json').notNull().default('[]'),
  trimsItemsJson: text('trims_items_json').notNull().default('[]'),
  printingItemsJson: text('printing_items_json').notNull().default('[]'),
  manufacturingItemsJson: text('manufacturing_items_json').notNull().default('[]'),
  otherCostsJson: text('other_costs_json').notNull().default('[]'),
  fabricTotal: doublePrecision('fabric_total').notNull().default(0),
  trimsTotal: doublePrecision('trims_total').notNull().default(0),
  printingTotal: doublePrecision('printing_total').notNull().default(0),
  manufacturingTotal: doublePrecision('manufacturing_total').notNull().default(0),
  otherTotal: doublePrecision('other_total').notNull().default(0),
  totalProductionCost: doublePrecision('total_production_cost').notNull().default(0),
  costPerGarment: doublePrecision('cost_per_garment').notNull().default(0),
  profitMarginPct: doublePrecision('profit_margin_pct').notNull().default(18),
  sellingPrice: doublePrecision('selling_price').notNull().default(0),
  fobPrice: doublePrecision('fob_price').notNull().default(0),
  orderTotalValue: doublePrecision('order_total_value').notNull().default(0),
  status: text('status').notNull().default('Draft'),
  isLocked: boolean('is_locked').notNull().default(false),
  cadImageName: text('cad_image_name').notNull().default(''),
  cadImageDataUrl: text('cad_image_data_url').notNull().default(''),
  cadImage2Name: text('cad_image_2_name').notNull().default(''),
  cadImage2DataUrl: text('cad_image_2_data_url').notNull().default(''),
  cadImage3Name: text('cad_image_3_name').notNull().default(''),
  cadImage3DataUrl: text('cad_image_3_data_url').notNull().default(''),
  cadImage4Name: text('cad_image_4_name').notNull().default(''),
  cadImage4DataUrl: text('cad_image_4_data_url').notNull().default(''),
  buyerTargetPrice: doublePrecision('buyer_target_price').notNull().default(0),
  negotiationComments: text('negotiation_comments').notNull().default(''),
  revisionReason: text('revision_reason').notNull().default(''),
  techpackName: text('techpack_name').notNull().default(''),
  techpackDataUrl: text('techpack_data_url').notNull().default(''),
  techpackAttachmentId: integer('techpack_attachment_id'),
  techpackSizeBytes: integer('techpack_size_bytes').notNull().default(0),
  techpackMimeType: text('techpack_mime_type').notNull().default(''),
  approvedBy: text('approved_by').notNull().default(''),
  approvedAt: text('approved_at').notNull().default(''),
  notes: text('notes').notNull().default(''),
  templateJson: text('template_json').notNull().default('{}'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const costingAttachments = pgTable('costing_attachments', {
  id: serial('id').primaryKey(),
  costingId: integer('costing_id').references(() => costingSheets.id, { onDelete: 'set null' }),
  slot: text('slot').notNull().default('techpack'),
  fileName: text('file_name').notNull(),
  mimeType: text('mime_type').notNull(),
  fileSize: integer('file_size').notNull().default(0),
  chunkCount: integer('chunk_count').notNull().default(0),
  isComplete: boolean('is_complete').notNull().default(false),
  createdBy: text('created_by').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const costingAttachmentChunks = pgTable('costing_attachment_chunks', {
  id: serial('id').primaryKey(),
  attachmentId: integer('attachment_id')
    .references(() => costingAttachments.id, { onDelete: 'cascade' })
    .notNull(),
  chunkIndex: integer('chunk_index').notNull(),
  chunkData: text('chunk_data').notNull(),
});

export const inventoryItems = pgTable('inventory_items', {
  id: serial('id').primaryKey(),
  itemCode: text('item_code').notNull().unique(),
  itemName: text('item_name').notNull(),
  category: text('category').notNull().default('Raw Fabric'),
  subCategory: text('sub_category').notNull().default('Single Jersey'),
  supplierId: integer('supplier_id').references(() => suppliers.id, { onDelete: 'set null' }),
  composition: text('composition').notNull().default(''),
  gsm: integer('gsm').notNull().default(0),
  colour: text('colour').notNull().default(''),
  lotNumber: text('lot_number').notNull().default(''),
  rollNumber: text('roll_number').notNull().default(''),
  unit: text('unit').notNull().default('kg'),
  unitRate: doublePrecision('unit_rate').notNull().default(0),
  minStockLevel: doublePrecision('min_stock_level').notNull().default(0),
  reorderLevel: doublePrecision('reorder_level').notNull().default(0),
  receivedTotal: doublePrecision('received_total').notNull().default(0),
  issuedTotal: doublePrecision('issued_total').notNull().default(0),
  balanceQty: doublePrecision('balance_qty').notNull().default(0),
  rejectedQty: doublePrecision('rejected_qty').notNull().default(0),
  location: text('location').notNull().default('Main Store'),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const inventoryTransactions = pgTable('inventory_transactions', {
  id: serial('id').primaryKey(),
  txnCode: text('txn_code').notNull().unique(),
  txnDate: text('txn_date').notNull(),
  itemId: integer('item_id')
    .references(() => inventoryItems.id, { onDelete: 'restrict' })
    .notNull(),
  itemCode: text('item_code').notNull(),
  orderId: integer('order_id').references(() => orders.id, { onDelete: 'set null' }),
  supplierOrDept: text('supplier_or_dept').notNull().default(''),
  txnType: text('txn_type').notNull().default('Inward'),
  inwardQty: doublePrecision('inward_qty').notNull().default(0),
  outwardQty: doublePrecision('outward_qty').notNull().default(0),
  balanceAfter: doublePrecision('balance_after').notNull().default(0),
  referenceDoc: text('reference_doc').notNull().default(''),
  userName: text('user_name').notNull().default(''),
  approvalStatus: text('approval_status').notNull().default('Approved'),
  allowNegativeOverride: boolean('allow_negative_override').notNull().default(false),
  notes: text('notes').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const trimsApprovals = pgTable('trims_approvals', {
  id: serial('id').primaryKey(),
  orderId: integer('order_id').references(() => orders.id, { onDelete: 'set null' }),
  styleNumber: text('style_number').notNull().default(''),
  itemName: text('item_name').notNull(),
  trimType: text('trim_type').notNull().default('Main Label'),
  colourSpec: text('colour_spec').notNull().default(''),
  unit: text('unit').notNull().default('pcs'),
  qtyPerGarment: doublePrecision('qty_per_garment').notNull().default(1),
  totalRequiredQty: doublePrecision('total_required_qty').notNull().default(0),
  supplierId: integer('supplier_id').references(() => suppliers.id, { onDelete: 'set null' }),
  sampleImageUrl: text('sample_image_url').notNull().default(''),
  submissionDate: text('submission_date').notNull().default(''),
  approvalDate: text('approval_date').notNull().default(''),
  status: text('status').notNull().default('Pending'),
  comments: text('comments').notNull().default(''),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const samples = pgTable('samples', {
  id: serial('id').primaryKey(),
  orderId: integer('order_id').references(() => orders.id, { onDelete: 'set null' }),
  buyerId: integer('buyer_id')
    .references(() => buyers.id, { onDelete: 'restrict' })
    .notNull(),
  styleNumber: text('style_number').notNull(),
  sampleType: text('sample_type').notNull().default('Proto'),
  fabricStatus: text('fabric_status').notNull().default('Pending'),
  trimsStatus: text('trims_status').notNull().default('Pending'),
  printingStatus: text('printing_status').notNull().default('N/A'),
  sampleQty: integer('sample_qty').notNull().default(2),
  submissionDate: text('submission_date').notNull().default(''),
  dueDate: text('due_date').notNull().default(''),
  buyerComments: text('buyer_comments').notNull().default(''),
  approvalStatus: text('approval_status').notNull().default('Pending MD Approval'),
  colour: text('colour').notNull().default(''),
  requestNotes: text('request_notes').notNull().default(''),
  mdApprovalStatus: text('md_approval_status').notNull().default('Pending MD Approval'),
  mdRequestedBy: text('md_requested_by').notNull().default(''),
  mdRequestedAt: text('md_requested_at').notNull().default(''),
  mdApprovedBy: text('md_approved_by').notNull().default(''),
  mdApprovedAt: text('md_approved_at').notNull().default(''),
  mdRemarks: text('md_remarks').notNull().default(''),
  revisionNo: integer('revision_no').notNull().default(1),
  finalApprovalDate: text('final_approval_date').notNull().default(''),
  attachmentName: text('attachment_name').notNull().default(''),
  attachmentDataUrl: text('attachment_data_url').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const purchaseOrders = pgTable('purchase_orders', {
  id: serial('id').primaryKey(),
  poNumber: text('po_number').notNull().unique(),
  prNumber: text('pr_number').notNull().default(''),
  department: text('department').notNull().default('Fabric'),
  orderId: integer('order_id').references(() => orders.id, { onDelete: 'set null' }),
  supplierId: integer('supplier_id')
    .references(() => suppliers.id, { onDelete: 'restrict' })
    .notNull(),
  category: text('category').notNull().default('Raw Fabric'),
  itemsJson: text('items_json').notNull().default('[]'),
  quotationsJson: text('quotations_json').notNull().default('[]'),
  subtotal: doublePrecision('subtotal').notNull().default(0),
  taxPct: doublePrecision('tax_pct').notNull().default(5),
  taxAmount: doublePrecision('tax_amount').notNull().default(0),
  totalAmount: doublePrecision('total_amount').notNull().default(0),
  currency: text('currency').notNull().default('INR'),
  status: text('status').notNull().default('Requisition'),
  expectedDelivery: text('expected_delivery').notNull().default(''),
  grnNumber: text('grn_number').notNull().default(''),
  invoiceNumber: text('invoice_number').notNull().default(''),
  approvedBy: text('approved_by').notNull().default(''),
  costApprovalStatus: text('cost_approval_status').notNull().default(''),
  costApprovalReason: text('cost_approval_reason').notNull().default(''),
  costApprovedBy: text('cost_approved_by').notNull().default(''),
  costApprovedAt: text('cost_approved_at').notNull().default(''),
  costVarianceJson: text('cost_variance_json').notNull().default('[]'),
  poMetaJson: text('po_meta_json').notNull().default('{}'),
  notes: text('notes').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const productionLogs = pgTable('production_logs', {
  id: serial('id').primaryKey(),
  logDate: text('log_date').notNull(),
  orderId: integer('order_id')
    .references(() => orders.id, { onDelete: 'restrict' })
    .notNull(),
  stage: text('stage').notNull().default('Sewing'),
  lineNumber: text('line_number').notNull().default(''),
  supervisorName: text('supervisor_name').notNull().default(''),
  operatorCount: integer('operator_count').notNull().default(0),
  markerNumber: text('marker_number').notNull().default(''),
  markerEfficiency: doublePrecision('marker_efficiency').notNull().default(0),
  bundleNumber: text('bundle_number').notNull().default(''),
  sizeColourBreakdown: text('size_colour_breakdown').notNull().default(''),
  fabricLot: text('fabric_lot').notNull().default(''),
  fabricWastageKg: doublePrecision('fabric_wastage_kg').notNull().default(0),
  targetQty: integer('target_qty').notNull().default(0),
  actualQty: integer('actual_qty').notNull().default(0),
  rejectedQty: integer('rejected_qty').notNull().default(0),
  reworkQty: integer('rework_qty').notNull().default(0),
  goodQty: integer('good_qty').notNull().default(0),
  hourlyOutputJson: text('hourly_output_json').notNull().default('[]'),
  efficiencyPct: doublePrecision('efficiency_pct').notNull().default(0),
  notes: text('notes').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const qualityInspections = pgTable('quality_inspections', {
  id: serial('id').primaryKey(),
  inspectionDate: text('inspection_date').notNull(),
  orderId: integer('order_id')
    .references(() => orders.id, { onDelete: 'restrict' })
    .notNull(),
  inspectionType: text('inspection_type').notNull().default('Inline'),
  checkedQty: integer('checked_qty').notNull().default(0),
  passedQty: integer('passed_qty').notNull().default(0),
  rejectedQty: integer('rejected_qty').notNull().default(0),
  reworkQty: integer('rework_qty').notNull().default(0),
  defectCategory: text('defect_category').notNull().default('None'),
  defectDetails: text('defect_details').notNull().default(''),
  defectImageUrl: text('defect_image_url').notNull().default(''),
  correctiveAction: text('corrective_action').notNull().default(''),
  responsibleDept: text('responsible_dept').notNull().default('Sewing'),
  status: text('status').notNull().default('Pass'),
  inspectorName: text('inspector_name').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const shipments = pgTable('shipments', {
  id: serial('id').primaryKey(),
  orderId: integer('order_id')
    .references(() => orders.id, { onDelete: 'restrict' })
    .notNull(),
  buyerId: integer('buyer_id')
    .references(() => buyers.id, { onDelete: 'restrict' })
    .notNull(),
  packingListNo: text('packing_list_no').notNull().unique(),
  invoiceNo: text('invoice_no').notNull().default(''),
  colour: text('colour').notNull().default(''),
  sizeBreakdown: text('size_breakdown').notNull().default(''),
  packedQty: integer('packed_qty').notNull().default(0),
  cartonCount: integer('carton_count').notNull().default(0),
  cartonDimensions: text('carton_dimensions').notNull().default('60 x 40 x 40 cm'),
  grossWeightKg: doublePrecision('gross_weight_kg').notNull().default(0),
  netWeightKg: doublePrecision('net_weight_kg').notNull().default(0),
  shipmentDate: text('shipment_date').notNull().default(''),
  transportMode: text('transport_mode').notNull().default('Sea Freight'),
  carrierDetails: text('carrier_details').notNull().default(''),
  dispatchStatus: text('dispatch_status').notNull().default('Packing'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const financeTransactions = pgTable('finance_transactions', {
  id: serial('id').primaryKey(),
  entryDate: text('entry_date').notNull(),
  entryType: text('entry_type').notNull(),
  partyType: text('party_type').notNull().default('Internal'),
  partyName: text('party_name').notNull().default(''),
  orderId: integer('order_id').references(() => orders.id, { onDelete: 'set null' }),
  poId: integer('po_id').references(() => purchaseOrders.id, { onDelete: 'set null' }),
  referenceNo: text('reference_no').notNull().default(''),
  baseAmount: doublePrecision('base_amount').notNull().default(0),
  gstPct: doublePrecision('gst_pct').notNull().default(0),
  gstAmount: doublePrecision('gst_amount').notNull().default(0),
  totalAmount: doublePrecision('total_amount').notNull().default(0),
  currency: text('currency').notNull().default('INR'),
  exchangeRate: doublePrecision('exchange_rate').notNull().default(1),
  paymentStatus: text('payment_status').notNull().default('Unpaid'),
  dueDate: text('due_date').notNull().default(''),
  notes: text('notes').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const taxConfigs = pgTable('tax_configs', {
  id: serial('id').primaryKey(),
  taxName: text('tax_name').notNull().unique(),
  ratePct: doublePrecision('rate_pct').notNull().default(5),
  hsnSac: text('hsn_sac').notNull().default(''),
  isDefault: boolean('is_default').notNull().default(false),
  description: text('description').notNull().default(''),
});

export const employees = pgTable('employees', {
  id: serial('id').primaryKey(),
  empCode: text('emp_code').notNull().unique(),
  fullName: text('full_name').notNull(),
  department: text('department').notNull().default('Sewing'),
  designation: text('designation').notNull().default('Tailor'),
  joiningDate: text('joining_date').notNull().default(''),
  phone: text('phone').notNull().default(''),
  email: text('email').notNull().default(''),
  monthlySalary: doublePrecision('monthly_salary').notNull().default(0),
  status: text('status').notNull().default('Active'),
  efficiencyPct: doublePrecision('efficiency_pct').notNull().default(82),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const attendanceLogs = pgTable('attendance_logs', {
  id: serial('id').primaryKey(),
  logDate: text('log_date').notNull(),
  employeeId: integer('employee_id')
    .references(() => employees.id, { onDelete: 'cascade' })
    .notNull(),
  status: text('status').notNull().default('Present'),
  shift: text('shift').notNull().default('Day'),
  overtimeHours: doublePrecision('overtime_hours').notNull().default(0),
  notes: text('notes').notNull().default(''),
});

export const ocrDocuments = pgTable('ocr_documents', {
  id: serial('id').primaryKey(),
  fileName: text('file_name').notNull(),
  mimeType: text('mime_type').notNull(),
  docType: text('doc_type').notNull().default('Supplier Invoice'),
  fileDataBase64: text('file_data_base64').notNull().default(''),
  extractedJson: text('extracted_json').notNull().default('{}'),
  supplierName: text('supplier_name').notNull().default(''),
  invoiceNumber: text('invoice_number').notNull().default(''),
  invoiceDate: text('invoice_date').notNull().default(''),
  totalAmount: doublePrecision('total_amount').notNull().default(0),
  currency: text('currency').notNull().default('INR'),
  confidenceScore: doublePrecision('confidence_score').notNull().default(0),
  status: text('status').notNull().default('Pending Review'),
  postedModule: text('posted_module').notNull().default(''),
  postedRefId: text('posted_ref_id').notNull().default(''),
  correctionHistoryJson: text('correction_history_json').notNull().default('[]'),
  uploadedBy: text('uploaded_by').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const appSettings = pgTable('app_settings', {
  id: serial('id').primaryKey(),
  settingKey: text('setting_key').notNull().unique(),
  settingValue: text('setting_value').notNull().default(''),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const processRates = pgTable('process_rates', {
  id: serial('id').primaryKey(),
  processName: text('process_name').notNull(),
  supplierId: integer('supplier_id').references(() => suppliers.id, { onDelete: 'set null' }),
  unit: text('unit').notNull().default('kg'),
  rate: doublePrecision('rate').notNull().default(0),
  currency: text('currency').notNull().default('INR'),
  effectiveDate: text('effective_date').notNull().default(''),
  approvalStatus: text('approval_status').notNull().default('Pending'),
  approvedBy: text('approved_by').notNull().default(''),
  notes: text('notes').notNull().default(''),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const tnaTasks = pgTable('tna_tasks', {
  id: serial('id').primaryKey(),
  orderId: integer('order_id')
    .references(() => orders.id, { onDelete: 'cascade' })
    .notNull(),
  styleNumber: text('style_number').notNull().default(''),
  milestone: text('milestone').notNull(),
  department: text('department').notNull().default('Merchandising'),
  responsibleName: text('responsible_name').notNull().default(''),
  supplierId: integer('supplier_id').references(() => suppliers.id, { onDelete: 'set null' }),
  poId: integer('po_id').references(() => purchaseOrders.id, { onDelete: 'set null' }),
  syncSource: text('sync_source').notNull().default(''),
  lastSyncedAt: text('last_synced_at').notNull().default(''),
  plannedStart: text('planned_start').notNull().default(''),
  plannedEnd: text('planned_end').notNull().default(''),
  actualStart: text('actual_start').notNull().default(''),
  actualEnd: text('actual_end').notNull().default(''),
  status: text('status').notNull().default('Pending'),
  dependency: text('dependency').notNull().default(''),
  sortOrder: integer('sort_order').notNull().default(0),
  remarks: text('remarks').notNull().default(''),
  managerPhone: text('manager_phone').notNull().default(''),
  managerEmail: text('manager_email').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// Dedicated Delay Alert Settings scoped STRICTLY to Time & Action (T&A) milestones
export const tnaDelayAlertSettings = pgTable('tna_delay_alert_settings', {
  id: serial('id').primaryKey(),
  enabled: boolean('enabled').notNull().default(false),
  enableWhatsApp: boolean('enable_whatsapp').notNull().default(true),
  enableEmail: boolean('enable_email').notNull().default(true),
  repeatIntervalHours: integer('repeat_interval_hours').notNull().default(24),
  triggerOnDelayedStatus: boolean('trigger_on_delayed_status').notNull().default(true),
  alsoNotifyDefaultManager: boolean('also_notify_default_manager').notNull().default(true),
  defaultManagerName: text('default_manager_name').notNull().default(''),
  defaultManagerPhone: text('default_manager_phone').notNull().default(''),
  defaultManagerEmail: text('default_manager_email').notNull().default(''),
  deptManagersJson: text('dept_managers_json').notNull().default('{}'),
  lastSweepAt: text('last_sweep_at').notNull().default(''),
  updatedBy: text('updated_by').notNull().default(''),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const jobWorkChallans = pgTable('job_work_challans', {
  id: serial('id').primaryKey(),
  challanNo: text('challan_no').notNull().unique(),
  challanDate: text('challan_date').notNull(),
  orderId: integer('order_id').references(() => orders.id, { onDelete: 'set null' }),
  styleNumber: text('style_number').notNull().default(''),
  supplierId: integer('supplier_id')
    .references(() => suppliers.id, { onDelete: 'restrict' })
    .notNull(),
  processName: text('process_name').notNull().default('Knitting'),
  lotNumber: text('lot_number').notNull().default(''),
  materialDesc: text('material_desc').notNull().default(''),
  outwardWeightKg: doublePrecision('outward_weight_kg').notNull().default(0),
  returnWeightKg: doublePrecision('return_weight_kg').notNull().default(0),
  acceptedWeightKg: doublePrecision('accepted_weight_kg').notNull().default(0),
  rejectedWeightKg: doublePrecision('rejected_weight_kg').notNull().default(0),
  expectedLossPct: doublePrecision('expected_loss_pct').notNull().default(3),
  ratePerKg: doublePrecision('rate_per_kg').notNull().default(0),
  amount: doublePrecision('amount').notNull().default(0),
  status: text('status').notNull().default('Outward'),
  remarks: text('remarks').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const orderClosures = pgTable('order_closures', {
  id: serial('id').primaryKey(),
  orderId: integer('order_id')
    .references(() => orders.id, { onDelete: 'cascade' })
    .notNull(),
  action: text('action').notNull().default('Closed'),
  closedBy: text('closed_by').notNull().default(''),
  confirmedQty: integer('confirmed_qty').notNull().default(0),
  shippedQty: integer('shipped_qty').notNull().default(0),
  revenueInr: doublePrecision('revenue_inr').notNull().default(0),
  budgetInr: doublePrecision('budget_inr').notNull().default(0),
  actualCostInr: doublePrecision('actual_cost_inr').notNull().default(0),
  profitInr: doublePrecision('profit_inr').notNull().default(0),
  marginPct: doublePrecision('margin_pct').notNull().default(0),
  fabricLossKg: doublePrecision('fabric_loss_kg').notNull().default(0),
  checklistJson: text('checklist_json').notNull().default('[]'),
  remarks: text('remarks').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// ================= COMMERCIAL: ENQUIRIES & QUOTATIONS =================
export const enquiries = pgTable('enquiries', {
  id: serial('id').primaryKey(),
  enquiryNo: text('enquiry_no').notNull().unique(),
  enquiryDate: text('enquiry_date').notNull(),
  buyerId: integer('buyer_id')
    .references(() => buyers.id, { onDelete: 'restrict' })
    .notNull(),
  styleRef: text('style_ref').notNull(),
  category: text('category').notNull().default('Knitwear'),
  description: text('description').notNull().default(''),
  fabricSpec: text('fabric_spec').notNull().default(''),
  gsm: integer('gsm').notNull().default(0),
  colourSize: text('colour_size').notNull().default(''),
  printEmbReq: text('print_emb_req').notNull().default(''),
  sampleReq: text('sample_req').notNull().default(''),
  qty: integer('qty').notNull().default(0),
  targetPrice: doublePrecision('target_price').notNull().default(0),
  currency: text('currency').notNull().default('USD'),
  targetDeliveryDate: text('target_delivery_date').notNull().default(''),
  followUpNotes: text('follow_up_notes').notNull().default(''),
  status: text('status').notNull().default('Open'),
  convertedOrderId: integer('converted_order_id').references(() => orders.id, { onDelete: 'set null' }),
  createdBy: text('created_by').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const quotations = pgTable('quotations', {
  id: serial('id').primaryKey(),
  quotationNo: text('quotation_no').notNull().unique(),
  enquiryId: integer('enquiry_id').references(() => enquiries.id, { onDelete: 'set null' }),
  buyerId: integer('buyer_id')
    .references(() => buyers.id, { onDelete: 'restrict' })
    .notNull(),
  versionNo: integer('version_no').notNull().default(1),
  styleNumber: text('style_number').notNull(),
  description: text('description').notNull().default(''),
  qty: integer('qty').notNull().default(0),
  costPerPc: doublePrecision('cost_per_pc').notNull().default(0),
  marginPct: doublePrecision('margin_pct').notNull().default(15),
  unitPrice: doublePrecision('unit_price').notNull().default(0),
  currency: text('currency').notNull().default('USD'),
  paymentTerms: text('payment_terms').notNull().default('LC 60 Days'),
  deliveryTerms: text('delivery_terms').notNull().default('FOB Tiruppur / Tuticorin'),
  validUntil: text('valid_until').notNull().default(''),
  negotiationNotes: text('negotiation_notes').notNull().default(''),
  status: text('status').notNull().default('Draft'),
  approvedBy: text('approved_by').notNull().default(''),
  approvedAt: text('approved_at').notNull().default(''),
  convertedOrderId: integer('converted_order_id').references(() => orders.id, { onDelete: 'set null' }),
  createdBy: text('created_by').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// ================= BARCODE / QR CODE TRACKING =================
export const qrCodes = pgTable('qr_codes', {
  id: serial('id').primaryKey(),
  qrCode: text('qr_code').notNull().unique(),
  entityType: text('entity_type').notNull(),
  entityRef: text('entity_ref').notNull(),
  orderId: integer('order_id').references(() => orders.id, { onDelete: 'set null' }),
  styleNumber: text('style_number').notNull().default(''),
  buyerName: text('buyer_name').notNull().default(''),
  supplierName: text('supplier_name').notNull().default(''),
  colour: text('colour').notNull().default(''),
  sizeInfo: text('size_info').notNull().default(''),
  dyeLot: text('dye_lot').notNull().default(''),
  gsm: integer('gsm').notNull().default(0),
  qty: doublePrecision('qty').notNull().default(0),
  unit: text('unit').notNull().default('pcs'),
  currentLocation: text('current_location').notNull().default('Main Store'),
  status: text('status').notNull().default('Active'),
  remarks: text('remarks').notNull().default(''),
  createdBy: text('created_by').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const qrScanLogs = pgTable('qr_scan_logs', {
  id: serial('id').primaryKey(),
  qrId: integer('qr_id')
    .references(() => qrCodes.id, { onDelete: 'cascade' })
    .notNull(),
  qrCode: text('qr_code').notNull(),
  scanStage: text('scan_stage').notNull(),
  actionType: text('action_type').notNull().default('Scan Verify'),
  location: text('location').notNull().default(''),
  scannedBy: text('scanned_by').notNull().default(''),
  userRole: text('user_role').notNull().default(''),
  result: text('result').notNull().default('Success'),
  remarks: text('remarks').notNull().default(''),
  scannedAt: timestamp('scanned_at').defaultNow().notNull(),
});

// ================= CENTRALISED MASTER DATA =================
export const masterRecords = pgTable('master_records', {
  id: serial('id').primaryKey(),
  masterType: text('master_type').notNull(),
  code: text('code').notNull(),
  name: text('name').notNull(),
  description: text('description').notNull().default(''),
  extraValue: text('extra_value').notNull().default(''),
  isActive: boolean('is_active').notNull().default(true),
  createdBy: text('created_by').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// ================= CENTRALISED ALERTS =================
export const alerts = pgTable('alerts', {
  id: serial('id').primaryKey(),
  alertKey: text('alert_key').notNull().unique(),
  department: text('department').notNull().default('Management'),
  orderId: integer('order_id').references(() => orders.id, { onDelete: 'set null' }),
  priority: text('priority').notNull().default('High'),
  title: text('title').notNull(),
  description: text('description').notNull().default(''),
  requiredAction: text('required_action').notNull().default(''),
  dueDate: text('due_date').notNull().default(''),
  responsibleName: text('responsible_name').notNull().default(''),
  status: text('status').notNull().default('Open'),
  resolvedBy: text('resolved_by').notNull().default(''),
  resolvedAt: text('resolved_at').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// ================= GOODS RECEIPT NOTES (GRN) & MATERIAL INWARD =================
export const grnReceipts = pgTable('grn_receipts', {
  id: serial('id').primaryKey(),
  grnNumber: text('grn_number').notNull().unique(),
  grnDate: text('grn_date').notNull(),
  poId: integer('po_id').references(() => purchaseOrders.id, { onDelete: 'set null' }),
  orderId: integer('order_id').references(() => orders.id, { onDelete: 'set null' }),
  supplierId: integer('supplier_id').references(() => suppliers.id, { onDelete: 'set null' }),
  inventoryItemId: integer('inventory_item_id').references(() => inventoryItems.id, { onDelete: 'set null' }),
  itemDescription: text('item_description').notNull(),
  challanRef: text('challan_ref').notNull().default(''),
  invoiceRef: text('invoice_ref').notNull().default(''),
  dyeLot: text('dye_lot').notNull().default(''),
  gsmChecked: integer('gsm_checked').notNull().default(0),
  widthChecked: text('width_checked').notNull().default(''),
  shadeStatus: text('shade_status').notNull().default('Matched'),
  unit: text('unit').notNull().default('kg'),
  receivedQty: doublePrecision('received_qty').notNull().default(0),
  acceptedQty: doublePrecision('accepted_qty').notNull().default(0),
  rejectedQty: doublePrecision('rejected_qty').notNull().default(0),
  warehouseLocation: text('warehouse_location').notNull().default('Main Store'),
  inspectionStatus: text('inspection_status').notNull().default('Pending'),
  inspectorName: text('inspector_name').notNull().default(''),
  postedToStock: boolean('posted_to_stock').notNull().default(false),
  remarks: text('remarks').notNull().default(''),
  createdBy: text('created_by').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// ================= SEPARATE ORDER-WISE FIXED BUDGET SHEETS =================
export const orderBudgetSheets = pgTable('order_budget_sheets', {
  id: serial('id').primaryKey(),
  orderId: integer('order_id')
    .references(() => orders.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  sourceCostingId: integer('source_costing_id').references(() => costingSheets.id, { onDelete: 'set null' }),
  sourceCostingRev: text('source_costing_rev').notNull().default(''),
  linesJson: text('lines_json').notNull().default('[]'),
  totalBudgetInr: doublePrecision('total_budget_inr').notNull().default(0),
  status: text('status').notNull().default('Draft'),
  isLocked: boolean('is_locked').notNull().default(false),
  fixedBy: text('fixed_by').notNull().default(''),
  fixedAt: text('fixed_at').notNull().default(''),
  remarks: text('remarks').notNull().default(''),
  updatedBy: text('updated_by').notNull().default(''),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// ================= TIRUPPUR KNIT GARMENT SUITE (ADDITIVE) =================
export const tiruppurKnitProgrammes = pgTable('tiruppur_knit_programmes', {
  id: serial('id').primaryKey(),
  programmeNo: text('programme_no').notNull().unique(),
  orderId: integer('order_id').references(() => orders.id, { onDelete: 'set null' }),
  buyerName: text('buyer_name').notNull().default(''),
  styleNumber: text('style_number').notNull().default(''),
  fabricType: text('fabric_type').notNull().default('Single Jersey'),
  yarnCount: text('yarn_count').notNull().default('30s Combed'),
  yarnBlendJson: text('yarn_blend_json').notNull().default('[]'),
  gsm: integer('gsm').notNull().default(180),
  diaInch: doublePrecision('dia_inch').notNull().default(30),
  orderQty: integer('order_qty').notNull().default(0),
  excessPct: doublePrecision('excess_pct').notNull().default(3),
  consumptionPerPcKg: doublePrecision('consumption_per_pc_kg').notNull().default(0.24),
  knittingLossPct: doublePrecision('knitting_loss_pct').notNull().default(2.5),
  dyeingLossPct: doublePrecision('dyeing_loss_pct').notNull().default(7),
  compactingLossPct: doublePrecision('compacting_loss_pct').notNull().default(3),
  cuttingLossPct: doublePrecision('cutting_loss_pct').notNull().default(8),
  bagWeightKg: doublePrecision('bag_weight_kg').notNull().default(60),
  netGarmentKg: doublePrecision('net_garment_kg').notNull().default(0),
  cuttingFabricKg: doublePrecision('cutting_fabric_kg').notNull().default(0),
  dyedFabricKg: doublePrecision('dyed_fabric_kg').notNull().default(0),
  greyFabricKg: doublePrecision('grey_fabric_kg').notNull().default(0),
  totalYarnKg: doublePrecision('total_yarn_kg').notNull().default(0),
  bagsRequired: doublePrecision('bags_required').notNull().default(0),
  actualIssuedKg: doublePrecision('actual_issued_kg').notNull().default(0),
  actualCutPcs: integer('actual_cut_pcs').notNull().default(0),
  actualEndBitsKg: doublePrecision('actual_end_bits_kg').notNull().default(0),
  remarks: text('remarks').notNull().default(''),
  createdBy: text('created_by').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const exportIncentiveRecords = pgTable('export_incentive_records', {
  id: serial('id').primaryKey(),
  orderId: integer('order_id').references(() => orders.id, { onDelete: 'set null' }),
  shipmentId: integer('shipment_id').references(() => shipments.id, { onDelete: 'set null' }),
  invoiceNo: text('invoice_no').notNull().default(''),
  shippingBillNo: text('shipping_bill_no').notNull().default(''),
  shippingBillDate: text('shipping_bill_date').notNull().default(''),
  buyerName: text('buyer_name').notNull().default(''),
  portOfLoading: text('port_of_loading').notNull().default('Tuticorin (INTUT1)'),
  hsnCode: text('hsn_code').notNull().default('6109'),
  lutNumber: text('lut_number').notNull().default(''),
  ewayBillNo: text('eway_bill_no').notNull().default(''),
  fobValueInr: doublePrecision('fob_value_inr').notNull().default(0),
  dbkRatePct: doublePrecision('dbk_rate_pct').notNull().default(2.6),
  dbkAmountInr: doublePrecision('dbk_amount_inr').notNull().default(0),
  rodtepRatePct: doublePrecision('rodtep_rate_pct').notNull().default(3.1),
  rodtepAmountInr: doublePrecision('rodtep_amount_inr').notNull().default(0),
  incentiveStatus: text('incentive_status').notNull().default('Pending'),
  realizedDate: text('realized_date').notNull().default(''),
  remarks: text('remarks').notNull().default(''),
  createdBy: text('created_by').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const pieceRateEntries = pgTable('piece_rate_entries', {
  id: serial('id').primaryKey(),
  workDate: text('work_date').notNull(),
  orderId: integer('order_id').references(() => orders.id, { onDelete: 'set null' }),
  workerOrContractor: text('worker_or_contractor').notNull(),
  department: text('department').notNull().default('Sewing'),
  operationName: text('operation_name').notNull().default('Overlock'),
  qtyDone: integer('qty_done').notNull().default(0),
  ratePerPc: doublePrecision('rate_per_pc').notNull().default(0),
  amountInr: doublePrecision('amount_inr').notNull().default(0),
  paymentStatus: text('payment_status').notNull().default('Pending'),
  remarks: text('remarks').notNull().default(''),
  createdBy: text('created_by').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const qcComplianceLogs = pgTable('qc_compliance_logs', {
  id: serial('id').primaryKey(),
  logType: text('log_type').notNull().default('AQL'),
  logDate: text('log_date').notNull(),
  orderId: integer('order_id').references(() => orders.id, { onDelete: 'set null' }),
  supplierOrLine: text('supplier_or_line').notNull().default(''),
  referenceNo: text('reference_no').notNull().default(''),
  lotSize: integer('lot_size').notNull().default(0),
  sampleSize: integer('sample_size').notNull().default(0),
  aqlLevel: text('aql_level').notNull().default('2.5'),
  majorFound: integer('major_found').notNull().default(0),
  minorFound: integer('minor_found').notNull().default(0),
  defectPoints: doublePrecision('defect_points').notNull().default(0),
  rollLengthYds: doublePrecision('roll_length_yds').notNull().default(0),
  rollWidthInch: doublePrecision('roll_width_inch').notNull().default(0),
  pointsPer100SqYd: doublePrecision('points_per_100_sq_yd').notNull().default(0),
  needleTestResult: text('needle_test_result').notNull().default('Pass'),
  sensitivityMm: text('sensitivity_mm').notNull().default('1.0 mm Fe'),
  verdict: text('verdict').notNull().default('Pass'),
  inspectorName: text('inspector_name').notNull().default(''),
  remarks: text('remarks').notNull().default(''),
  createdBy: text('created_by').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const ieLinePlans = pgTable('ie_line_plans', {
  id: serial('id').primaryKey(),
  orderId: integer('order_id').references(() => orders.id, { onDelete: 'set null' }),
  styleNumber: text('style_number').notNull().default(''),
  lineNumber: text('line_number').notNull().default('Line 01'),
  garmentType: text('garment_type').notNull().default('Crew Neck T-Shirt'),
  smvMinutes: doublePrecision('smv_minutes').notNull().default(8.5),
  operatorCount: integer('operator_count').notNull().default(20),
  helperCount: integer('helper_count').notNull().default(4),
  shiftHours: doublePrecision('shift_hours').notNull().default(8),
  targetEfficiencyPct: doublePrecision('target_efficiency_pct').notNull().default(65),
  orderQty: integer('order_qty').notNull().default(0),
  hourlyWageInr: doublePrecision('hourly_wage_inr').notNull().default(85),
  targetPerHour: integer('target_per_hour').notNull().default(0),
  targetPerDay: integer('target_per_day').notNull().default(0),
  requiredLineDays: doublePrecision('required_line_days').notNull().default(0),
  cmtCostPerPcInr: doublePrecision('cmt_cost_per_pc_inr').notNull().default(0),
  remarks: text('remarks').notNull().default(''),
  createdBy: text('created_by').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const dppComplianceRecords = pgTable('dpp_compliance_records', {
  id: serial('id').primaryKey(),
  orderId: integer('order_id').references(() => orders.id, { onDelete: 'set null' }),
  supplierId: integer('supplier_id').references(() => suppliers.id, { onDelete: 'set null' }),
  recordType: text('record_type').notNull().default('DPP'),
  buyerName: text('buyer_name').notNull().default(''),
  styleNumber: text('style_number').notNull().default(''),
  fiberType: text('fiber_type').notNull().default('Organic Cotton'),
  garmentWeightKg: doublePrecision('garment_weight_kg').notNull().default(0.22),
  zldDyeing: boolean('zld_dyeing').notNull().default(true),
  solarPowered: boolean('solar_powered').notNull().default(false),
  recycledPackaging: boolean('recycled_packaging').notNull().default(true),
  waterLitersPerPc: doublePrecision('water_liters_per_pc').notNull().default(0),
  co2KgPerPc: doublePrecision('co2_kg_per_pc').notNull().default(0),
  certStandard: text('cert_standard').notNull().default('GOTS'),
  certNumber: text('cert_number').notNull().default(''),
  issuingBody: text('issuing_body').notNull().default(''),
  validFrom: text('valid_from').notNull().default(''),
  validUntil: text('valid_until').notNull().default(''),
  scopeNotes: text('scope_notes').notNull().default(''),
  status: text('status').notNull().default('Active'),
  createdBy: text('created_by').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// ================= TASK MANAGER & WHATSAPP / EMAIL COMMUNICATIONS =================
export const erpTasks = pgTable('erp_tasks', {
  id: serial('id').primaryKey(),
  taskCode: text('task_code').notNull().unique(),
  title: text('title').notNull(),
  department: text('department').notNull().default('Merchandising'),
  description: text('description').notNull().default(''),
  priority: text('priority').notNull().default('Medium'),
  orderId: integer('order_id').references(() => orders.id, { onDelete: 'set null' }),
  assignedEmployeeId: integer('assigned_employee_id').references(() => employees.id, { onDelete: 'set null' }),
  assignedName: text('assigned_name').notNull().default(''),
  assignedPhone: text('assigned_phone').notNull().default(''),
  assignedEmail: text('assigned_email').notNull().default(''),
  departmentHeadEmployeeId: integer('department_head_employee_id').references(() => employees.id, { onDelete: 'set null' }),
  assignedDate: text('assigned_date').notNull().default(''),
  dueDate: text('due_date').notNull().default(''),
  status: text('status').notNull().default('Pending'),
  requiresApproval: boolean('requires_approval').notNull().default(false),
  createdByUserId: integer('created_by_user_id').references(() => users.id, { onDelete: 'set null' }),
  createdByName: text('created_by_name').notNull().default(''),
  remarks: text('remarks').notNull().default(''),
  completedAt: text('completed_at').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const communicationLogs = pgTable('communication_logs', {
  id: serial('id').primaryKey(),
  sourceType: text('source_type').notNull().default('task'), // 'task' | 'tna' | 'test'
  sourceId: integer('source_id'), // intentionally NO cascade delete so audit trail survives task edits/deletes
  taskCode: text('task_code').notNull().default(''),
  taskTitle: text('task_title').notNull().default(''),
  department: text('department').notNull().default(''),
  channel: text('channel').notNull().default('WhatsApp'), // 'WhatsApp' | 'Email'
  eventType: text('event_type').notNull().default('TASK_ASSIGNED'),
  recipientEmployeeId: integer('recipient_employee_id'),
  recipientName: text('recipient_name').notNull().default(''),
  recipientContact: text('recipient_contact').notNull().default(''),
  subject: text('subject').notNull().default(''),
  messageBody: text('message_body').notNull().default(''),
  templateName: text('template_name').notNull().default(''),
  attachmentsJson: text('attachments_json').notNull().default('[]'),
  sentByUserId: integer('sent_by_user_id'),
  sentBy: text('sent_by').notNull().default(''),
  sentAt: timestamp('sent_at').defaultNow().notNull(),
  deliveryStatus: text('delivery_status').notNull().default('Pending'), // 'Pending' | 'Sent' | 'Delivered' | 'Read' | 'Failed'
  providerMessageId: text('provider_message_id').notNull().default(''),
  apiResponse: text('api_response').notNull().default(''),
  errorReason: text('error_reason').notNull().default(''),
  dedupKey: text('dedup_key').notNull().default(''),
  retryCount: integer('retry_count').notNull().default(0),
});

export const communicationSettings = pgTable('communication_settings', {
  id: serial('id').primaryKey(),
  // Meta WhatsApp Business Cloud API (non-secret fields)
  wabaId: text('waba_id').notNull().default(''),
  phoneNumberId: text('phone_number_id').notNull().default(''),
  useTemplate: boolean('use_template').notNull().default(false),
  defaultTemplateName: text('default_template_name').notNull().default('task_notification'),
  templateLanguage: text('template_language').notNull().default('en'),
  // Encrypted write-only server secrets (NEVER returned to client)
  whatsappAccessTokenEnc: text('whatsapp_access_token_enc').notNull().default(''),
  webhookVerifyTokenEnc: text('webhook_verify_token_enc').notNull().default(''),
  whatsappAppSecretEnc: text('whatsapp_app_secret_enc').notNull().default(''),
  // Email SMTP (non-secret fields)
  smtpHost: text('smtp_host').notNull().default('smtp.gmail.com'),
  smtpPort: integer('smtp_port').notNull().default(587),
  smtpSecure: boolean('smtp_secure').notNull().default(false),
  smtpUser: text('smtp_user').notNull().default(''),
  senderEmail: text('sender_email').notNull().default(''),
  senderName: text('sender_name').notNull().default('Ayngaran Apparels Management'),
  smtpPassEnc: text('smtp_pass_enc').notNull().default(''),
  // Automatic Reminder Rules
  autoRemindersEnabled: boolean('auto_reminders_enabled').notNull().default(false),
  approachingHoursBefore: integer('approaching_hours_before').notNull().default(24),
  pendingIntervalHours: integer('pending_interval_hours').notNull().default(24),
  overdueIntervalHours: integer('overdue_interval_hours').notNull().default(12),
  enableWhatsApp: boolean('enable_whatsapp').notNull().default(true),
  enableEmail: boolean('enable_email').notNull().default(true),
  enabledEventsJson: text('enabled_events_json').notNull().default(
    JSON.stringify({
      TASK_ASSIGNED: true,
      APPROACHING_DEADLINE: true,
      PENDING_REMINDER: true,
      OVERDUE: true,
      AWAITING_APPROVAL: true,
      COMPLETED: true,
      REASSIGNED: true,
    }),
  ),
  escalationPhone: text('escalation_phone').notNull().default(''),
  escalationEmail: text('escalation_email').notNull().default(''),
  lastSweepAt: text('last_sweep_at').notNull().default(''),
  updatedBy: text('updated_by').notNull().default(''),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// ================= SMART PURCHASE BILL AUTOMATION, PO, BUDGET & P&L MAPPING =================

export const ledgerMappingMaster = pgTable('ledger_mapping_master', {
  id: serial('id').primaryKey(),
  categoryKey: text('category_key').notNull().unique(),
  budgetHead: text('budget_head').notNull(),
  itemPattern: text('item_pattern').notNull().default(''),
  purchaseLedger: text('purchase_ledger').notNull(),
  inventoryLedger: text('inventory_ledger').notNull().default(''),
  expenseLedger: text('expense_ledger').notNull(),
  inputGstLedger: text('input_gst_ledger').notNull().default('Input GST Receivable'),
  payableLedger: text('payable_ledger').notNull().default('Sundry Creditors - Suppliers'),
  advanceLedger: text('advance_ledger').notNull().default('Supplier Advances'),
  accountType: text('account_type').notNull().default('Direct Expense'), // Direct Expense | Indirect Expense | Inventory | Fixed Asset | Operating Expense
  pnlGroup: text('pnl_group').notNull().default('Direct Manufacturing Cost'),
  costCentre: text('cost_centre').notNull().default('Production'),
  department: text('department').notNull().default('Fabric'),
  requiresGrn: boolean('requires_grn').notNull().default(true),
  defaultHsnSac: text('default_hsn_sac').notNull().default(''),
  defaultGstPct: doublePrecision('default_gst_pct').notNull().default(5),
  isActive: boolean('is_active').notNull().default(true),
  updatedBy: text('updated_by').notNull().default(''),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const billApprovalRules = pgTable('bill_approval_rules', {
  id: serial('id').primaryKey(),
  stepOrder: integer('step_order').notNull().default(1),
  stepName: text('step_name').notNull(),
  requiredRole: text('required_role').notNull(),
  minAmount: doublePrecision('min_amount').notNull().default(0),
  maxAmount: doublePrecision('max_amount').notNull().default(999999999),
  allowSelfApproval: boolean('allow_self_approval').notNull().default(false),
  requiresOverrideForException: boolean('requires_override_for_exception').notNull().default(false),
  isActive: boolean('is_active').notNull().default(true),
  updatedBy: text('updated_by').notNull().default(''),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const supplierBills = pgTable(
  'supplier_bills',
  {
    id: serial('id').primaryKey(),
    billNumber: text('bill_number').notNull().unique(),
    // Uploaded document metadata
    fileName: text('file_name').notNull().default(''),
    mimeType: text('mime_type').notNull().default(''),
    fileSize: integer('file_size').notNull().default(0),
    fileHash: text('file_hash').notNull().default(''),
    fileDataBase64: text('file_data_base64').notNull().default(''),
    pageCount: integer('page_count').notNull().default(1),
    ocrDocId: integer('ocr_doc_id').references(() => ocrDocuments.id, { onDelete: 'set null' }),
    // Supplier details (extracted + matched)
    supplierId: integer('supplier_id').references(() => suppliers.id, { onDelete: 'set null' }),
    supplierName: text('supplier_name').notNull().default(''),
    supplierCode: text('supplier_code').notNull().default(''),
    supplierGstin: text('supplier_gstin').notNull().default(''),
    supplierAddress: text('supplier_address').notNull().default(''),
    paymentTerms: text('payment_terms').notNull().default('Net 30'),
    // Invoice details
    invoiceNumber: text('invoice_number').notNull().default(''),
    invoiceDate: text('invoice_date').notNull().default(''),
    dueDate: text('due_date').notNull().default(''),
    poReferencesJson: text('po_references_json').notNull().default('[]'),
    currency: text('currency').notNull().default('INR'),
    exchangeRate: doublePrecision('exchange_rate').notNull().default(1),
    subtotal: doublePrecision('subtotal').notNull().default(0),
    discountAmount: doublePrecision('discount_amount').notNull().default(0),
    taxableAmount: doublePrecision('taxable_amount').notNull().default(0),
    cgstAmount: doublePrecision('cgst_amount').notNull().default(0),
    sgstAmount: doublePrecision('sgst_amount').notNull().default(0),
    igstAmount: doublePrecision('igst_amount').notNull().default(0),
    freightAmount: doublePrecision('freight_amount').notNull().default(0),
    otherCharges: doublePrecision('other_charges').notNull().default(0),
    roundOff: doublePrecision('round_off').notNull().default(0),
    totalInvoiceAmount: doublePrecision('total_invoice_amount').notNull().default(0),
    netPayableAmount: doublePrecision('net_payable_amount').notNull().default(0),
    // Extraction quality & raw payload
    extractionStatus: text('extraction_status').notNull().default('Pending'), // Pending | Extracted | Failed | Manual
    confidenceScore: doublePrecision('confidence_score').notNull().default(0),
    unclearFieldsJson: text('unclear_fields_json').notNull().default('[]'),
    warningsJson: text('warnings_json').notNull().default('[]'),
    rawExtractedJson: text('raw_extracted_json').notNull().default('{}'),
    extractionError: text('extraction_error').notNull().default(''),
    // Workflow & verification statuses
    status: text('status').notNull().default('Uploaded'),
    // Uploaded | Extracted | Purchase Verified | PO Matched | GRN Verified | Budget Checked | Accounts Verified | Pending MD Approval | Approved | Bill Passed | Returned | Rejected | Partially Paid | Paid | Duplicate Blocked
    poMatchStatus: text('po_match_status').notNull().default('Pending'), // Pending | Matched | Partial | Mismatch | Missing PO | Multi-PO
    grnMatchStatus: text('grn_match_status').notNull().default('Pending'), // Pending | Matched | Partial | Mismatch | Missing GRN | Not Required
    budgetStatus: text('budget_status').notNull().default('Pending'), // Pending | Within Budget | Overrun | No Budget
    requiresGrn: boolean('requires_grn').notNull().default(true),
    isServiceBill: boolean('is_service_bill').notNull().default(false),
    duplicateOfBillId: integer('duplicate_of_bill_id'),
    duplicateReason: text('duplicate_reason').notNull().default(''),
    // Order, Budget, Ledger & P&L mapping
    orderId: integer('order_id').references(() => orders.id, { onDelete: 'set null' }),
    budgetCategory: text('budget_category').notNull().default('Fabric'),
    approvedBudgetSnapshot: doublePrecision('approved_budget_snapshot').notNull().default(0),
    committedBudgetSnapshot: doublePrecision('committed_budget_snapshot').notNull().default(0),
    actualPurchasedSnapshot: doublePrecision('actual_purchased_snapshot').notNull().default(0),
    availableBudgetSnapshot: doublePrecision('available_budget_snapshot').notNull().default(0),
    budgetOverrunAmount: doublePrecision('budget_overrun_amount').notNull().default(0),
    purchaseLedger: text('purchase_ledger').notNull().default(''),
    inventoryLedger: text('inventory_ledger').notNull().default(''),
    expenseLedger: text('expense_ledger').notNull().default(''),
    inputGstLedger: text('input_gst_ledger').notNull().default('Input GST Receivable'),
    payableLedger: text('payable_ledger').notNull().default('Sundry Creditors - Suppliers'),
    accountClassification: text('account_classification').notNull().default('Direct Expense'),
    pnlGroup: text('pnl_group').notNull().default('Direct Manufacturing Cost'),
    costCentre: text('cost_centre').notNull().default('Production'),
    department: text('department').notNull().default('Fabric'),
    productionUnit: text('production_unit').notNull().default('Unit 1 - Tiruppur'),
    // Posting & AP Payment tracking
    isPostedToAccounts: boolean('is_posted_to_accounts').notNull().default(false),
    postedJournalId: integer('posted_journal_id'),
    postedFinanceTxnId: integer('posted_finance_txn_id'),
    postedAt: timestamp('posted_at'),
    postedBy: text('posted_by').notNull().default(''),
    advanceAdjusted: doublePrecision('advance_adjusted').notNull().default(0),
    creditNoteAmount: doublePrecision('credit_note_amount').notNull().default(0),
    debitNoteAmount: doublePrecision('debit_note_amount').notNull().default(0),
    paidAmount: doublePrecision('paid_amount').notNull().default(0),
    outstandingAmount: doublePrecision('outstanding_amount').notNull().default(0),
    // Audit & optimistic concurrency
    remarks: text('remarks').notNull().default(''),
    createdByUserId: integer('created_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    createdByUsername: text('created_by_username').notNull().default(''),
    lastUpdatedBy: text('last_updated_by').notNull().default(''),
    version: integer('version').notNull().default(1),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    index('supplier_bills_supplier_idx').on(t.supplierId),
    index('supplier_bills_invoice_idx').on(t.invoiceNumber),
    index('supplier_bills_hash_idx').on(t.fileHash),
    index('supplier_bills_status_idx').on(t.status),
  ],
);

export const supplierBillLines = pgTable(
  'supplier_bill_lines',
  {
    id: serial('id').primaryKey(),
    billId: integer('bill_id')
      .references(() => supplierBills.id, { onDelete: 'cascade' })
      .notNull(),
    lineNo: integer('line_no').notNull().default(1),
    itemCode: text('item_code').notNull().default(''),
    description: text('description').notNull().default(''),
    hsnSac: text('hsn_sac').notNull().default(''),
    qty: doublePrecision('qty').notNull().default(0),
    uom: text('uom').notNull().default('kg'),
    rate: doublePrecision('rate').notNull().default(0),
    discount: doublePrecision('discount').notNull().default(0),
    taxableAmount: doublePrecision('taxable_amount').notNull().default(0),
    cgstPct: doublePrecision('cgst_pct').notNull().default(0),
    cgstAmount: doublePrecision('cgst_amount').notNull().default(0),
    sgstPct: doublePrecision('sgst_pct').notNull().default(0),
    sgstAmount: doublePrecision('sgst_amount').notNull().default(0),
    igstPct: doublePrecision('igst_pct').notNull().default(0),
    igstAmount: doublePrecision('igst_amount').notNull().default(0),
    lineTotal: doublePrecision('line_total').notNull().default(0),
    // 3-Way Match computed fields
    linkedPoId: integer('linked_po_id').references(() => purchaseOrders.id, { onDelete: 'set null' }),
    linkedPoNumber: text('linked_po_number').notNull().default(''),
    linkedPoLineKey: text('linked_po_line_key').notNull().default(''),
    poQty: doublePrecision('po_qty').notNull().default(0),
    prevBilledQty: doublePrecision('prev_billed_qty').notNull().default(0),
    balanceQty: doublePrecision('balance_qty').notNull().default(0),
    poRate: doublePrecision('po_rate').notNull().default(0),
    poValue: doublePrecision('po_value').notNull().default(0),
    grnReceivedQty: doublePrecision('grn_received_qty').notNull().default(0),
    grnAcceptedQty: doublePrecision('grn_accepted_qty').notNull().default(0),
    grnRejectedQty: doublePrecision('grn_rejected_qty').notNull().default(0),
    varianceQty: doublePrecision('variance_qty').notNull().default(0),
    varianceRate: doublePrecision('variance_rate').notNull().default(0),
    varianceAmount: doublePrecision('variance_amount').notNull().default(0),
    mismatchFlag: text('mismatch_flag').notNull().default('None'),
  },
  (t) => [index('supplier_bill_lines_bill_idx').on(t.billId)],
);

export const supplierBillPoLinks = pgTable(
  'supplier_bill_po_links',
  {
    id: serial('id').primaryKey(),
    billId: integer('bill_id')
      .references(() => supplierBills.id, { onDelete: 'cascade' })
      .notNull(),
    poId: integer('po_id')
      .references(() => purchaseOrders.id, { onDelete: 'restrict' })
      .notNull(),
    poNumber: text('po_number').notNull().default(''),
    poTotalAmount: doublePrecision('po_total_amount').notNull().default(0),
    allocatedQty: doublePrecision('allocated_qty').notNull().default(0),
    allocatedAmount: doublePrecision('allocated_amount').notNull().default(0),
    prevBilledQty: doublePrecision('prev_billed_qty').notNull().default(0),
    prevBilledAmount: doublePrecision('prev_billed_amount').notNull().default(0),
    balanceAmount: doublePrecision('balance_amount').notNull().default(0),
    matchStatus: text('match_status').notNull().default('Matched'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('supplier_bill_po_links_uniq').on(t.billId, t.poId),
    index('supplier_bill_po_links_po_idx').on(t.poId),
  ],
);

export const supplierBillExceptions = pgTable(
  'supplier_bill_exceptions',
  {
    id: serial('id').primaryKey(),
    billId: integer('bill_id')
      .references(() => supplierBills.id, { onDelete: 'cascade' })
      .notNull(),
    exceptionType: text('exception_type').notNull(),
    severity: text('severity').notNull().default('High'), // Low | Medium | High | Critical
    reason: text('reason').notNull(),
    differenceAmount: doublePrecision('difference_amount').notNull().default(0),
    responsibleDepartment: text('responsible_department').notNull().default('Purchase'),
    assignedTo: text('assigned_to').notNull().default(''),
    status: text('status').notNull().default('Open'), // Open | Resolved | Approved Override
    resolutionComments: text('resolution_comments').notNull().default(''),
    resolvedBy: text('resolved_by').notNull().default(''),
    resolvedAt: timestamp('resolved_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('supplier_bill_exceptions_bill_idx').on(t.billId)],
);

export const supplierBillApprovals = pgTable(
  'supplier_bill_approvals',
  {
    id: serial('id').primaryKey(),
    billId: integer('bill_id')
      .references(() => supplierBills.id, { onDelete: 'cascade' })
      .notNull(),
    stepName: text('step_name').notNull(),
    action: text('action').notNull(), // Uploaded | Verified | Approved | Returned | Rejected | Bill Passed | Override | Payment Recorded
    fromStatus: text('from_status').notNull().default(''),
    toStatus: text('to_status').notNull().default(''),
    actorUserId: integer('actor_user_id'),
    actorUsername: text('actor_username').notNull().default(''),
    actorRole: text('actor_role').notNull().default(''),
    comments: text('comments').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('supplier_bill_approvals_bill_idx').on(t.billId)],
);

export const journalEntries = pgTable(
  'journal_entries',
  {
    id: serial('id').primaryKey(),
    voucherNo: text('voucher_no').notNull().unique(),
    sourceKey: text('source_key').notNull().unique(), // Guarantees NO duplicate posting: bill_post:${billId} or payment_post:${paymentId}
    sourceType: text('source_type').notNull().default('SUPPLIER_BILL'), // SUPPLIER_BILL | BILL_PAYMENT | ADJUSTMENT
    billId: integer('bill_id').references(() => supplierBills.id, { onDelete: 'set null' }),
    entryDate: text('entry_date').notNull(),
    description: text('description').notNull().default(''),
    totalDebit: doublePrecision('total_debit').notNull().default(0),
    totalCredit: doublePrecision('total_credit').notNull().default(0),
    currency: text('currency').notNull().default('INR'),
    status: text('status').notNull().default('Posted'),
    createdByUserId: integer('created_by_user_id'),
    createdByUsername: text('created_by_username').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('journal_entries_bill_idx').on(t.billId)],
);

export const journalEntryLines = pgTable(
  'journal_entry_lines',
  {
    id: serial('id').primaryKey(),
    journalId: integer('journal_id')
      .references(() => journalEntries.id, { onDelete: 'cascade' })
      .notNull(),
    lineNo: integer('line_no').notNull().default(1),
    ledgerName: text('ledger_name').notNull(),
    accountType: text('account_type').notNull().default('Direct Expense'), // Direct Expense | Indirect Expense | Inventory | Fixed Asset | Asset | Liability | Operating Expense
    pnlGroup: text('pnl_group').notNull().default(''),
    costCentre: text('cost_centre').notNull().default(''),
    orderId: integer('order_id'),
    debitAmount: doublePrecision('debit_amount').notNull().default(0),
    creditAmount: doublePrecision('credit_amount').notNull().default(0),
    narration: text('narration').notNull().default(''),
  },
  (t) => [index('journal_entry_lines_journal_idx').on(t.journalId)],
);

export const supplierBillPayments = pgTable(
  'supplier_bill_payments',
  {
    id: serial('id').primaryKey(),
    billId: integer('bill_id')
      .references(() => supplierBills.id, { onDelete: 'cascade' })
      .notNull(),
    paymentType: text('payment_type').notNull().default('Payment'), // Payment | Advance Adjustment | Credit Note | Debit Note
    paymentDate: text('payment_date').notNull(),
    amount: doublePrecision('amount').notNull().default(0),
    paymentMode: text('payment_mode').notNull().default('NEFT / RTGS'),
    referenceNo: text('reference_no').notNull().default(''),
    bankAccount: text('bank_account').notNull().default(''),
    notes: text('notes').notNull().default(''),
    journalId: integer('journal_id').references(() => journalEntries.id, { onDelete: 'set null' }),
    recordedByUserId: integer('recorded_by_user_id'),
    recordedByUsername: text('recorded_by_username').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('supplier_bill_payments_bill_idx').on(t.billId)],
);


