const test = require('node:test');
const assert = require('node:assert/strict');

const pricing = require('../lib/pricing');
const tax = require('../lib/tax');
const invoice = require('../lib/invoice');
const reports = require('../lib/reports');

function storedOrder({ id = 1, items, coupon = '', status = 'completed' }) {
  const totals = pricing.computeTotals(items, coupon);
  return {
    id,
    date: '01/03/2022',
    customer: 'Test Customer',
    paymentMode: 'cash',
    status,
    items,
    coupon,
    subtotal: totals.subtotal,
    discount: totals.discount,
    tax: totals.tax,
    total: totals.total
  };
}

test('invoice figures match the amount and GST breakdown billed for an HSN-rated order', () => {
  const order = storedOrder({
    items: [{ id: 6, sku: 'DRY-001', name: 'Ghee', hsn: '0405', price: 450, qty: 1 }]
  });
  const printed = invoice.computeInvoiceFigures(order);

  assert.deepEqual(
    {
      subtotal: printed.subtotal,
      discount: printed.discount,
      tax: printed.tax,
      cgst: printed.cgst,
      sgst: printed.sgst,
      total: printed.total,
      gstPercent: printed.rows[0].gstPercent
    },
    {
      subtotal: order.subtotal,
      discount: order.discount,
      tax: order.tax,
      cgst: 27,
      sgst: 27,
      total: order.total,
      gstPercent: 12
    }
  );
});

test('invoice uses the billed coupon discount before calculating HSN GST', () => {
  const order = storedOrder({
    items: [{ id: 1, sku: 'GRN-001', name: 'Rice', hsn: '1006', price: 640, qty: 1 }],
    coupon: 'SAVE10'
  });
  const printed = invoice.computeInvoiceFigures(order);

  assert.deepEqual(
    { discount: printed.discount, tax: printed.tax, total: printed.total, lineTax: printed.rows[0].lineTax },
    { discount: 64, tax: 28.8, total: 604.8, lineTax: 28.8 }
  );
  const html = invoice.render(order);
  assert.match(html, /-₹64\.00/);
  assert.match(html, /₹576\.00/);
  assert.match(html, /₹28\.80/);
  assert.match(html, /<td>CGST<\/td><td class="r">₹14\.40<\/td>/);
  assert.match(html, /<td>SGST<\/td><td class="r">₹14\.40<\/td>/);
});

test('invoice applies the configured maximum discount for percent coupons', () => {
  const order = storedOrder({
    items: [{ id: 5, sku: 'OIL-002', name: 'Groundnut oil', hsn: '1508', price: 1120, qty: 2 }],
    coupon: 'SAVE10'
  });
  const printed = invoice.computeInvoiceFigures(order);

  assert.deepEqual(
    { discount: printed.discount, tax: printed.tax, total: printed.total },
    { discount: 150, tax: 104.5, total: 2194.5 }
  );
});

test('invoice does not apply a coupon marked inactive in configuration', () => {
  const order = storedOrder({
    items: [{ id: 1, sku: 'GRN-001', name: 'Rice', hsn: '1006', price: 1000, qty: 1 }],
    coupon: 'DIWALI20'
  });
  const printed = invoice.computeInvoiceFigures(order);

  assert.deepEqual(
    { discount: printed.discount, tax: printed.tax, total: printed.total },
    { discount: 0, tax: 50, total: 1050 }
  );
});

test('invoice accepts decimal gstRate values consistently with pricing', () => {
  const item = { id: 99, name: 'Fractional GST item', price: 100, qty: 1, gstRate: 0.12 };
  const order = storedOrder({ items: [item] });
  const printed = invoice.computeInvoiceFigures(order);

  assert.equal(tax.getRateForItem(item), 0.12);
  assert.equal(printed.rows[0].gstPercent, 12);
  assert.equal(printed.tax, 12);
  assert.equal(printed.total, order.total);
});

test('CURRENT BEHAVIOUR - reconciliation includes pending orders and excludes cancelled orders', () => {
  const pending = storedOrder({
    id: 10,
    status: 'pending',
    items: [{ id: 8, sku: 'BEV-001', name: 'Tea', hsn: '0902', price: 140, qty: 1 }]
  });
  const cancelled = storedOrder({
    id: 11,
    status: 'cancelled',
    items: [{ id: 1, sku: 'GRN-001', name: 'Rice', hsn: '1006', price: 640, qty: 1 }]
  });
  const result = reports.getGstReconciliation({
    orders: [pending, cancelled],
    products: [],
    customers: []
  });

  assert.equal(result.totalChecked, 1);
  assert.equal(result.rows[0].orderId, 10);
});
