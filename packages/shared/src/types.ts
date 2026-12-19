export const USER_ROLES = ['SHOP_OWNER', 'PLATFORM_ADMIN'] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const ACCOUNT_STATUSES = ['ACTIVE', 'SUSPENDED', 'DISABLED'] as const;
export type AccountStatus = (typeof ACCOUNT_STATUSES)[number];

export const SHOP_STATUSES = [
  'DRAFT',
  'PENDING_APPROVAL',
  'APPROVED',
  'ACTIVE',
  'REJECTED',
  'SUSPENDED',
] as const;
export type ShopStatus = (typeof SHOP_STATUSES)[number];

export const APPLICATION_STATUSES = [
  'DRAFT',
  'PENDING_REVIEW',
  'CHANGES_REQUESTED',
  'APPROVED',
  'REJECTED',
] as const;
export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];

export const SERVICE_TYPES = [
  'PRINTING',
  'PHOTOCOPY',
  'LAMINATION',
  'BINDING',
  'OTHER',
] as const;
export type ServiceType = (typeof SERVICE_TYPES)[number];

export const PAPER_SIZES = ['A4', 'A3', 'LETTER', 'LEGAL'] as const;
export type PaperSize = (typeof PAPER_SIZES)[number];

export const PRINT_MODES = ['BLACK_AND_WHITE', 'COLOR'] as const;
export type PrintMode = (typeof PRINT_MODES)[number];

export const SIDEDNESS_OPTIONS = ['SINGLE_SIDED', 'DOUBLE_SIDED'] as const;
export type Sidedness = (typeof SIDEDNESS_OPTIONS)[number];

export const PRICING_UNITS = ['PER_PAGE', 'PER_DOCUMENT', 'PER_SHEET'] as const;
export type PricingUnit = (typeof PRICING_UNITS)[number];

export const DOCUMENT_TYPES = [
  'BUSINESS_LICENSE',
  'OWNER_ID_PROOF',
  'SHOP_PHOTO',
  'TAX_CERTIFICATE',
  'UPI_QR_IMAGE',
  'OTHER',
] as const;
export type DocumentType = (typeof DOCUMENT_TYPES)[number];

export const REVIEW_ACTIONS = [
  'SUBMITTED',
  'RESUBMITTED',
  'APPROVED',
  'CHANGES_REQUESTED',
  'REJECTED',
] as const;
export type ReviewAction = (typeof REVIEW_ACTIONS)[number];

export const DAYS_OF_WEEK = [
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
  'sunday',
] as const;
export type DayOfWeek = (typeof DAYS_OF_WEEK)[number];

export interface DayHours {
  open: string;
  close: string;
  closed: boolean;
}

export type OpeningHours = Partial<Record<DayOfWeek, DayHours>>;

export interface Profile {
  id: string;
  full_name: string;
  email: string;
  phone: string | null;
  role: UserRole;
  account_status: AccountStatus;
  created_at: string;
  updated_at: string;
}

export interface Shop {
  id: string;
  owner_id: string;
  shop_name: string;
  public_slug: string;
  description: string | null;
  contact_number: string;
  email: string | null;
  address: string;
  city: string;
  state: string;
  pincode: string;
  latitude: number | null;
  longitude: number | null;
  opening_hours: OpeningHours;
  shop_status: ShopStatus;
  is_accepting_orders: boolean;
  minimum_order_charge?: number;
  approved_at?: string | null;
  activated_at?: string | null;
  created_at: string;
  updated_at: string;
}

export interface ShopApplication {
  id: string;
  shop_id: string;
  reference_number: string;
  application_status: ApplicationStatus;
  submitted_at: string | null;
  reviewed_at: string | null;
  reviewed_by: string | null;
  admin_remarks: string | null;
  created_at: string;
  updated_at: string;
}

export interface ShopPricing {
  id: string;
  shop_id: string;
  service_type: ServiceType;
  paper_size: PaperSize;
  print_mode: PrintMode;
  sidedness: Sidedness;
  price_per_page: number;
  pricing_unit: PricingUnit;
  currency: 'INR';
  custom_label: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface ShopPaymentProfileSummary {
  id: string;
  shop_id: string;
  upi_id: string;
  payee_name: string;
  upi_qr_document_id: string | null;
  account_holder_name: string;
  bank_name: string;
  account_number_last4: string;
  ifsc_code: string;
  created_at: string;
  updated_at: string;
}

export interface ShopPaymentProfileRestricted extends ShopPaymentProfileSummary {
  account_number: string;
}

export interface ShopDocument {
  id: string;
  shop_id: string;
  application_id: string;
  owner_id: string;
  document_type: DocumentType;
  file_name: string;
  mime_type: string;
  file_size_bytes: number;
  created_at: string;
  updated_at: string;
  signed_url?: string;
}

export interface ApplicationReviewHistoryItem {
  id: string;
  application_id: string;
  shop_id: string;
  reviewer_id: string;
  reviewer_name?: string;
  action: ReviewAction;
  from_status: ApplicationStatus | null;
  to_status: ApplicationStatus;
  remarks: string | null;
  created_at: string;
}

export interface AdminAuditLog {
  id: string;
  admin_id: string;
  action: string;
  target_type: string;
  target_id: string | null;
  remarks: string | null;
  created_at: string;
}

export interface ApplicationCompletion {
  percentage: number;
  missingFields: string[];
  isReadyToSubmit: boolean;
}

export interface ShopApplicationDetail {
  application: ShopApplication;
  shop: Shop;
  owner: Pick<Profile, 'id' | 'full_name' | 'email' | 'phone' | 'account_status'>;
  pricing: ShopPricing[];
  paymentProfile: ShopPaymentProfileSummary | null;
  documents: ShopDocument[];
  history: ApplicationReviewHistoryItem[];
  completion: ApplicationCompletion;
}

export interface AdminApplicationListItem {
  id: string;
  reference_number: string;
  application_status: ApplicationStatus;
  submitted_at: string | null;
  reviewed_at: string | null;
  admin_remarks: string | null;
  shop_id: string;
  shop_name: string;
  shop_status: ShopStatus;
  city: string;
  state: string;
  owner_name: string;
  owner_email: string;
}

export interface ApiSuccessResponse<T> {
  success: true;
  data: T;
  meta?: Record<string, unknown>;
}

export interface ApiErrorResponse {
  success: false;
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}

export type ApiResponse<T> = ApiSuccessResponse<T> | ApiErrorResponse;

export interface HealthStatus {
  status: 'ok';
  service: string;
  version: string;
  environment: string;
  timestamp: string;
  redis?: 'connected' | 'disabled';
}

export interface AuthMeData {
  user: {
    id: string;
    email: string;
  };
  profile: Profile;
}

export interface AdminOverviewData {
  pendingApplications: number;
  changesRequestedApplications: number;
  approvedShops: number;
  activeShops: number;
  rejectedApplications: number;
  suspendedShops: number;
  activeOwners: number;
}

// ---------------------------------------------------------------------------
// Phase 3: QR Codes, Customer Uploads, Pricing Quotes, Orders & Tracking
// ---------------------------------------------------------------------------
export const ORDER_STATUSES = [
  'CREATED',
  'AWAITING_PAYMENT',
  'CONFIRMED',
  'PRINTING',
  'SUBMITTED_TO_PRINTER',
  'READY_FOR_PICKUP',
  'COMPLETED',
  'CANCELLED',
  'EXPIRED',
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const PAYMENT_METHODS = ['ONLINE_PAYMENT', 'PAY_AT_SHOP'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const PAYMENT_STATUSES = [
  'PENDING',
  'PROCESSING',
  'PAID',
  'PAY_AT_SHOP',
  'FAILED',
  'REFUNDED',
] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const ORDER_FILE_STATUSES = [
  'UPLOADING',
  'AVAILABLE',
  'DELETE_PENDING',
  'DELETED',
  'UPLOAD_FAILED',
] as const;
export type OrderFileStatus = (typeof ORDER_FILE_STATUSES)[number];

export const ORIENTATIONS = ['PORTRAIT', 'LANDSCAPE', 'AUTO'] as const;
export type Orientation = (typeof ORIENTATIONS)[number];

export interface ShopQrCode {
  id: string;
  shop_id: string;
  public_slug: string;
  qr_url: string;
  is_active: boolean;
  version: number;
  created_at: string;
  updated_at: string;
  deactivated_at: string | null;
}

export interface PublicShopInfo {
  shop_name: string;
  public_slug: string;
  description: string | null;
  contact_number: string;
  address: string;
  city: string;
  state: string;
  pincode: string;
  opening_hours: OpeningHours;
  is_available: boolean;
  unavailable_reason: string | null;
  minimum_order_charge: number;
  services: Array<{
    id: string;
    service_type: ServiceType;
    paper_size: PaperSize;
    print_mode: PrintMode;
    sidedness: Sidedness;
    price_per_page: number;
    pricing_unit: PricingUnit;
    custom_label: string | null;
  }>;
}

export interface PublicUploadedFile {
  id: string;
  original_filename: string;
  mime_type: string;
  file_size_bytes: number;
  page_count: number;
  file_status: OrderFileStatus;
  created_at: string;
}

export interface OrderQuoteItemResult {
  order_file_id: string;
  original_filename: string;
  service_type: ServiceType;
  paper_size: PaperSize;
  print_mode: PrintMode;
  sidedness: Sidedness;
  orientation: Orientation;
  copies: number;
  page_selection: string;
  selected_page_count: number;
  sheet_count: number;
  billable_quantity: number;
  unit_price: number;
  pricing_unit: PricingUnit;
  line_total: number;
  currency: 'INR';
}

export interface OrderQuoteResult {
  items: OrderQuoteItemResult[];
  subtotal: number;
  minimum_order_charge: number;
  total_amount: number;
  currency: 'INR';
}

export interface OrderSummary {
  id: string;
  shop_id: string;
  order_number: string;
  order_status: OrderStatus;
  payment_method: PaymentMethod;
  payment_status: PaymentStatus;
  total_amount: number;
  currency: 'INR';
  customer_note: string | null;
  item_count?: number;
  file_count?: number;
  created_at: string;
  updated_at: string;
}

export interface PublicOrderTracking {
  order_number: string;
  order_status: OrderStatus;
  payment_method: PaymentMethod;
  payment_status: PaymentStatus;
  total_amount: number;
  currency: 'INR';
  customer_note: string | null;
  created_at: string;
  updated_at: string;
  shop: {
    shop_name: string;
    address: string;
    city: string;
    contact_number: string;
  };
  items: Array<{
    id: string;
    original_filename: string;
    service_type: ServiceType;
    paper_size: PaperSize;
    print_mode: PrintMode;
    sidedness: Sidedness;
    orientation: Orientation;
    copies: number;
    page_selection: string;
    selected_page_count: number;
    billable_quantity: number;
    unit_price: number;
    pricing_unit: PricingUnit;
    line_total: number;
  }>;
}

export interface CreatedOrderResponse {
  order_number: string;
  order_status: OrderStatus;
  payment_method: PaymentMethod;
  payment_status: PaymentStatus;
  total_amount: number;
  currency: 'INR';
  tracking_token: string;
  tracking_url: string;
}

// ---------------------------------------------------------------------------
// Phase 4: Shop Operations, Print Agents, Payments & Receipts
// ---------------------------------------------------------------------------
export const PRINT_JOB_STATUSES = [
  'CREATED',
  'DISPATCHED',
  'AGENT_RECEIVED',
  'SUBMITTED_TO_SPOOLER',
  'FAILED',
  'COMPLETED',
] as const;
export type PrintJobStatus = (typeof PRINT_JOB_STATUSES)[number];

export interface OwnerOverviewData {
  ordersToday: number;
  awaitingPayment: number;
  waitingToPrint: number;
  currentlyPrinting: number;
  readyForPickup: number;
  completedOrders: number;
  collectedTodayInr: number;
  pendingPaymentInr: number;
  printerOnlineCount: number;
  printerTotalCount: number;
}

export interface OrderStatusHistoryItem {
  id: string;
  order_id: string;
  actor_type: string;
  from_status: OrderStatus | null;
  to_status: OrderStatus;
  remarks: string | null;
  created_at: string;
}

export interface PrintAgent {
  id: string;
  shop_id: string;
  agent_name: string;
  machine_name: string | null;
  credential_prefix: string;
  is_active: boolean;
  is_online: boolean;
  printers: string[];
  last_seen_at: string | null;
  revoked_at: string | null;
  created_at: string;
}

export interface PrintJob {
  id: string;
  shop_id: string;
  order_id: string;
  order_item_id: string;
  order_file_id: string;
  agent_id: string | null;
  job_status: PrintJobStatus;
  attempt_number: number;
  printer_name: string | null;
  spooler_job_id: string | null;
  error_message: string | null;
  dispatched_at: string | null;
  received_at: string | null;
  submitted_at: string | null;
  created_at: string;
}

export interface PaymentRecord {
  id: string;
  shop_id: string;
  order_id: string;
  order_number?: string;
  provider: 'OFFLINE' | 'RAZORPAY';
  method: 'CASH' | 'UPI_OFFLINE' | 'CARD_OFFLINE' | 'ONLINE_PAYMENT';
  amount: number;
  currency: 'INR';
  status: PaymentStatus;
  provider_order_id: string | null;
  provider_payment_id: string | null;
  reference_number: string | null;
  confirmed_by: string | null;
  confirmed_at: string | null;
  notes: string | null;
  created_at: string;
}

export interface ReceiptRecord {
  id: string;
  receipt_number: string;
  shop_id: string;
  order_id: string;
  payment_id: string;
  amount_paid: number;
  currency: 'INR';
  payment_method: string;
  payment_reference: string;
  issued_at: string;
  order_number?: string;
  shop_name?: string;
  shop_address?: string;
  shop_city?: string;
  shop_contact?: string;
}

export interface OrderDetailResponse {
  order: OrderSummary & {
    subtotal_amount: number;
    minimum_order_charge: number;
  };
  items: PublicOrderTracking['items'];
  files: Array<{
    id: string;
    original_filename: string;
    mime_type: string;
    file_size_bytes: number;
    page_count: number;
    file_status: OrderFileStatus;
  }>;
  statusHistory: OrderStatusHistoryItem[];
  printJobs: PrintJob[];
  payments: PaymentRecord[];
  receipt: ReceiptRecord | null;
}
