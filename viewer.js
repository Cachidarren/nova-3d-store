let THREE = null;
let GLTFLoader = null;

const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const HOME_YAW = 0.38;
const HOME_PITCH = 0.18;
const HOME_DISTANCE = 6.6;
const MIN_DISTANCE = 3.8;
const MAX_DISTANCE = 9.5;
const MIN_PITCH = -0.05;
const MAX_PITCH = 0.85;
const PEDESTAL_TOP = -0.89;
const FALLBACK_FIT = { maxHeight: 2.45, maxWidth: 2.9, maxDepth: 2.4 };

function disposeGroup(group) {
  group.traverse((child) => {
    if (child.geometry) child.geometry.dispose();
    if (!child.material) return;
    const materials = Array.isArray(child.material) ? child.material : [child.material];
    materials.forEach((material) => {
      if (!material) return;
      Object.values(material).forEach((value) => {
        if (value && value.isTexture) value.dispose();
      });
      material.dispose();
    });
  });
}

async function collectVariantInfo(gltf) {
  const { parser } = gltf;
  const json = parser.json;
  const variants = json.extensions?.KHR_materials_variants?.variants || [];
  const pending = [];

  gltf.scene.traverse((node) => {
    if (!node.isMesh) return;
    const association = parser.associations.get(node);
    if (!association || association.meshes === undefined || association.primitives === undefined) return;

    const meshDef = json.meshes?.[association.meshes];
    const primitiveDef = meshDef?.primitives?.[association.primitives];
    const mappings = primitiveDef?.extensions?.KHR_materials_variants?.mappings;
    if (!Array.isArray(mappings) || mappings.length === 0) return;

    const byVariant = new Map();
    for (const mapping of mappings) {
      if (!Array.isArray(mapping.variants) || mapping.material === undefined) continue;
      for (const variantIndex of mapping.variants) {
        if (byVariant.has(variantIndex)) continue;
        try {
          byVariant.set(variantIndex, Promise.resolve(parser.getDependency('material', mapping.material)).catch(() => null));
        } catch {
          /* a missing variant material just leaves the default material in place */
        }
      }
    }
    if (byVariant.size) pending.push({ mesh: node, original: node.material, byVariant });
  });

  const records = await Promise.all(pending.map(async ({ mesh, original, byVariant }) => {
    const materials = new Map();
    for (const [variantIndex, promise] of byVariant) {
      const material = await promise;
      if (material) materials.set(variantIndex, material);
    }
    return { mesh, original, materials };
  }));

  return { variants, records };
}

/**
 * Creates an interactive Three.js product stage backed by real glTF models.
 * Falls back to the product's studio image when WebGL, the CDN or a model fails.
 */
export async function createViewer({
  stage,
  loading,
  fallback,
  badge = null,
  initialProduct = null,
  initialFinish = initialProduct?.defaultColour ?? 0,
  onFallback = null,
}) {
  let renderer = null;
  let scene = null;
  let camera = null;
  let productRoot = null;
  let modelGroup = null;
  let currentProduct = initialProduct;
  let currentFinish = initialFinish;
  let variantRecords = [];
  let focusY = 0.16;
  let ready = false;
  let failed = false;
  let stageVisible = true;
  let autoRotate = !prefersReducedMotion;
  let targetYaw = HOME_YAW;
  let targetPitch = HOME_PITCH;
  let currentYaw = HOME_YAW;
  let currentPitch = HOME_PITCH;
  let cameraDistance = HOME_DISTANCE;
  let pinchStartDistance = 0;
  let pinchStartCameraDistance = cameraDistance;
  let loadToken = 0;

  const pointers = new Map();
  const lookTarget = { x: 0, y: focusY, z: 0 };

  function updateBadge() {
    if (!badge) return;
    const suffix = failed ? 'flat preview' : '360° preview';
    badge.textContent = currentProduct ? `${currentProduct.category} · ${suffix}` : suffix;
  }

  function renderFallbackImage() {
    if (!fallback) return;
    const art = fallback.querySelector('.fallback-art');
    if (!art || !currentProduct) return;
    if (art instanceof HTMLImageElement) {
      art.src = currentProduct.image;
      art.alt = '';
    } else {
      art.innerHTML = `<img src="${currentProduct.image}" alt="" />`;
    }
  }

  function showFallback(error) {
    if (failed) return;
    failed = true;
    if (error) console.warn('3D preview could not start:', error);
    pointers.clear();
    stage.classList.remove('is-dragging');
    stage.classList.add('is-fallback');
    if (fallback) {
      fallback.hidden = false;
      renderFallbackImage();
    }
    if (loading) loading.hidden = true;
    updateBadge();
    if (onFallback) {
      try {
        onFallback(error);
      } catch (callbackError) {
        console.warn('3D fallback handler failed:', callbackError);
      }
    }
  }

  function clearModel() {
    if (!modelGroup) return;
    productRoot.remove(modelGroup);
    disposeGroup(modelGroup);
    variantRecords.forEach((record) => {
      record.materials.forEach((material) => material.dispose());
    });
    modelGroup = null;
    variantRecords = [];
  }

  function applyFinish(index) {
    if (!variantRecords.length) return;
    for (const record of variantRecords) {
      const next = record.materials.get(index);
      record.mesh.material = next || record.original;
    }
  }

  async function loadModel() {
    if (!ready || !currentProduct || !productRoot) return;
    const token = ++loadToken;
    const product = currentProduct;

    if (loading) {
      loading.hidden = false;
      loading.textContent = 'Loading 3D…';
    }

    try {
      const loader = new GLTFLoader();
      const gltf = await loader.loadAsync(product.model.src);
      if (token !== loadToken) {
        disposeGroup(gltf.scene);
        return;
      }

      const lights = [];
      gltf.scene.traverse((node) => {
        if (node.isLight) lights.push(node);
      });
      lights.forEach((light) => light.parent?.remove(light));

      const maxAnisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
      gltf.scene.traverse((node) => {
        if (!node.isMesh) return;
        node.castShadow = true;
        node.receiveShadow = true;
        const materials = Array.isArray(node.material) ? node.material : [node.material];
        materials.forEach((material) => {
          if (!material) return;
          if ('envMapIntensity' in material) material.envMapIntensity = 0.9;
          ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap'].forEach((key) => {
            if (material[key]) material[key].anisotropy = maxAnisotropy;
          });
        });
      });

      const variantInfo = await collectVariantInfo(gltf);
      if (token !== loadToken) {
        disposeGroup(gltf.scene);
        return;
      }

      clearModel();

      const wrapper = new THREE.Group();
      wrapper.add(gltf.scene);
      wrapper.updateMatrixWorld(true);

      const box = new THREE.Box3().setFromObject(wrapper);
      const size = box.getSize(new THREE.Vector3());
      const center = box.getCenter(new THREE.Vector3());
      if (![size.x, size.y, size.z].every(Number.isFinite) || Math.max(size.x, size.y, size.z) <= 0) {
        disposeGroup(wrapper);
        throw new Error('Model has invalid bounds');
      }

      const limits = { ...FALLBACK_FIT, ...(product.view || {}) };
      const fit = Math.min(
        limits.maxHeight / Math.max(size.y, 0.001),
        limits.maxWidth / Math.max(size.x, 0.001),
        limits.maxDepth / Math.max(size.z, 0.001),
      );

      wrapper.scale.setScalar(fit);
      wrapper.position.set(
        -center.x * fit,
        -box.min.y * fit + PEDESTAL_TOP,
        -center.z * fit,
      );
      wrapper.updateMatrixWorld(true);

      productRoot.add(wrapper);
      modelGroup = wrapper;
      variantRecords = variantInfo.records;
      focusY = (center.y - box.min.y) * fit + PEDESTAL_TOP;
      applyFinish(currentFinish);

      if (token !== loadToken) return;
      if (loading) loading.hidden = true;
    } catch (error) {
      if (token !== loadToken) return;
      showFallback(error);
    }
  }

  const api = {
    setProduct(product, { reset = true, finishIndex = product?.defaultColour ?? 0 } = {}) {
      currentProduct = product;
      currentFinish = finishIndex;
      updateBadge();
      if (reset) {
        targetYaw = HOME_YAW;
        targetPitch = HOME_PITCH;
        currentYaw = HOME_YAW;
        currentPitch = HOME_PITCH;
        cameraDistance = HOME_DISTANCE;
        pointers.clear();
      }
      if (failed) {
        renderFallbackImage();
        updateBadge();
      } else if (ready) {
        loadModel();
      }
    },
    setFinish(index) {
      currentFinish = Number.isInteger(index) ? index : 0;
      if (failed) {
        updateBadge();
        return;
      }
      if (ready) applyFinish(currentFinish);
    },
    resetView() {
      targetYaw = HOME_YAW;
      targetPitch = HOME_PITCH;
      cameraDistance = HOME_DISTANCE;
    },
    setAutoRotate(value) {
      autoRotate = Boolean(value);
    },
    getAutoRotate() {
      return autoRotate;
    },
    isReady() {
      return ready && !failed;
    },
    isFallback() {
      return failed;
    },
  };

  function bindStagePointer() {
    stage.addEventListener('pointerdown', (event) => {
      if (failed || event.target.closest('button, a')) return;
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      try {
        stage.setPointerCapture?.(event.pointerId);
      } catch { /* pointer capture is best-effort */ }

      if (pointers.size === 1) {
        stage.classList.add('is-dragging');
      } else if (pointers.size === 2) {
        const [first, second] = [...pointers.values()];
        pinchStartDistance = Math.hypot(first.x - second.x, first.y - second.y) || 1;
        pinchStartCameraDistance = cameraDistance;
      }
    });

    stage.addEventListener('pointermove', (event) => {
      const previous = pointers.get(event.pointerId);
      if (!previous || failed) return;
      const next = { x: event.clientX, y: event.clientY };
      pointers.set(event.pointerId, next);

      if (pointers.size >= 2) {
        const [first, second] = [...pointers.values()];
        const distance = Math.hypot(first.x - second.x, first.y - second.y) || 1;
        cameraDistance = Math.min(
          MAX_DISTANCE,
          Math.max(MIN_DISTANCE, pinchStartCameraDistance * (pinchStartDistance / distance)),
        );
        return;
      }

      const dx = next.x - previous.x;
      const dy = next.y - previous.y;
      targetYaw -= dx * 0.0085;
      targetPitch = Math.max(MIN_PITCH, Math.min(MAX_PITCH, targetPitch + dy * 0.006));
    });

    const endPointer = (event) => {
      pointers.delete(event.pointerId);
      if (pointers.size === 0) stage.classList.remove('is-dragging');
      if (pointers.size === 2) {
        const [first, second] = [...pointers.values()];
        pinchStartDistance = Math.hypot(first.x - second.x, first.y - second.y) || 1;
        pinchStartCameraDistance = cameraDistance;
      }
    };
    stage.addEventListener('pointerup', endPointer);
    stage.addEventListener('pointercancel', endPointer);
    stage.addEventListener('lostpointercapture', endPointer);

    stage.addEventListener('wheel', (event) => {
      if (failed) return;
      event.preventDefault();
      const delta = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY;
      cameraDistance = Math.min(MAX_DISTANCE, Math.max(MIN_DISTANCE, cameraDistance * Math.exp(delta * 0.001)));
    }, { passive: false });
  }

  updateBadge();

  try {
    THREE = await import('three');
    GLTFLoader = (await import('three/addons/loaders/GLTFLoader.js')).GLTFLoader;
    const { RoomEnvironment } = await import('three/addons/environments/RoomEnvironment.js');

    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    stage.prepend(renderer.domElement);

    renderer.domElement.addEventListener('webglcontextlost', (event) => {
      event.preventDefault();
      window.setTimeout(() => {
        if (!renderer || !renderer.getContext().isContextLost()) return;
        renderer.setAnimationLoop(null);
        showFallback(new Error('WebGL context was lost'));
      }, 1500);
    });

    scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

    camera = new THREE.PerspectiveCamera(35, 1, 0.1, 100);

    scene.add(new THREE.HemisphereLight('#fff6e8', '#5f6a66', 1.1));
    const key = new THREE.DirectionalLight('#ffffff', 2.1);
    key.position.set(4.5, 6, 4);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.left = -4;
    key.shadow.camera.right = 4;
    key.shadow.camera.top = 4;
    key.shadow.camera.bottom = -4;
    key.shadow.bias = -0.0004;
    scene.add(key);
    const rim = new THREE.DirectionalLight('#ffe2c2', 0.75);
    rim.position.set(-4, 3, -4);
    scene.add(rim);

    const ground = new THREE.Mesh(
      new THREE.CircleGeometry(3.2, 64),
      new THREE.MeshStandardMaterial({ color: '#eee4d3', roughness: 1, metalness: 0 }),
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -1.08;
    ground.receiveShadow = true;
    scene.add(ground);

    const pedestal = new THREE.Mesh(
      new THREE.CylinderGeometry(1.42, 1.52, 0.18, 64),
      new THREE.MeshStandardMaterial({ color: '#fffaf0', roughness: 0.72, metalness: 0.02 }),
    );
    pedestal.position.y = -0.98;
    pedestal.castShadow = true;
    pedestal.receiveShadow = true;
    scene.add(pedestal);

    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(1.48, 0.025, 10, 80),
      new THREE.MeshStandardMaterial({ color: '#ff5c28', roughness: 0.45, metalness: 0.1 }),
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = PEDESTAL_TOP;
    scene.add(ring);

    productRoot = new THREE.Group();
    scene.add(productRoot);

    const resize = () => {
      const rect = stage.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      renderer.setSize(rect.width, rect.height, false);
      camera.aspect = rect.width / rect.height;
      camera.updateProjectionMatrix();
    };

    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(stage);

    if ('IntersectionObserver' in window) {
      new IntersectionObserver(([entry]) => { stageVisible = entry.isIntersecting; }, { threshold: 0.04 }).observe(stage);
    }

    ready = true;
    loadModel();
    resize();
    bindStagePointer();

    const cameraDirection = new THREE.Vector3();
    let lastTime = performance.now();

    renderer.setAnimationLoop(() => {
      if (!stageVisible || document.hidden) {
        lastTime = performance.now();
        return;
      }
      const now = performance.now();
      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;

      if (autoRotate && pointers.size === 0) targetYaw += dt * 0.32;
      const ease = 1 - Math.exp(-dt * 7);
      currentYaw += (targetYaw - currentYaw) * ease;
      currentPitch += (targetPitch - currentPitch) * ease;
      lookTarget.y += (focusY - lookTarget.y) * ease;

      cameraDirection.set(
        Math.sin(currentYaw) * Math.cos(currentPitch),
        Math.sin(currentPitch),
        Math.cos(currentYaw) * Math.cos(currentPitch),
      );
      camera.position.set(lookTarget.x, lookTarget.y, lookTarget.z).addScaledVector(cameraDirection, cameraDistance);
      camera.lookAt(lookTarget.x, lookTarget.y, lookTarget.z);
      renderer.render(scene, camera);
    });
  } catch (error) {
    showFallback(error);
  }

  return api;
}
