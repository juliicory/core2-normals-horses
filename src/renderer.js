window.onload = () => {
  // ── DOM refs ──────────────────────────────────────────────────────────────
  const dropZone        = document.getElementById('drop-zone');
  const fileInput       = document.getElementById('file-input');
  const browseBtn       = document.getElementById('browse-btn');
  const originalPreview = document.getElementById('original-preview');
  const normalPreview   = document.getElementById('normal-map-preview');
  const generateBtn     = document.getElementById('generate-btn');
  const marigoldBtn     = document.getElementById('marigold-btn');
  const slider          = document.getElementById('normal-scale-slider');
  const statusBar       = document.getElementById('status-bar');
  const viewport        = document.getElementById('viewport');

  // Needed for absolute-positioned light handles
  viewport.style.position = 'relative';

  let originalDataURL = null;

  // ── Helpers ───────────────────────────────────────────────────────────────
  function setStatus(msg) {
    statusBar.textContent = msg;
  }

  function readFileAsDataURL(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload  = e => resolve(e.target.result);
      reader.onerror = () => reject(new Error('Failed to read file'));
      reader.readAsDataURL(file);
    });
  }

  // ── Three.js scene setup ──────────────────────────────────────────────────
  const scene    = new THREE.Scene();
  scene.background = new THREE.Color(0x111111);

  const camera = new THREE.PerspectiveCamera(
    45,
    viewport.clientWidth / viewport.clientHeight,
    0.1,
    100
  );
  camera.position.set(0, 0, 7);

  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(window.devicePixelRatio);
  renderer.setSize(viewport.clientWidth, viewport.clientHeight);
  renderer.toneMapping         = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.2;
  renderer.outputColorSpace    = THREE.SRGBColorSpace;
  viewport.appendChild(renderer.domElement);

  // ── Light handle overlay container (sits above the canvas) ───────────────
  const handleLayer = document.createElement('div');
  handleLayer.style.cssText = 'position:absolute;inset:0;pointer-events:none;overflow:hidden;';
  viewport.appendChild(handleLayer);

  // ── Ambient light (always present) ───────────────────────────────────────
  scene.add(new THREE.AmbientLight(0xffffff, 0.2));

  // Declared here so _updateHandlePositions (called in animate) can access it
  const activeLights = []; // { light, handle, xyDisp }
  let   _drag        = null;

  // ── Resize handling ───────────────────────────────────────────────────────
  const resizeObserver = new ResizeObserver(() => {
    const w = viewport.clientWidth;
    const h = viewport.clientHeight;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
  });
  resizeObserver.observe(viewport);

  // ── Animation loop ────────────────────────────────────────────────────────
  (function animate() {
    requestAnimationFrame(animate);
    _updateHandlePositions();
    renderer.render(scene, camera);
  })();

  // ── File handling ─────────────────────────────────────────────────────────
  async function handleFile(file) {
    if (!file || !file.type.startsWith('image/')) {
      setStatus('Please drop an image file.');
      return;
    }

    setStatus('Loading image…');
    originalDataURL = await readFileAsDataURL(file);
    originalPreview.src = originalDataURL;
    generateBtn.disabled = false;
    marigoldBtn.disabled = false;
    setStatus('Ready — click Generate Normal Map.');
  }

  // ── Drag-and-drop ─────────────────────────────────────────────────────────
  dropZone.addEventListener('dragover', e => {
    e.preventDefault();
    dropZone.classList.add('drag-over');
  });

  dropZone.addEventListener('dragleave', () => {
    dropZone.classList.remove('drag-over');
  });

  dropZone.addEventListener('drop', e => {
    e.preventDefault();
    dropZone.classList.remove('drag-over');
    handleFile(e.dataTransfer.files[0]);
  });

  // ── Browse button → file input ────────────────────────────────────────────
  browseBtn.addEventListener('click', e => {
    e.stopPropagation();
    fileInput.click();
  });

  fileInput.addEventListener('change', () => {
    if (fileInput.files.length > 0) handleFile(fileInput.files[0]);
    fileInput.value = '';
  });

  // ── Generate button ───────────────────────────────────────────────────────
  generateBtn.addEventListener('click', async () => {
    if (!originalDataURL) return;

    generateBtn.disabled = true;
    setStatus('Running MiDaS depth estimation…');

    try {
      const { depthMap, depthWidth, depthHeight } =
        await window['electronAPI'].analyzeDepth({ dataURL: originalDataURL });

      setStatus('Generating normal map…');
      const img = new Image();
      img.src = originalDataURL;
      await new Promise(resolve => { img.onload = resolve; });

      const normalMapDataURL = window.generateNormalMap(
        img, null,
        new Float32Array(depthMap), depthWidth, depthHeight
      );

      normalPreview.src = normalMapDataURL;

      setStatus('Applying to scene…');
      await window.applyImageToScene(scene, originalDataURL, normalMapDataURL);

      setStatus('Done.');
      generateBtn.disabled = false;
    } catch (err) {
      console.error(err);
      setStatus('Error: ' + err.message);
      generateBtn.disabled = false;
    }
  });

  // ── Marigold button ───────────────────────────────────────────────────────
  marigoldBtn.addEventListener('click', async () => {
    if (!originalDataURL) return;

    marigoldBtn.disabled = true;
    generateBtn.disabled = true;
    setStatus('Running Marigold normals (30s–2min on CPU)…');

    try {
      const { normalMapDataURL } =
        await window['electronAPI'].generateMarigold({ dataURL: originalDataURL });

      normalPreview.src = normalMapDataURL;
      setStatus('Applying Marigold normal map to scene…');
      await window.applyImageToScene(scene, originalDataURL, normalMapDataURL);
      setStatus('Done (Marigold).');
    } catch (err) {
      console.error(err);
      setStatus('Marigold error: ' + err.message);
    } finally {
      marigoldBtn.disabled = false;
      generateBtn.disabled = false;
    }
  });

  // ── Normal-scale slider ───────────────────────────────────────────────────
  slider.addEventListener('input', () => {
    window.updateNormalScale(parseFloat(slider.value));
  });

  // ── Dynamic point lights ──────────────────────────────────────────────────
  const addLightBtn = document.getElementById('add-light-btn');
  const lightsList  = document.getElementById('lights-list');
  let   lightCount  = 0;

  // Convert a pixel delta at a given world-Z depth to world-space units
  function worldUnitsPerPixel(lightZ) {
    const fovRad = THREE.MathUtils.degToRad(camera.fov);
    const dist   = Math.max(0.01, camera.position.z - lightZ);
    return (2 * Math.tan(fovRad / 2) * dist) / viewport.clientHeight;
  }

  // Project each light's 3D position to 2D and reposition its handle
  function _updateHandlePositions() {
    const tmp = new THREE.Vector3();
    for (const { light, handle } of activeLights) {
      tmp.copy(light.position).project(camera);
      const x = ( tmp.x * 0.5 + 0.5) * viewport.clientWidth;
      const y = (-tmp.y * 0.5 + 0.5) * viewport.clientHeight;
      handle.style.left = `${x}px`;
      handle.style.top  = `${y}px`;
    }
  }

  window.addEventListener('mousemove', e => {
    if (!_drag) return;
    const scale = worldUnitsPerPixel(_drag.light.position.z);
    _drag.light.position.x += e.movementX * scale;
    _drag.light.position.y -= e.movementY * scale; // screen Y is flipped
    _drag.xyDisp.innerHTML =
      `X:&nbsp;${_drag.light.position.x.toFixed(1)}&ensp;Y:&nbsp;${_drag.light.position.y.toFixed(1)}`;
  });

  window.addEventListener('mouseup', () => {
    if (_drag) {
      _drag.handle.classList.remove('dragging');
      _drag = null;
    }
  });

  function addLight() {
    lightCount++;
    const n = lightCount;

    const light = new THREE.PointLight(0xffffff, 10, 50);
    light.position.set(0, 0, 5);
    scene.add(light);

    // ── Viewport handle circle ──────────────────────────────────────────────
    const handle = document.createElement('div');
    handle.className = 'light-handle';
    handle.innerHTML = `
      <svg width="36" height="36" viewBox="0 0 36 36" style="pointer-events:none;display:block;">
        <circle cx="18" cy="18" r="7" fill="white" opacity="0.25"/>
        <circle cx="18" cy="18" r="7" fill="none" stroke="white" stroke-width="1.5" opacity="0.6"/>
        <!-- up -->
        <polygon points="18,3 15,9 21,9"   fill="white" opacity="0.85"/>
        <!-- down -->
        <polygon points="18,33 15,27 21,27" fill="white" opacity="0.85"/>
        <!-- left -->
        <polygon points="3,18 9,15 9,21"   fill="white" opacity="0.85"/>
        <!-- right -->
        <polygon points="33,18 27,15 27,21" fill="white" opacity="0.85"/>
      </svg>`;
    handle.style.setProperty('--lc', '#ffffff');
    handleLayer.appendChild(handle);

    handle.addEventListener('mousedown', e => {
      e.preventDefault();
      handle.classList.add('dragging');
      _drag = { light, handle, xyDisp };
    });

    // ── Sidebar card ────────────────────────────────────────────────────────
    const card = document.createElement('div');
    card.className = 'light-card';
    card.innerHTML = `
      <div class="lc-header">
        <input type="color" value="#ffffff">
        <span class="lc-label">Light ${n}</span>
        <button class="lc-delete" title="Remove">✕</button>
      </div>
      <div class="lc-xy-display">X:&nbsp;0.0&ensp;Y:&nbsp;0.0</div>
      <div class="lc-row">
        <label>Z</label>
        <input type="range" class="lc-z" min="-10" max="10" step="0.1" value="5">
        <span class="lc-val">5.0</span>
      </div>
      <div class="lc-row">
        <label>Int</label>
        <input type="range" class="lc-int" min="0" max="200" step="1" value="10">
        <span class="lc-val">10</span>
      </div>
    `;

    const colorEl   = card.querySelector('input[type="color"]');
    const xyDisp    = card.querySelector('.lc-xy-display');
    const zSlider   = card.querySelector('.lc-z');
    const intSlider = card.querySelector('.lc-int');
    const [zVal, intVal] = card.querySelectorAll('.lc-val');
    const delBtn    = card.querySelector('.lc-delete');

    colorEl.addEventListener('input', () => {
      light.color.set(colorEl.value);
      handle.style.setProperty('--lc', colorEl.value);
      // Tint the handle's circle fill to match the light colour
      const circle = handle.querySelector('circle');
      if (circle) circle.style.fill = colorEl.value;
    });

    zSlider.addEventListener('input', () => {
      const v = parseFloat(zSlider.value);
      light.position.z = v;
      zVal.textContent  = v.toFixed(1);
    });

    intSlider.addEventListener('input', () => {
      const v = parseFloat(intSlider.value);
      light.intensity   = v;
      intVal.textContent = v;
    });

    const entry = { light, handle, xyDisp };
    activeLights.push(entry);

    delBtn.addEventListener('click', () => {
      scene.remove(light);
      light.dispose();
      handle.remove();
      card.remove();
      const idx = activeLights.indexOf(entry);
      if (idx !== -1) activeLights.splice(idx, 1);
    });

    lightsList.appendChild(card);
  }

  addLightBtn.addEventListener('click', addLight);
};
