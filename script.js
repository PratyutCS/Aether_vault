(() => {
    const ring = document.getElementById('ring');
    const counter = document.getElementById('counter');

    const N = 12;           // physical cards on the ring
    const R = 700;          // radius
    const STEP = 360 / N;   // degrees per slot
    const BATCH = 200;

    // ── Image list ──
    let paths = [];
    let total = Infinity;
    let offset = 0;
    let fetching = false;

    // ── Rotation ──
    let angle = 0;
    let target = 0;
    let vel = 0;
    let isDragging = false;
    let lastX = 0;

    // ── Cards ──
    const cards = [];       // { el, img, label, fixedAngle, imageIdx, behind }
    let head = N;           // next forward image
    let tail = -1;          // next backward image
    let prevAngle = 0;
    let lastCounterUpdate = 0; // throttle counter DOM writes

    // ── Fetch ──
    async function load() {
        if (fetching || offset >= total) return;
        fetching = true;
        try {
            const params = new URLSearchParams(window.location.search);
            const folder = params.get('folder');
            if (!folder) {
                window.location.href = 'index.html';
                return;
            }
            const r = await fetch(`/api/images?folder=${encodeURIComponent(folder)}`);
            const d = await r.json();
            total = d.total;
            paths.push(...d.items);
            offset += d.items.length;

            const titleEl = document.getElementById('hudTitle');
            if (titleEl) titleEl.textContent = folder;
        } catch (e) { }
        fetching = false;
    }

    function wrap(i) {
        if (!paths.length) return 0;
        return ((i % paths.length) + paths.length) % paths.length;
    }

    // ── Set image/video by toggling tags ──
    function assign(card, idx) {
        const w = wrap(idx);
        card.imageIdx = idx;

        if (w < 0 || w >= paths.length) return;

        const src = paths[w];
        const ext = src.split('.').pop().toLowerCase();
        const isVideo = ['mp4', 'webm', 'mov', 'avi', 'mkv', 'm4v', 'ogv', 'wmv', 'flv', '3gp'].includes(ext);

        card.el.classList.add('loading');

        if (isVideo) {
            card.img.style.display = 'none';
            card.vid.style.display = 'block';
            card.vid.src = src;
            card.vid.load();
        } else {
            card.vid.style.display = 'none';
            card.img.style.display = 'block';
            card.img.src = src;
        }

        card.label.textContent = w + 1;

        // Prefetch
        if (paths.length - w < 10) load();
    }

    // ── Init: create all DOM once ──
    function init() {
        for (let i = 0; i < N; i++) {
            const el = document.createElement('div');
            el.className = 'card loading';
            el.style.transform = `rotateY(${i * STEP}deg) translateZ(${R}px)`;

            // Gyro
            const gyro = document.createElement('div');
            gyro.className = 'gyro';
            gyro.innerHTML = '<div class="gyro-ring"></div><div class="gyro-ring"></div><div class="gyro-ring"></div>';
            el.appendChild(gyro);

            // Media
            const img = document.createElement('img');
            img.draggable = false;
            img.onload = () => el.classList.remove('loading');
            img.onerror = () => { /* keep gyro spinning if file corrupt/unsupported */ };
            el.appendChild(img);

            const vid = document.createElement('video');
            vid.autoplay = true; vid.loop = true; vid.muted = true; vid.playsInline = true;
            vid.onloadeddata = () => el.classList.remove('loading');
            vid.onerror = () => { /* keep gyro spinning if file corrupt/unsupported */ };
            vid.style.display = 'none';
            el.appendChild(vid);

            const label = document.createElement('span');
            label.className = 'card-label';
            el.appendChild(label);

            // Click to popup
            el.addEventListener('click', () => openPopup(img.style.display !== 'none' ? img.src : vid.src, img.style.display === 'none'));

            ring.appendChild(el);
            cards.push({ el, img, vid, label, fixedAngle: i * STEP, imageIdx: i, behind: false });
        }
    }

    // ── Norm angle 0-360 ──
    function norm(a) { return ((a % 360) + 360) % 360; }

    // ── Stateless Recycle ──
    function recycle() {
        if (!paths.length) return;

        const exactFrontIdx = -angle / STEP;
        const frontImageIdx = Math.round(exactFrontIdx);

        for (let i = 0; i < N; i++) {
            const c = cards[i];
            const vis = norm(c.fixedAngle + angle);
            const isBehind = vis > 90 && vis < 270;

            let v = vis;
            if (v > 180) v -= 360;
            let slotOffset = Math.round(v / STEP);
            let targetIdx = frontImageIdx + slotOffset;

            // Update card instantly if it needs a new image AND is safely hidden
            if (c.imageIdx !== targetIdx && isBehind) {
                assign(c, targetIdx);
            }
        }

        // Counter (throttled to ~10fps to avoid layout thrash)
        const now = performance.now();
        if (now - lastCounterUpdate > 100) {
            lastCounterUpdate = now;
            let best = 999, fi = 0;
            for (const c of cards) {
                const v = norm(c.fixedAngle + angle);
                const d = Math.min(v, 360 - v);
                if (d < best) { best = d; fi = c.imageIdx; }
            }
            counter.textContent = `${wrap(fi) + 1} / ${total === Infinity ? '…' : total}`;
        }
    }

    // ── Popup ──
    const popup = document.createElement('div');
    popup.className = 'popup-overlay';
    popup.innerHTML = `<div class="popup-content"></div>`;
    document.body.appendChild(popup);

    function closePopup() {
        popup.classList.remove('active');
        popup.querySelector('.popup-content').innerHTML = '';
    }

    popup.addEventListener('click', (e) => {
        if (e.target === popup || e.target.classList.contains('popup-close')) {
            closePopup();
        }
    });

    function openPopup(src, isVideo) {
        if (isDragging || Math.abs(vel) > 1) return;
        const content = popup.querySelector('.popup-content');

        const closeBtn = `<div class="popup-close">×</div>`;
        const media = isVideo
            ? `<video src="${src}" autoplay loop controls playsinline></video>`
            : `<img src="${src}">`;

        content.innerHTML = closeBtn + media;
        popup.classList.add('active');
    }

    // ── Render loop ──
    let lastTime = 0;
    function tick(now) {
        if (!now) now = performance.now();
        if (!lastTime) lastTime = now;
        const dt = Math.min(now - lastTime, 50); // Cap at 50ms to prevent massive jumps
        lastTime = now;

        // Scale factor: 1.0 at 60fps (16.66ms per frame)
        const fs = dt / 16.666;

        if (!isDragging && Math.abs(vel) > 0.01) {
            target += vel * fs;
            vel *= Math.pow(0.94, fs);
        } else if (!isDragging) {
            vel = 0;
        }

        if (isAutoRotate && !isDragging) {
            target -= autoSpeed * fs;
        }

        // Spring interpolation with dead-zone to prevent perpetual micro-jitter
        const diff = target - angle;
        if (Math.abs(diff) > 0.001) {
            angle += diff * (1 - Math.pow(0.94, fs));
        } else {
            angle = target;
        }

        ring.style.transform = `rotateY(${angle}deg) translateZ(0)`;
        recycle();
        requestAnimationFrame(tick);
    }

    // ── Wheel ──
    window.addEventListener('wheel', e => {
        e.preventDefault();
        target -= e.deltaY * 0.04;
    }, { passive: false });

    // ── Mouse ──
    window.addEventListener('mousedown', e => {
        isDragging = true; lastX = e.clientX; vel = 0;
        document.body.classList.add('dragging');
    });
    window.addEventListener('mousemove', e => {
        if (!isDragging) return;
        const dx = e.clientX - lastX;
        vel = dx * 0.1;
        target += dx * 0.1;
        lastX = e.clientX;
    });
    window.addEventListener('mouseup', () => {
        isDragging = false;
        document.body.classList.remove('dragging');
    });

    // ── Touch ──
    window.addEventListener('touchstart', e => {
        isDragging = true; lastX = e.touches[0].clientX; vel = 0;
    }, { passive: true });
    window.addEventListener('touchmove', e => {
        if (!isDragging) return;
        const dx = e.touches[0].clientX - lastX;
        vel = dx * 0.1;
        target += dx * 0.1;
        lastX = e.touches[0].clientX;
    }, { passive: true });
    window.addEventListener('touchend', () => { isDragging = false; });

    // ── Keys ──
    window.addEventListener('keydown', e => {
        if (e.key === 'ArrowRight' || e.key === 'ArrowDown') target -= STEP;
        if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') target += STEP;
        if (e.key === 'Escape') popup.classList.remove('active');
    });

    // ── Auto Rotate ──
    let isAutoRotate = false;
    let autoSpeed = 0.3;

    const autoBtn = document.getElementById('autoRotateBtn');
    const autoSlower = document.getElementById('autoSlowerBtn');
    const autoFaster = document.getElementById('autoFasterBtn');

    function updateAutoBtnText() {
        if (autoBtn) {
            autoBtn.textContent = `AUTO: ${isAutoRotate ? 'ON' : 'OFF'} (${autoSpeed.toFixed(1)}x)`;
        }
    }

    if (autoBtn) {
        autoBtn.addEventListener('click', () => {
            isAutoRotate = !isAutoRotate;
            if (isAutoRotate) {
                autoBtn.classList.add('active');
            } else {
                autoBtn.classList.remove('active');
            }
            updateAutoBtnText();
        });
    }

    if (autoSlower) {
        autoSlower.addEventListener('click', () => {
            autoSpeed = Math.max(0.1, autoSpeed - 0.1);
            updateAutoBtnText();
        });
    }

    if (autoFaster) {
        autoFaster.addEventListener('click', () => {
            autoSpeed = Math.min(5.0, autoSpeed + 0.1);
            updateAutoBtnText();
        });
    }

    // ── Boot ──
    (async () => {
        init();
        await load();
        // Force initial assign using stateless math for proper left-side wrapping
        for (let i = 0; i < N; i++) {
            let v = norm(cards[i].fixedAngle);
            if (v > 180) v -= 360;
            assign(cards[i], Math.round(v / STEP));
        }
        tick();

        const loader = document.getElementById('loader');
        if (loader) {
            loader.classList.add('hidden');
            setTimeout(() => loader.remove(), 600);
        }
    })();
})();
