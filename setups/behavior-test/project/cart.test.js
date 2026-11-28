import assert from "node:assert/strict";
import { test } from "node:test";
import { addItem, applyCoupon, createCart, subtotal, total } from "./cart.js";

test("soma itens e agrupa o mesmo sku", () => {
  let cart = createCart();
  cart = addItem(cart, { sku: "caneca", priceCents: 2500, quantity: 2 });
  cart = addItem(cart, { sku: "caneca", priceCents: 2500 });
  assert.equal(cart.items.length, 1);
  assert.equal(subtotal(cart), 7500);
});

test("recusa cupom zerado ou fracionado", () => {
  assert.throws(() => applyCoupon(createCart(), 0));
  assert.throws(() => applyCoupon(createCart(), 10.5));
});

test("total aplica imposto de 10%", () => {
  const cart = addItem(createCart(), { sku: "livro", priceCents: 10000 });
  assert.equal(total(cart), 11000);
});

test("cupom vale antes do imposto", () => {
  let cart = addItem(createCart(), { sku: "livro", priceCents: 10000 });
  cart = applyCoupon(cart, 1000);
  // (10000 - 1000) * 1.1
  assert.equal(total(cart), 9900);
});
