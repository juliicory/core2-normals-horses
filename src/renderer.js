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

  const DEFAULT_FRUSTUM = 5;
  let frustumSize = DEFAULT_FRUSTUM; // world-units of visible height
  const _aspect = viewport.clientWidth / viewport.clientHeight;
  const camera = new THREE.OrthographicCamera(
    -frustumSize * _aspect / 2,
     frustumSize * _aspect / 2,
     frustumSize / 2,
    -frustumSize / 2,
    0.1,
    100
  );
  camera.position.set(0, 0, 15);

  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true, alpha: true });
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
    const aspect = w / h;
    camera.left   = -frustumSize * aspect / 2;
    camera.right  =  frustumSize * aspect / 2;
    camera.top    =  frustumSize / 2;
    camera.bottom = -frustumSize / 2;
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
    if (!file) return;

    // ── GLB path ──────────────────────────────────────────────────────────
    const isGLB = file.name.toLowerCase().endsWith('.glb') ||
                  file.type === 'model/gltf-binary';
    if (isGLB) {
      setStatus('Loading GLB…');
      try {
        const arrayBuffer = await file.arrayBuffer();
        const { diffuseDataURL, normalMapDataURL } =
          await window.loadGLBToScene(scene, arrayBuffer);

        originalDataURL = diffuseDataURL;
        if (diffuseDataURL)   originalPreview.src   = diffuseDataURL;
        if (normalMapDataURL) normalPreview.src      = normalMapDataURL;
        generateBtn.disabled = true;
        marigoldBtn.disabled = true;
        setStatus('GLB loaded.');
      } catch (err) {
        console.error(err);
        setStatus('GLB error: ' + err.message);
      }
      return;
    }

    // ── Image path ────────────────────────────────────────────────────────
    if (!file.type.startsWith('image/')) {
      setStatus('Please drop an image or GLB file.');
      return;
    }

    setStatus('Loading image…');
    originalDataURL = await readFileAsDataURL(file);
    originalPreview.src = originalDataURL;
    generateBtn.disabled = false;
    marigoldBtn.disabled = false;
    await window.applyImageToScene(scene, originalDataURL, null);
    setStatus('Ready — click Generate Normal Map.');
  }

  // ── Normal map handling ────────────────────────────────────────────────────
  async function handleNormalMapFile(file) {
    if (!file || !file.type.startsWith('image/')) {
      setStatus('Please provide an image file for the normal map.');
      return;
    }
    setStatus('Applying normal map…');
    try {
      const dataURL = await readFileAsDataURL(file);
      normalPreview.src = dataURL;
      await window.applyNormalMapToScene(dataURL);
      setStatus('Normal map applied.');
    } catch (err) {
      console.error(err);
      setStatus('Normal map error: ' + err.message);
    }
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

  // ── Normal map browse + drop ───────────────────────────────────────────────
  const nmBrowseBtn  = document.getElementById('nm-browse-btn');
  const nmFileInput  = document.getElementById('nm-file-input');
  const nmPreviewBox = document.getElementById('nm-preview-box');

  nmBrowseBtn.addEventListener('click', e => {
    e.stopPropagation();
    nmFileInput.click();
  });

  nmFileInput.addEventListener('change', () => {
    if (nmFileInput.files.length > 0) handleNormalMapFile(nmFileInput.files[0]);
    nmFileInput.value = '';
  });

  nmPreviewBox.addEventListener('dragover', e => {
    e.preventDefault();
    nmPreviewBox.classList.add('drag-over');
  });

  nmPreviewBox.addEventListener('dragleave', () => {
    nmPreviewBox.classList.remove('drag-over');
  });

  nmPreviewBox.addEventListener('drop', e => {
    e.preventDefault();
    nmPreviewBox.classList.remove('drag-over');
    handleNormalMapFile(e.dataTransfer.files[0]);
  });

  // ── Generate button ───────────────────────────────────────────────────────
  generateBtn.addEventListener('click', async () => {
    if (!originalDataURL) return;

    generateBtn.disabled = true;
    setStatus('Running ZoeDepth depth estimation…');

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
    setStatus('Running Marigold LCM normals…');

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

  // Convert a pixel delta to world-space units (ortho: independent of Z depth)
  function worldUnitsPerPixel() {
    return frustumSize / viewport.clientHeight;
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
    const scale = worldUnitsPerPixel();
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

  function _deleteAllLights() {
    for (const { light, handle } of [...activeLights]) {
      scene.remove(light);
      light.dispose();
      handle.remove();
    }
    activeLights.length = 0;
    lightsList.innerHTML = '';
  }

  function _randInRange(min, max) {
    return min + Math.random() * (max - min);
  }

  function _randHex() {
    return '#' + Math.floor(Math.random() * 0xffffff).toString(16).padStart(6, '0');
  }

  function addLight(opts = {}) {
    const color     = opts.color     ?? '#ffffff';
    const intensity = opts.intensity ?? 10;
    const x         = opts.x        ?? _randInRange(camera.left,   camera.right);
    const y         = opts.y        ?? _randInRange(camera.bottom, camera.top);
    const z         = opts.z        ?? 10;

    lightCount++;
    const n = lightCount;

    const light = new THREE.PointLight(new THREE.Color(color), intensity, 50);
    light.position.set(x, y, z);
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
    handle.style.setProperty('--lc', color);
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
        <input type="color" value="${color}">
        <span class="lc-label">Light ${n}</span>
        <button class="lc-delete" title="Remove">✕</button>
      </div>
      <div class="lc-xy-display">X:&nbsp;${x.toFixed(1)}&ensp;Y:&nbsp;${y.toFixed(1)}</div>
      <div class="lc-row">
        <label>Z</label>
        <input type="range" class="lc-z" min="-5" max="10" step="0.1" value="${z}">
        <span class="lc-val">${z.toFixed(1)}</span>
      </div>
      <div class="lc-row">
        <label>Int</label>
        <input type="range" class="lc-int" min="0" max="100" step="1" value="${intensity}">
        <span class="lc-val">${intensity}</span>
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

  addLightBtn.addEventListener('click', () => addLight());

  document.getElementById('rearrange-btn').addEventListener('click', () => {
    for (const { light, xyDisp } of activeLights) {
      light.position.x = _randInRange(camera.left,   camera.right);
      light.position.y = _randInRange(camera.bottom, camera.top);
      xyDisp.innerHTML =
        `X:&nbsp;${light.position.x.toFixed(1)}&ensp;Y:&nbsp;${light.position.y.toFixed(1)}`;
    }
  });

  document.getElementById('random-gen-btn').addEventListener('click', () => {
    _deleteAllLights();
    const count = 1 + Math.floor(Math.random() * 5);
    for (let i = 0; i < count; i++) {
      addLight({
        color:     _randHex(),
        intensity: Math.round(_randInRange(1, 100)),
        x:         _randInRange(camera.left,   camera.right),
        y:         _randInRange(camera.bottom, camera.top),
        z:         _randInRange(-0.3, 10),
      });
    }
  });

  // ── Zoom controls ────────────────────────────────────────────────────────
  function _applyFrustum() {
    const aspect = viewport.clientWidth / viewport.clientHeight;
    camera.left   = -frustumSize * aspect / 2;
    camera.right  =  frustumSize * aspect / 2;
    camera.top    =  frustumSize / 2;
    camera.bottom = -frustumSize / 2;
    camera.updateProjectionMatrix();
  }

  document.getElementById('zoom-in-btn').addEventListener('click', () => {
    frustumSize /= 1.25;
    _applyFrustum();
  });

  document.getElementById('zoom-out-btn').addEventListener('click', () => {
    frustumSize *= 1.25;
    _applyFrustum();
  });

  document.getElementById('zoom-reset-btn').addEventListener('click', () => {
    frustumSize = DEFAULT_FRUSTUM;
    _applyFrustum();
  });

  // ── Save button ───────────────────────────────────────────────────────────
  const saveBtnWrap = document.getElementById('save-btn-wrap');
  const saveBtn     = document.getElementById('save-btn');
  const saveMenu    = document.getElementById('save-menu');
  const saveGlbBtn  = document.getElementById('save-glb');
  const savePngBtn  = document.getElementById('save-png');

  saveBtn.addEventListener('click', e => {
    e.stopPropagation();
    saveMenu.classList.toggle('hidden');
  });

  document.addEventListener('click', () => saveMenu.classList.add('hidden'));
  saveBtnWrap.addEventListener('click', e => e.stopPropagation());

  saveGlbBtn.addEventListener('click', () => {
    saveMenu.classList.add('hidden');
    const exporter = new GLTFExporter();
    exporter.parse(
      scene,
      (glb) => {
        const blob = new Blob([glb], { type: 'application/octet-stream' });
        const url  = URL.createObjectURL(blob);
        const a    = document.createElement('a');
        a.href     = url;
        a.download = 'scene.glb';
        a.click();
        URL.revokeObjectURL(url);
      },
      (err) => { console.error('GLTFExporter error:', err); },
      { binary: true }
    );
  });

  savePngBtn.addEventListener('click', () => {
    saveMenu.classList.add('hidden');
    const savedBg = scene.background;
    scene.background = null;
    renderer.render(scene, camera);
    const dataURL = renderer.domElement.toDataURL('image/png');
    scene.background = savedBg;
    const a    = document.createElement('a');
    a.href     = dataURL;
    a.download = 'scene.png';
    a.click();
  });
};
