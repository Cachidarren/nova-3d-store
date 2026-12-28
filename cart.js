import { productById, money } from './products.js';

const STORAGE_KEY = 'nova-3d-cart';
const cart = new Map();
let ui = null;
let toastTimer = null;

function loadCart() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
    if (!Array.isArray(saved)) return;
    saved.forEach(([key, item]) => {
      if (key && item && productById(item.id) && Number(item.qty) > 0) {
        cart.set(key, { ...item, qty: Math.floor(Number(item.qty)) });
      }
    });
  } catch { /* storage can be unavailable in some previews */ }
}

function persistCart() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify([...cart.entries()]));
  } catch { /* the cart still works for this page view */ }
}

function cartTotals() {
  let count = 0;
  let subtotal = 0;
  for (const item of cart.values()) {
    count += item.qty;
    subtotal += item.qty * productById(item.id).price;
  }
  return { count, subtotal };
}

function showToast(message) {
  if (!ui?.toast) return;
  ui.toast.textContent = message;
  ui.toast.hidden = false;
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => { ui.toast.hidden = true; }, 3400);
}

function renderCart() {
  if (!ui) return;
  const { count, subtotal } = cartTotals();
  ui.count.textContent = count;
  ui.count.setAttribute('aria-label', `${count} item${count === 1 ? '' : 's'}`);
  ui.subtotal.textContent = money(subtotal);
  ui.checkout.disabled = count === 0;
  ui.empty.hidden = count !== 0;
  ui.items.hidden = count === 0;

  ui.items.innerHTML = [...cart.entries()].map(([key, item]) => {
    const product = productById(item.id);
    return `
      <div class="cart-item">
        <div class="cart-thumb"><img src="${product.image}" alt="" /></div>
        <div class="cart-info">
          <strong class="cart-item-name">${product.name}</strong>
          <span class="muted-line">${item.colourName} · ${money(product.price)}</span>
          <div class="cart-item-bottom">
            <div class="qty-controls">
              <button type="button" data-cart-action="decrease" data-key="${key}" aria-label="Decrease quantity of ${product.name}">−</button>
              <span aria-label="Quantity">${item.qty}</span>
              <button type="button" data-cart-action="increase" data-key="${key}" aria-label="Increase quantity of ${product.name}">+</button>
            </div>
            <span class="cart-item-price">${money(product.price * item.qty)}</span>
          </div>
        </div>
        <button class="remove-button" type="button" data-cart-action="remove" data-key="${key}" aria-label="Remove ${product.name} from cart">×</button>
      </div>
    `;
  }).join('');
}

function openCart() {
  if (!ui) return;
  ui.drawer.hidden = false;
  ui.overlay.hidden = false;
  ui.button.setAttribute('aria-expanded', 'true');
  document.body.classList.add('cart-open');
  ui.closeButton.focus();
}

function closeCart({ restoreFocus = true } = {}) {
  if (!ui) return;
  ui.drawer.hidden = true;
  ui.overlay.hidden = true;
  ui.button.setAttribute('aria-expanded', 'false');
  document.body.classList.remove('cart-open');
  if (restoreFocus) ui.button.focus();
}

function addToCart(productId, { variantIndex = 0, quantity = 1 } = {}) {
  const product = productById(productId);
  if (!product) return 0;
  const variant = product.colours[variantIndex] || product.colours[0];
  const key = `${productId}:${variant.hex}`;
  const existing = cart.get(key);
  if (existing) existing.qty += quantity;
  else cart.set(key, { id: productId, qty: quantity, colourName: variant.name, hex: variant.hex });
  persistCart();
  renderCart();
  const unit = quantity === 1 ? '' : ` × ${quantity}`;
  showToast(`Added ${product.name} (${variant.name})${unit} to your cart.`);
  return quantity;
}

/**
 * Wires the shared cart drawer. Both pages use the same element ids.
 */
export function setupCart(refs) {
  loadCart();
  ui = refs;
  ui.button.setAttribute('aria-expanded', 'false');

  ui.button.addEventListener('click', openCart);
  ui.closeButton.addEventListener('click', () => closeCart());
  ui.overlay.addEventListener('click', () => closeCart());

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !ui.drawer.hidden) closeCart();
  });

  ui.items.addEventListener('click', (event) => {
    const button = event.target.closest('[data-cart-action]');
    if (!button) return;
    const key = button.dataset.key;
    const item = cart.get(key);
    if (!item) return;
    const action = button.dataset.cartAction;
    if (action === 'increase') item.qty += 1;
    if (action === 'decrease') item.qty -= 1;
    if (action === 'remove' || item.qty <= 0) cart.delete(key);
    persistCart();
    renderCart();
  });

  ui.checkout.addEventListener('click', () => {
    if (cart.size === 0) return;
    cart.clear();
    persistCart();
    renderCart();
    closeCart();
    showToast('Demo checkout complete — no payment was taken and no order was placed.');
  });

  renderCart();

  return {
    addToCart,
    openCart,
    closeCart,
    renderCart,
    toast: showToast,
    getCount: () => cartTotals().count,
    getSubtotal: () => cartTotals().subtotal,
  };
}
