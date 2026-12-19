import {
  parsePageRange,
  type OrderQuoteItemResult,
  type OrderQuoteResult,
  type PrintPreferenceItemInput,
  type Shop,
  type ShopPricing,
} from '@quickxerox/shared';
import { AppError } from '../plugins/error-handler';

export interface ValidatedOrderFileRecord {
  id: string;
  shop_id: string;
  order_id: string | null;
  original_filename: string;
  page_count: number;
  file_status: string;
}

export interface ComputedQuoteWithPricing extends OrderQuoteResult {
  matchedPricingIds: Map<number, string>;
}

export function calculateServerOrderQuote(
  shop: Pick<Shop, 'id' | 'minimum_order_charge'>,
  activePricing: ShopPricing[],
  filesById: Map<string, ValidatedOrderFileRecord>,
  items: PrintPreferenceItemInput[]
): ComputedQuoteWithPricing {
  const quoteItems: OrderQuoteItemResult[] = [];
  const matchedPricingIds = new Map<number, string>();
  let subtotalPaise = 0;

  items.forEach((item, index) => {
    const file = filesById.get(item.order_file_id);
    if (!file || file.shop_id !== shop.id) {
      throw new AppError(
        400,
        'INVALID_ORDER_FILE',
        'One or more uploaded files do not belong to this shop'
      );
    }
    if (file.file_status !== 'AVAILABLE') {
      throw new AppError(400, 'FILE_UNAVAILABLE', `File "${file.original_filename}" is not available`);
    }
    if (file.order_id !== null) {
      throw new AppError(
        409,
        'FILE_ALREADY_ORDERED',
        `File "${file.original_filename}" has already been attached to an order`
      );
    }

    const pageCheck = parsePageRange(item.page_selection, file.page_count);
    if (!pageCheck.valid) {
      throw new AppError(400, 'INVALID_PAGE_RANGE', `${file.original_filename}: ${pageCheck.error}`);
    }

    const matchedPricing = activePricing.find(
      (p) =>
        p.is_active &&
        p.service_type === item.service_type &&
        p.paper_size === item.paper_size &&
        p.print_mode === item.print_mode &&
        p.sidedness === item.sidedness
    );

    if (!matchedPricing) {
      throw new AppError(
        400,
        'UNSUPPORTED_SERVICE_COMBINATION',
        `This shop does not offer ${item.service_type} (${item.paper_size}, ${item.print_mode}, ${item.sidedness})`
      );
    }

    const selectedPageCount = pageCheck.count;
    const sheetCount =
      item.sidedness === 'DOUBLE_SIDED'
        ? Math.ceil(selectedPageCount / 2)
        : selectedPageCount;

    let billableQuantity: number;
    if (matchedPricing.pricing_unit === 'PER_SHEET') {
      billableQuantity = sheetCount * item.copies;
    } else if (matchedPricing.pricing_unit === 'PER_DOCUMENT') {
      billableQuantity = item.copies;
    } else {
      billableQuantity = selectedPageCount * item.copies;
    }

    const unitPricePaise = Math.round(Number(matchedPricing.price_per_page) * 100);
    const lineTotalPaise = unitPricePaise * billableQuantity;
    subtotalPaise += lineTotalPaise;

    matchedPricingIds.set(index, matchedPricing.id);
    quoteItems.push({
      order_file_id: file.id,
      original_filename: file.original_filename,
      service_type: item.service_type,
      paper_size: item.paper_size,
      print_mode: item.print_mode,
      sidedness: item.sidedness,
      orientation: item.orientation,
      copies: item.copies,
      page_selection: item.page_selection || 'ALL',
      selected_page_count: selectedPageCount,
      sheet_count: sheetCount,
      billable_quantity: billableQuantity,
      unit_price: unitPricePaise / 100,
      pricing_unit: matchedPricing.pricing_unit,
      line_total: lineTotalPaise / 100,
      currency: 'INR',
    });
  });

  const minChargePaise = Math.round(Number(shop.minimum_order_charge ?? 0) * 100);
  const totalPaise = Math.max(subtotalPaise, minChargePaise);

  return {
    items: quoteItems,
    subtotal: subtotalPaise / 100,
    minimum_order_charge: minChargePaise / 100,
    total_amount: totalPaise / 100,
    currency: 'INR',
    matchedPricingIds,
  };
}
