/**
 * ID & Delivery Date generators following Superdrycleaners Blueprint Sections 5 & 9.
 * - Customer ID: <STORE_CODE>-<6-digit-seq> e.g., CHA-000123
 * - Garment ID:  <STORE_CODE>-<MMDD>-<5-digit-bill>-<2-digit-item> e.g., CHA-1201-00045-03
 * - Delivery rule: 2-3 days based on service, +1 extra day if pickup is after 4:00 PM.
 */

function pad(num, width) {
  return String(num).padStart(width, '0');
}

export function formatCustomerId(storeCode, seqNumber) {
  return `${storeCode.toUpperCase()}-${pad(seqNumber, 6)}`;
}

export function formatBillNumber(storeCode, mmdd, billSeq) {
  return `${storeCode.toUpperCase()}-${mmdd}-${pad(billSeq, 5)}`;
}

export function formatGarmentId(storeCode, mmdd, billSeq, itemIndex) {
  return `${storeCode.toUpperCase()}-${mmdd}-${pad(billSeq, 5)}-${pad(itemIndex, 2)}`;
}

export function getMmdd(date = new Date()) {
  const mm = pad(date.getMonth() + 1, 2);
  const dd = pad(date.getDate(), 2);
  return `${mm}${dd}`;
}

/**
 * Calculates delivery date based on pickup timestamp and service turnaround days.
 * @param {string|Date} pickupInput
 * @param {number} baseDays - 2 or 3 days from service config
 * @returns {{ deliveryDate: string, totalDays: number, isLatePickup: boolean, baseDays: number }}
 */
export function calculateDeliveryDate(pickupInput, baseDays = 2) {
  const pickup = pickupInput ? new Date(pickupInput) : new Date();
  const safeBaseDays = Math.max(1, Number(baseDays) || 2);
  const hours = pickup.getHours();
  const minutes = pickup.getMinutes();

  // After 4:00 PM adds +1 extra day
  const isLatePickup = hours > 16 || (hours === 16 && minutes > 0);
  const totalDays = safeBaseDays + (isLatePickup ? 1 : 0);

  const delivery = new Date(pickup);
  delivery.setDate(delivery.getDate() + totalDays);

  const yyyy = delivery.getFullYear();
  const mm = pad(delivery.getMonth() + 1, 2);
  const dd = pad(delivery.getDate(), 2);

  return {
    deliveryDate: `${yyyy}-${mm}-${dd}`,
    totalDays,
    isLatePickup,
    baseDays: safeBaseDays
  };
}
