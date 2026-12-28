import { PRODUCTS, productById, money, stars, productUrl } from './products.js';
import { createViewer } from './viewer.js';
import { setupCart } from './cart.js';

const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const state = {
  query: '',
  category: 'All',
  sort: 'featured',
  featuredId: 'sheen-velvet-accent-chair',
  variantByProduct: new Map(PRODUCTS.map((product) => [product.id, product.defaultColour ?? 0])),
};

const els = {
  headerSearch: document.querySelector('#headerSearch'),
  searchInput: document.querySelector('#searchInput'),
  sortSelect: document.querySelector('#sortSelect'),
  categoryPills: document.querySelector('#categoryPills'),
  productGrid: document.querySelector('#productGrid'),
  emptyState: document.querySelector('#emptyState'),
  resultCount: document.querySelector('#resultCount'),
  clearFiltersButton: document.querySelector('#clearFiltersButton'),
  featuredName: document.querySelector('#featuredName'),
  featuredPrice: document.querySelector('#featuredPrice'),
  featuredOldPrice: document.querySelector('#featuredOldPrice'),
  featuredDesc: document.querySelector('#featuredDesc'),
  featuredLink: document.querySelector('#featuredLink'),
  colourSwatches: document.querySelector('#colourSwatches'),
  colourName: document.querySelector('#colourName'),
  addFeaturedButton: document.querySelector('#addFeaturedButton'),
  rotateToggle: document.querySelector('#rotateToggle'),
  stage: document.querySelector('#stage'),
  stageLoading: document.querySelector('#stageLoading'),
  stageFallback: document.querySelector('#stageFallback'),
  stageBadge: document.querySelector('#stageBadge'),
  stageHint: document.querySelector('#stageHint'),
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

const categoryParam = new URLSearchParams(window.location.search).get('category');
const categoryNames = ['All', ...new Set(PRODUCTS.map((product) => product.category))];
if (categoryParam && categoryNames.includes(categoryParam)) state.category = categoryParam;

const selectedIndex = (product) => state.variantByProduct.get(product.id) ?? product.defaultColour ?? 0;
const currentVariant = (product) => product.colours[selectedIndex(product)] || product.colours[0];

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

function filteredProducts() {
  const query = state.query.trim().toLowerCase();
  const list = PRODUCTS.filter((product) => {
    const inCategory = state.category === 'All' || product.category === state.category;
    const haystack = `${product.name} ${product.brand} ${product.category} ${product.desc}`.toLowerCase();
    return inCategory && (!query || haystack.includes(query));
  });

  switch (state.sort) {
    case 'price-asc': list.sort((a, b) => a.price - b.price); break;
    case 'price-desc': list.sort((a, b) => b.price - a.price); break;
    case 'rating': list.sort((a, b) => b.rating - a.rating || b.reviews - a.reviews); break;
    case 'name': list.sort((a, b) => a.name.localeCompare(b.name)); break;
    default: break;
  }
  return list;
}

function renderCategories() {
  const categories = ['All', ...new Set(PRODUCTS.map((product) => product.category))];
  els.categoryPills.innerHTML = categories.map((category) => `
    <button class="pill" type="button" role="tab" data-category="${category}"
      aria-selected="${state.category === category}">${category}</button>
  `).join('');
}

function renderProducts() {
  const list = filteredProducts();
  els.resultCount.textContent = `${list.length} piece${list.length === 1 ? '' : 's'}`;
  els.emptyState.hidden = list.length !== 0;

  els.productGrid.innerHTML = list.map((product) => {
    const href = productUrl(product.id);
    const lowStock = product.stock <= 5;
    return `
      <article class="product-card" data-product-id="${product.id}">
        <div class="product-visual">
          ${product.tag ? `<span class="product-tag">${product.tag}</span>` : ''}
          <span class="stock-pill">${lowStock ? `Only ${product.stock} left` : `${product.stock} in stock`}</span>
          <img src="${product.image}" alt="${product.name}" loading="lazy" />
        </div>
        <div class="product-body">
          <p class="product-category">${product.category} · ${product.brand}</p>
          <h3 class="product-name">
            <a class="product-link" href="${href}">${product.name}</a>
          </h3>
          <p class="rating" aria-label="Rated ${product.rating} out of 5 from ${product.reviews} reviews">
            ${stars(product.rating)} <span>(${product.reviews.toLocaleString()})</span>
          </p>
          <p class="product-desc">${product.desc}</p>
          <div class="price-row">
            <span class="price">${money(product.price)}</span>
            <span class="old-price">${money(product.oldPrice)}</span>
          </div>
          <div class="card-actions">
            <button class="button primary" type="button" data-action="add" data-id="${product.id}">Add to cart</button>
            <a class="button ghost" href="${href}" aria-label="View ${product.name} in 3D on its product page">View in 3D</a>
          </div>
        </div>
      </article>
    `;
  }).join('');
}

function renderFeaturedMeta() {
  const product = productById(state.featuredId);
  const variant = currentVariant(product);
  els.featuredName.textContent = product.name;
  els.featuredPrice.textContent = money(product.price);
  els.featuredOldPrice.textContent = money(product.oldPrice);
  els.featuredDesc.textContent = product.desc;
  els.featuredLink.href = productUrl(product.id);
  els.colourName.textContent = variant.name;
  els.colourSwatches.innerHTML = product.colours.map((colour, index) => `
    <button class="swatch" type="button" data-colour-index="${index}"
      style="background:${colour.hex}" aria-label="Show ${colour.name}"
      aria-pressed="${index === selectedIndex(product)}"></button>
  `).join('');
}

function setQuery(value, source) {
  state.query = value;
  if (source !== els.searchInput) els.searchInput.value = value;
  if (els.headerSearch && source !== els.headerSearch) els.headerSearch.value = value;
  renderProducts();
}

/* ------------------------------ 3D viewer ------------------------------ */

let viewer = null;
let autoRotate = !prefersReducedMotion;

function updateRotateToggle({ unavailable = false } = {}) {
  if (unavailable) {
    els.rotateToggle.disabled = true;
    els.rotateToggle.textContent = '3D preview unavailable';
    els.rotateToggle.removeAttribute('aria-pressed');
    els.stageHint.hidden = true;
    return;
  }
  els.rotateToggle.disabled = false;
  els.rotateToggle.setAttribute('aria-pressed', String(autoRotate));
  els.rotateToggle.textContent = autoRotate ? 'Auto-rotate on' : 'Auto-rotate off';
  els.stageHint.hidden = false;
}

async function initViewer() {
  const product = productById(state.featuredId);
  viewer = await createViewer({
    stage: els.stage,
    loading: els.stageLoading,
    fallback: els.stageFallback,
    badge: els.stageBadge,
    initialProduct: product,
    initialFinish: selectedIndex(product),
    onFallback: () => updateRotateToggle({ unavailable: true }),
  });

  const latestProduct = productById(state.featuredId);

  if (!viewer.isReady() || viewer.isFallback()) {
    viewer.setFinish(selectedIndex(latestProduct));
    updateRotateToggle({ unavailable: true });
    return;
  }

  viewer.setAutoRotate(autoRotate);
  viewer.setFinish(selectedIndex(latestProduct));
  updateRotateToggle();
}

/* ------------------------------ events ------------------------------ */

els.headerSearch?.addEventListener('input', (event) => setQuery(event.target.value, event.target));
els.searchInput.addEventListener('input', (event) => setQuery(event.target.value, event.target));
els.sortSelect.addEventListener('change', (event) => {
  state.sort = event.target.value;
  renderProducts();
});

els.clearFiltersButton.addEventListener('click', () => {
  state.category = 'All';
  state.sort = 'featured';
  els.sortSelect.value = 'featured';
  renderCategories();
  setQuery('', null);
});

els.categoryPills.addEventListener('click', (event) => {
  const button = event.target.closest('[data-category]');
  if (!button) return;
  state.category = button.dataset.category;
  renderCategories();
  renderProducts();
});

els.productGrid.addEventListener('click', (event) => {
  const button = event.target.closest('[data-action="add"]');
  if (!button) return;
  const product = productById(button.dataset.id);
  if (!product) return;
  store.addToCart(product.id, { variantIndex: selectedIndex(product) });
});

els.colourSwatches.addEventListener('click', (event) => {
  const button = event.target.closest('[data-colour-index]');
  if (!button) return;
  const product = productById(state.featuredId);
  const index = Number(button.dataset.colourIndex);
  state.variantByProduct.set(product.id, index);
  renderFeaturedMeta();
  renderProducts();
  viewer?.setFinish(index);
});

els.addFeaturedButton.addEventListener('click', () => {
  const product = productById(state.featuredId);
  store.addToCart(product.id, { variantIndex: selectedIndex(product) });
});

els.rotateToggle.addEventListener('click', () => {
  if (!viewer?.isReady()) return;
  autoRotate = !autoRotate;
  viewer.setAutoRotate(autoRotate);
  updateRotateToggle();
});

/* ------------------------------ start ------------------------------ */

renderCategories();
renderFeaturedMeta();
renderProducts();
updateRotateToggle();
initViewer();
