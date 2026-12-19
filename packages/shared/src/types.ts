export const USER_ROLES = ['SHOP_OWNER', 'PLATFORM_ADMIN'] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const ACCOUNT_STATUSES = ['ACTIVE', 'SUSPENDED', 'DISABLED'] as const;
export type AccountStatus = (typeof ACCOUNT_STATUSES)[number];

export const SHOP_STATUSES = [
  'DRAFT',
  'PENDING_REVIEW',
  'APPROVED',
  'REJECTED',
  'SUSPENDED',
] as const;
export type ShopStatus = (typeof SHOP_STATUSES)[number];

export const APPLICATION_STATUSES = [
  'PENDING',
  'UNDER_REVIEW',
  'APPROVED',
  'REJECTED',
] as const;
export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];

export const SERVICE_TYPES = ['PRINTING', 'PHOTOCOPY', 'LAMINATION', 'BINDING'] as const;
export type ServiceType = (typeof SERVICE_TYPES)[number];

export const PAPER_SIZES = ['A4', 'A3', 'LETTER', 'LEGAL'] as const;
export type PaperSize = (typeof PAPER_SIZES)[number];

export const PRINT_MODES = ['BLACK_AND_WHITE', 'COLOR'] as const;
export type PrintMode = (typeof PRINT_MODES)[number];

export const SIDEDNESS_OPTIONS = ['SINGLE_SIDED', 'DOUBLE_SIDED'] as const;
export type Sidedness = (typeof SIDEDNESS_OPTIONS)[number];

export interface DayHours {
  open: string;
  close: string;
  closed: boolean;
}

export type OpeningHours = Partial<
  Record<
    'monday' | 'tuesday' | 'wednesday' | 'thursday' | 'friday' | 'saturday' | 'sunday',
    DayHours
  >
>;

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
  created_at: string;
  updated_at: string;
}

export interface ShopApplication {
  id: string;
  shop_id: string;
  application_status: ApplicationStatus;
  submitted_at: string;
  reviewed_at: string | null;
  reviewed_by: string | null;
  admin_remarks: string | null;
  created_at: string;
  updated_at: string;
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

export interface ShopPricing {
  id: string;
  shop_id: string;
  service_type: ServiceType;
  paper_size: PaperSize;
  print_mode: PrintMode;
  sidedness: Sidedness;
  price_per_page: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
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
}

export interface AuthMeData {
  user: {
    id: string;
    email: string;
  };
  profile: Profile;
}

export interface AdminOverviewData {
  totalShops: number;
  pendingApplications: number;
  activeOwners: number;
}
