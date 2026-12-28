import { PRODUCTS, productById, money, stars, productUrl, relatedProducts } from './products.js';
import { createViewer } from './viewer.js';
import { setupCart } from './cart.js';

const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const els = {
  content: document.querySelector('#productContent'),
  notFound: document.querySelector('#productNotFound'),
  crumbCategory: document.querySelector('#crumbCategory'),
  crumbName: document.querySelector('#crumbName'),
  stage: document.querySelector('#productStage'),
  loading: document.querySelector('#productLoading'),
  fallback: document.querySelector('#productFallback'),
  badge: document.querySelector('#productBadge'),
  rotateToggle: document.querySelector('#productRotateToggle'),
  resetViewButton: document.querySelector('#resetViewButton'),
  hint: document.querySelector('#detailHint'),
  category: document.querySelector('#productCategory'),
  name: document.querySelector('#productName'),
  brand: document.querySelector('#productBrand'),
  rating: document.querySelector('#productRating'),
  price: document.querySelector('#productPrice'),
  oldPrice: document.querySelector('#productOldPrice'),
  save: document.querySelector('#productSave'),
  desc: document.querySelector('#productDesc'),
  colourName: document.querySelector('#productColourName'),
  swatches: document.querySelector('#productSwatches'),
  qtyDecrease: document.querySelector('#qtyDecrease'),
  qtyIncrease: document.querySelector('#qtyIncrease'),
  qtyValue: document.querySelector('#qtyValue'),
  addButton: document.querySelector('#detailAddButton'),
  stock: document.querySelector('#productStock'),
  highlights: document.querySelector('#productHighlights'),
  specs: document.querySelector('#productSpecs'),
  about: document.querySelector('#productAbout'),
  credit: document.querySelector('#productCredit'),
  relatedGrid: document.querySelector('#relatedGrid'),
  cartButton: document.querySelector('#cartButton'),
  cartCount: document.querySelector('#cartCount'),
  cartDrawer: document.querySelector('#cartDrawer'),
  overlay: document.querySelector('#overlay'),
  closeCartButton: document.querySelector('#closeCartButton'),
  cartItems: document.querySelector('#cartItems'),
  cartEmpty: document.querySelector('#cartEmpty'),
  cartSubtotal: document.querySelector('#cartSubtotal'),
  checkoutButton: document.querySelector('#checkoutButton'),
  toast: document.querySelector('#toast'),
};

const store = setupCart({
  button: els.cartButton,
  count: els.cartCount,
  drawer: els.cartDrawer,
  overlay: els.overlay,
  closeButton: els.closeCartButton,
  items: els.cartItems,
  empty: els.cartEmpty,
  subtotal: els.cartSubtotal,
  checkout: els.checkoutButton,
  toast: els.toast,
});

if ('scrollRestoration' in history) history.scrollRestoration = 'manual';

const params = new URLSearchParams(window.location.search);
const requestedId = params.get('id');
const product = requestedId ? productById(requestedId) : PRODUCTS[0];

if (!product) {
  els.content.hidden = true;
  els.notFound.hidden = false;
  document.title = 'Product not found · NOVA 3D Store';
  window.scrollTo(0, 0);
} else {
  initProduct(product);
}

function initProduct(item) {
  const state = {
    colourIndex: item.defaultColour ?? 0,
    quantity: 1,
    maxQuantity: Math.min(10, item.stock),
    autoRotate: !prefersReducedMotion,
  };
  let viewer = null;

  const currentVariant = () => item.colours[state.colourIndex];

  document.title = `${item.name} · NOVA 3D Store`;
  const metaDescription = document.querySelector('meta[name="description"]');
  if (metaDescription) {
    metaDescription.setAttribute('content', `${item.desc} Interactive 3D preview on NOVA.`);
  }

  function renderDetails() {
    const variant = currentVariant();
    const savings = Math.round((1 - item.price / item.oldPrice) * 100);
    const lowStock = item.stock <= 5;

    els.crumbCategory.textContent = item.category;
    els.crumbCategory.href = `index.html?category=${encodeURIComponent(item.category)}`;
    els.crumbName.textContent = item.name;

    els.category.textContent = item.category;
    els.name.textContent = item.name;
    els.brand.innerHTML = `By <strong>${item.brand}</strong>${item.realProduct
      ? ` · <a href="${item.realProduct.url}" target="_blank" rel="noopener noreferrer">View original listing ↗</a>`
      : ''}`;
    els.rating.innerHTML = `${stars(item.rating)} <span>(${item.reviews.toLocaleString()} reviews)</span>`;
    els.price.textContent = money(item.price);
    els.oldPrice.textContent = money(item.oldPrice);
    els.save.textContent = `Save ${savings}%`;
    els.desc.textContent = item.desc;
    els.colourName.textContent = variant.name;
    els.stock.textContent = lowStock
      ? `Only ${item.stock} left`
      : `In stock · ${item.stock} available`;
    els.stock.classList.toggle('low', lowStock);

    els.highlights.innerHTML = item.highlights.map((highlight) => `<li>${highlight}</li>`).join('');
    els.specs.innerHTML = item.specs.map(([label, value]) => `<div><dt>${label}</dt><dd>${value}</dd></div>`).join('');
    els.about.textContent = item.about;
    els.credit.innerHTML = `3D model: <a href="${item.model.source}" target="_blank" rel="noopener noreferrer">${item.model.credit}</a> · <a href="${item.model.licenseUrl}" target="_blank" rel="noopener noreferrer">${item.model.license}</a>`;
    els.swatches.innerHTML = item.colours.map((colour, index) => `
      <button class="swatch" type="button" data-colour-index="${index}"
        style="background:${colour.hex}" aria-label="Show ${colour.name}"
        aria-pressed="${index === state.colourIndex}"></button>
    `).join('');
  }

  function updateQuantityControls() {
    els.qtyValue.textContent = state.quantity;
    els.qtyDecrease.disabled = state.quantity <= 1;
    els.qtyIncrease.disabled = state.quantity >= state.maxQuantity;
    els.addButton.textContent = state.quantity > 1 ? `Add ${state.quantity} to cart` : 'Add to cart';
    els.addButton.setAttribute('aria-label', `Add ${state.quantity} × ${item.name} (${currentVariant().name}) to cart`);
  }

  function updateRotateButton({ unavailable = false } = {}) {
    if (unavailable) {
      els.rotateToggle.disabled = true;
      els.rotateToggle.textContent = '3D unavailable';
      els.rotateToggle.removeAttribute('aria-pressed');
      els.resetViewButton.disabled = true;
      els.hint.hidden = true;
      return;
    }
    els.rotateToggle.disabled = false;
    els.rotateToggle.setAttribute('aria-pressed', String(state.autoRotate));
    els.rotateToggle.textContent = state.autoRotate ? 'Auto-rotate on' : 'Auto-rotate off';
    els.hint.hidden = false;
  }

  function renderRelated() {
    els.relatedGrid.innerHTML = relatedProducts(item, 4).map((related) => {
      const href = productUrl(related.id);
      return `
        <article class="product-card" data-product-id="${related.id}">
          <div class="product-visual">
            ${related.tag ? `<span class="product-tag">${related.tag}</span>` : ''}
            <span class="stock-pill">${related.stock <= 5 ? `Only ${related.stock} left` : `${related.stock} in stock`}</span>
            <img src="${related.image}" alt="${related.name}" loading="lazy" />
          </div>
          <div class="product-body">
            <p class="product-category">${related.category} · ${related.brand}</p>
            <h3 class="product-name"><a class="product-link" href="${href}">${related.name}</a></h3>
            <p class="rating">${stars(related.rating)} <span>(${related.reviews.toLocaleString()})</span></p>
            <p class="product-desc">${related.desc}</p>
            <div class="price-row">
              <span class="price">${money(related.price)}</span>
              <span class="old-price">${money(related.oldPrice)}</span>
            </div>
            <div class="card-actions">
              <button class="button primary" type="button" data-action="add" data-id="${related.id}">Add to cart</button>
              <a class="button ghost" href="${href}" aria-label="View ${related.name} in 3D">View in 3D</a>
            </div>
          </div>
        </article>
      `;
    }).join('');
  }

  async function startViewer() {
    viewer = await createViewer({
      stage: els.stage,
      loading: els.loading,
      fallback: els.fallback,
      badge: els.badge,
      initialProduct: item,
      initialFinish: state.colourIndex,
      onFallback: () => updateRotateButton({ unavailable: true }),
    });

    if (!viewer.isReady() || viewer.isFallback()) {
      els.badge.textContent = `${item.category} · flat preview`;
      viewer.setFinish(state.colourIndex);
      updateRotateButton({ unavailable: true });
      return;
    }

    viewer.setAutoRotate(state.autoRotate);
    viewer.setFinish(state.colourIndex);
    updateRotateButton();
  }

  /* events */

  els.swatches.addEventListener('click', (event) => {
    const button = event.target.closest('[data-colour-index]');
    if (!button) return;
    const index = Number(button.dataset.colourIndex);
    if (!item.colours[index] || index === state.colourIndex) return;
    state.colourIndex = index;
    renderDetails();
    updateQuantityControls();
    viewer?.setFinish(index);
  });

  els.qtyDecrease.addEventListener('click', () => {
    state.quantity = Math.max(1, state.quantity - 1);
    updateQuantityControls();
  });

  els.qtyIncrease.addEventListener('click', () => {
    state.quantity = Math.min(state.maxQuantity, state.quantity + 1);
    updateQuantityControls();
  });

  els.addButton.addEventListener('click', () => {
    store.addToCart(item.id, { variantIndex: state.colourIndex, quantity: state.quantity });
  });

  els.rotateToggle.addEventListener('click', () => {
    if (!viewer?.isReady()) return;
    state.autoRotate = !state.autoRotate;
    viewer.setAutoRotate(state.autoRotate);
    updateRotateButton();
  });

  els.resetViewButton.addEventListener('click', () => {
    if (viewer?.isReady()) viewer.resetView();
  });

  els.relatedGrid.addEventListener('click', (event) => {
    const button = event.target.closest('[data-action="add"]');
    if (!button) return;
    const related = productById(button.dataset.id);
    if (related) store.addToCart(related.id, { variantIndex: related.defaultColour ?? 0 });
  });

  /* start */

  window.scrollTo(0, 0);
  renderDetails();
  updateQuantityControls();
  updateRotateButton();
  renderRelated();
  startViewer();
}
