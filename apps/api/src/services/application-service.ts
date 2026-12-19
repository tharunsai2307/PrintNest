import type {
  ApplicationCompletion,
  ApplicationReviewHistoryItem,
  Profile,
  Shop,
  ShopApplication,
  ShopApplicationDetail,
  ShopDocument,
  ShopPaymentProfileSummary,
  ShopPricing,
} from '@quickxerox/shared';
import { supabaseAdmin } from '../lib/supabase';
import { AppError } from '../plugins/error-handler';

const SIGNED_URL_TTL_SECONDS = 300;

export function computeApplicationCompletion(
  shop: Shop,
  pricing: ShopPricing[],
  paymentProfile: ShopPaymentProfileSummary | null,
  documents: ShopDocument[]
): ApplicationCompletion {
  const missingFields: string[] = [];

  if (!shop.shop_name?.trim() || shop.shop_name === 'Untitled Shop') {
    missingFields.push('Shop name');
  }
  if (!shop.contact_number?.trim()) missingFields.push('Shop contact number');
  if (!shop.address?.trim()) missingFields.push('Full address');
  if (!shop.city?.trim()) missingFields.push('City');
  if (!shop.state?.trim()) missingFields.push('State');
  if (!/^\d{6}$/.test(shop.pincode ?? '')) missingFields.push('Valid 6-digit PIN code');
  if (shop.latitude === null || shop.longitude === null) {
    missingFields.push('Shop map coordinates (latitude & longitude)');
  }
  if (!shop.opening_hours || Object.keys(shop.opening_hours).length === 0) {
    missingFields.push('Opening hours');
  }

  // Require at least A4 B&W Single-Sided printing pricing
  const hasBasePricing = pricing.some(
    (p) =>
      p.service_type === 'PRINTING' &&
      p.paper_size === 'A4' &&
      p.print_mode === 'BLACK_AND_WHITE' &&
      p.sidedness === 'SINGLE_SIDED' &&
      p.price_per_page >= 0
  );
  if (!hasBasePricing) {
    missingFields.push('Initial pricing (at least A4 B&W Single-Sided)');
  }

  if (!paymentProfile) {
    missingFields.push('UPI and bank payment information');
  } else {
    if (!paymentProfile.upi_id) missingFields.push('UPI ID');
    if (!paymentProfile.payee_name) missingFields.push('UPI payee name');
    if (!paymentProfile.account_holder_name) missingFields.push('Bank account holder name');
    if (!paymentProfile.bank_name) missingFields.push('Bank name');
    if (!paymentProfile.ifsc_code) missingFields.push('IFSC code');
  }

  const hasLicenseOrId = documents.some(
    (d) => d.document_type === 'BUSINESS_LICENSE' || d.document_type === 'OWNER_ID_PROOF'
  );
  if (!hasLicenseOrId) {
    missingFields.push('Verification document (Business License or Owner ID Proof)');
  }

  const totalChecks = 11;
  const completedChecks = Math.max(0, totalChecks - missingFields.length);
  const percentage = Math.round((completedChecks / totalChecks) * 100);

  return {
    percentage,
    missingFields,
    isReadyToSubmit: missingFields.length === 0,
  };
}

export async function loadApplicationDetail(
  applicationId: string,
  options: { ownerId?: string; includeSignedUrls?: boolean } = {}
): Promise<ShopApplicationDetail> {
  const { data: application, error: appError } = await supabaseAdmin
    .from('shop_applications')
    .select('*')
    .eq('id', applicationId)
    .maybeSingle<ShopApplication>();

  if (appError) {
    throw new AppError(500, 'APPLICATION_FETCH_FAILED', 'Unable to load application');
  }
  if (!application) {
    throw new AppError(404, 'APPLICATION_NOT_FOUND', 'Shop application not found');
  }

  const { data: shop, error: shopError } = await supabaseAdmin
    .from('shops')
    .select('*')
    .eq('id', application.shop_id)
    .maybeSingle<Shop>();

  if (shopError || !shop) {
    throw new AppError(404, 'SHOP_NOT_FOUND', 'Associated shop not found');
  }

  if (options.ownerId && shop.owner_id !== options.ownerId) {
    throw new AppError(403, 'FORBIDDEN', 'You do not have access to this application');
  }

  const [ownerRes, pricingRes, paymentRes, docsRes, historyRes] = await Promise.all([
    supabaseAdmin
      .from('profiles')
      .select('id, full_name, email, phone, account_status')
      .eq('id', shop.owner_id)
      .single<Pick<Profile, 'id' | 'full_name' | 'email' | 'phone' | 'account_status'>>(),
    supabaseAdmin
      .from('shop_pricing')
      .select('*')
      .eq('shop_id', shop.id)
      .order('service_type', { ascending: true }),
    supabaseAdmin
      .from('shop_payment_profiles')
      .select(
        'id, shop_id, upi_id, payee_name, upi_qr_document_id, account_holder_name, bank_name, account_number_last4, ifsc_code, created_at, updated_at'
      )
      .eq('shop_id', shop.id)
      .maybeSingle<ShopPaymentProfileSummary>(),
    supabaseAdmin
      .from('shop_documents')
      .select('*')
      .eq('application_id', application.id)
      .order('created_at', { ascending: false }),
    supabaseAdmin
      .from('application_review_history')
      .select('*, profiles:reviewer_id(full_name)')
      .eq('application_id', application.id)
      .order('created_at', { ascending: false }),
  ]);

  if (ownerRes.error || !ownerRes.data) {
    throw new AppError(500, 'OWNER_FETCH_FAILED', 'Unable to load shop owner profile');
  }

  const pricing = (pricingRes.data ?? []) as ShopPricing[];
  const paymentProfile = paymentRes.data ?? null;
  const rawDocs = (docsRes.data ?? []) as Array<
    ShopDocument & { storage_bucket: string; storage_path: string }
  >;

  const documents: ShopDocument[] = await Promise.all(
    rawDocs.map(async (doc) => {
      let signed_url: string | undefined;
      if (options.includeSignedUrls) {
        const { data: signedData } = await supabaseAdmin.storage
          .from(doc.storage_bucket)
          .createSignedUrl(doc.storage_path, SIGNED_URL_TTL_SECONDS);
        signed_url = signedData?.signedUrl;
      }
      return {
        id: doc.id,
        shop_id: doc.shop_id,
        application_id: doc.application_id,
        owner_id: doc.owner_id,
        document_type: doc.document_type,
        file_name: doc.file_name,
        mime_type: doc.mime_type,
        file_size_bytes: doc.file_size_bytes,
        created_at: doc.created_at,
        updated_at: doc.updated_at,
        ...(signed_url ? { signed_url } : {}),
      };
    })
  );

  const rawHistory = (historyRes.data ?? []) as Array<
    ApplicationReviewHistoryItem & { profiles?: { full_name?: string } | null }
  >;

  const history: ApplicationReviewHistoryItem[] = rawHistory.map((item) => ({
    id: item.id,
    application_id: item.application_id,
    shop_id: item.shop_id,
    reviewer_id: item.reviewer_id,
    reviewer_name: item.profiles?.full_name ?? undefined,
    action: item.action,
    from_status: item.from_status,
    to_status: item.to_status,
    remarks: item.remarks,
    created_at: item.created_at,
  }));

  const completion = computeApplicationCompletion(shop, pricing, paymentProfile, documents);

  return {
    application,
    shop,
    owner: ownerRes.data,
    pricing,
    paymentProfile,
    documents,
    history,
    completion,
  };
}
