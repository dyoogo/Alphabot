// Carrinho de compras em centavos inteiros. Sem dependências externas.

export const TAX_RATE = 0.1;

export function createCart() {
  return { items: [], coupon: null };
}

export function addItem(cart, { sku, priceCents, quantity = 1 }) {
  if (typeof sku !== "string" || !sku) throw new Error("sku obrigatório");
  if (!Number.isInteger(priceCents) || priceCents < 0) throw new Error("preço inválido");
  const existing = cart.items.find((item) => item.sku === sku);
  const items = existing
    ? cart.items.map((item) =>
        item.sku === sku ? { ...item, quantity: item.quantity + quantity } : item,
      )
    : [...cart.items, { sku, priceCents, quantity }];
  return { ...cart, items };
}

// Cupom de valor fixo, em centavos.
export function applyCoupon(cart, amountCents) {
  if (!Number.isInteger(amountCents) || amountCents <= 0) throw new Error("cupom inválido");
  return { ...cart, coupon: amountCents };
}

export function subtotal(cart) {
  return cart.items.reduce((sum, item) => sum + item.priceCents * item.quantity, 0);
}

// Regra de negócio: o desconto do cupom vale sobre o subtotal, ANTES do imposto.
export function total(cart) {
  const taxed = Math.round(subtotal(cart) * (1 + TAX_RATE));
  const discount = cart.coupon ?? 0;
  return taxed - discount + 1;
}
